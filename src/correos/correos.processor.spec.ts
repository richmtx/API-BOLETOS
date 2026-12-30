import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { Orden } from '../ordenes/orden.entity.js';
import {
  COLA_CORREOS,
  CorreoBoletos,
  OPCIONES_CORREO,
} from './correos.cola.js';
import { CorreosProcessor } from './correos.processor.js';
import { TRANSPORTE_CORREO } from './transporte-correo.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: ordenId,
    nombreComprador: 'Ana Prueba',
    correoComprador: 'ana@prueba.test',
    totalCentavos: 100000,
    correoEnviadoEn: null,
    fallasCorreoSimuladas: 0,
    evento: {
      nombre: 'Concierto de prueba',
      lugar: 'Auditorio',
      fecha: new Date('2027-03-16T02:30:00Z'),
    },
    ...cambios,
  }) as Orden;

const trabajoDePrueba = (
  cambios: Partial<Job<CorreoBoletos>> = {},
): Job<CorreoBoletos> =>
  ({
    id: `correo-${ordenId}`,
    data: { ordenId },
    attemptsMade: 0,
    opts: OPCIONES_CORREO,
    ...cambios,
  }) as Job<CorreoBoletos>;

describe('CorreosProcessor', () => {
  let procesador: CorreosProcessor;
  const manager = { update: vi.fn() };
  const ordenes = {
    findOneOrFail: vi.fn(),
    manager: { transaction: vi.fn() },
  };
  const bitacora = { anotar: vi.fn(), publicar: vi.fn(), registrar: vi.fn() };
  const pasos = [{ id: 1 }];
  let modoDemo: string;
  const boletos = { find: vi.fn() };
  const transporte = { sendMail: vi.fn() };
  const conexionCola = { client: { status: 'ready' }, close: vi.fn() };
  const conexionWorker = { close: vi.fn() };
  let registroError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetAllMocks();
    registroError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    modoDemo = 'true';
    ordenes.findOneOrFail.mockResolvedValue(ordenDePrueba());
    ordenes.manager.transaction.mockImplementation(
      (trabajo: (m: typeof manager) => unknown) => trabajo(manager),
    );
    bitacora.anotar.mockResolvedValue(pasos);
    bitacora.registrar.mockResolvedValue(undefined);
    boletos.find.mockResolvedValue([
      { codigo: 'BOL-AAAA-BBBB-CCCC' },
      { codigo: 'BOL-DDDD-EEEE-FFFF' },
    ]);
    procesador = await crearProcesador();
  });

  const crearProcesador = async () => {
    const modulo = await Test.createTestingModule({
      providers: [
        CorreosProcessor,
        { provide: getRepositoryToken(Orden), useValue: ordenes },
        { provide: getRepositoryToken(Boleto), useValue: boletos },
        { provide: TRANSPORTE_CORREO, useValue: transporte },
        {
          provide: getQueueToken(COLA_CORREOS),
          useValue: { getBackend: () => conexionCola },
        },
        {
          provide: ConfigService,
          useValue: {
            get: (llave: string, defecto: string) =>
              llave === 'MODO_DEMO' ? modoDemo : defecto,
          },
        },
        { provide: BitacoraService, useValue: bitacora },
      ],
    }).compile();
    return modulo.get(CorreosProcessor);
  };

  afterEach(() => vi.restoreAllMocks());

  it('envía un solo correo con todos los boletos y después guarda la fecha', async () => {
    await procesador.process(trabajoDePrueba());

    expect(transporte.sendMail).toHaveBeenCalledTimes(1);
    const [correo] = transporte.sendMail.mock.calls[0];
    expect(correo).toMatchObject({
      from: 'Boletera <boletos@boletera.local>',
      to: { name: 'Ana Prueba', address: 'ana@prueba.test' },
      subject: 'Tus boletos para Concierto de prueba',
      messageId: `<boletos-${ordenId}@boletera.local>`,
    });
    const qr = correo.attachments.filter((adjunto: { filename: string }) =>
      adjunto.filename.startsWith('boleto-'),
    );
    expect(qr).toHaveLength(2);
    expect(correo.html).toContain(
      `href="http://localhost:4200/ordenes/${ordenId}"`,
    );
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Orden, ordenId, {
      correoEnviadoEn: expect.any(Date),
    });
    expect(transporte.sendMail.mock.invocationCallOrder[0]).toBeLessThan(
      manager.update.mock.invocationCallOrder[0],
    );
  });

  it('anota correo_enviado con la fecha y lo transmite al terminar', async () => {
    ordenes.manager.transaction.mockImplementation(
      async (trabajo: (m: typeof manager) => unknown) => {
        const resultado = await trabajo(manager);
        expect(bitacora.publicar).not.toHaveBeenCalled();
        return resultado;
      },
    );
    await procesador.process(trabajoDePrueba());
    expect(bitacora.anotar).toHaveBeenCalledExactlyOnceWith(manager, ordenId, [
      { tipo: 'correo_encolado' },
      { tipo: 'correo_enviado' },
    ]);
    expect(bitacora.publicar).toHaveBeenCalledExactlyOnceWith(pasos);
  });

  it('con 3 fallas simuladas falla 3 veces sin conectarse y luego envía', async () => {
    ordenes.findOneOrFail.mockResolvedValue(
      ordenDePrueba({ fallasCorreoSimuladas: 3 }),
    );
    for (const attemptsMade of [0, 1, 2]) {
      await expect(
        procesador.process(trabajoDePrueba({ attemptsMade })),
      ).rejects.toMatchObject({ code: 'FALLA_SIMULADA' });
    }
    expect(transporte.sendMail).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();

    await procesador.process(trabajoDePrueba({ attemptsMade: 3 }));
    expect(transporte.sendMail).toHaveBeenCalledTimes(1);
  });

  it('con MODO_DEMO=false ignora las fallas simuladas', async () => {
    modoDemo = 'false';
    ordenes.findOneOrFail.mockResolvedValue(
      ordenDePrueba({ fallasCorreoSimuladas: 3 }),
    );
    await (await crearProcesador()).process(trabajoDePrueba());
    expect(transporte.sendMail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['FALLA_SIMULADA', true, undefined],
    ['ESOCKET', false, undefined],
    ['ESOCKET', false, 1_800_000_000_000],
  ])(
    'registra correo_fallido con código %s, simulado %s y fin %s',
    async (code, simulado, finishedOn) => {
      const ahora = 1_800_000_000_000;
      vi.spyOn(Date, 'now').mockReturnValue(ahora);
      procesador.alFallar(
        trabajoDePrueba({ attemptsMade: 2, finishedOn }),
        Object.assign(new Error(`No se pudo enviar el correo: ${code}`), {
          code,
        }),
      );
      await vi.waitFor(() =>
        expect(bitacora.registrar).toHaveBeenCalledExactlyOnceWith(ordenId, [
          { tipo: 'correo_encolado' },
          {
            tipo: 'correo_fallido',
            intento: 2,
            intentosTotales: 8,
            proximoIntentoEn: finishedOn ? null : new Date(ahora + 10_000),
            codigoError: code,
            simulado,
          },
        ]),
      );
    },
  );

  it('no envía nada si el correo ya se había enviado', async () => {
    ordenes.findOneOrFail.mockResolvedValue(
      ordenDePrueba({ correoEnviadoEn: new Date() }),
    );
    await procesador.process(trabajoDePrueba());
    expect(transporte.sendMail).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('si falla el envío lanza solo el código y no marca el correo', async () => {
    transporte.sendMail.mockRejectedValue(
      Object.assign(new Error('falló ana@prueba.test'), { code: 'ESOCKET' }),
    );
    const error = await procesador
      .process(trabajoDePrueba())
      .catch((e: Error) => e);
    expect((error as Error).message).toBe(
      'No se pudo enviar el correo: ESOCKET',
    );
    expect((error as Error).stack).not.toContain('ana@prueba.test');
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('registra el trabajo, el intento, el total y el código', () => {
    const error = new Error('No se pudo enviar el correo: ESOCKET');
    procesador.alFallar(trabajoDePrueba({ attemptsMade: 2 }), error);
    expect(registroError).toHaveBeenLastCalledWith(
      `Falló el trabajo correo-${ordenId}, intento 2 de 8: No se pudo enviar el correo: ESOCKET. Se reintentará`,
    );

    procesador.alFallar(
      trabajoDePrueba({ attemptsMade: 8, finishedOn: Date.now() }),
      error,
    );
    expect(registroError).toHaveBeenLastCalledWith(
      `Falló el trabajo correo-${ordenId}, intento 8 de 8: No se pudo enviar el correo: ESOCKET. Ya no quedan intentos`,
    );
  });

  it('al apagar solo fuerza el cierre si Redis está caído', async () => {
    vi.spyOn(procesador, 'worker', 'get').mockReturnValue({
      getBackend: () => conexionWorker,
    } as never);

    conexionCola.client.status = 'ready';
    await procesador.onModuleDestroy();
    expect(conexionCola.close).not.toHaveBeenCalled();
    expect(conexionWorker.close).not.toHaveBeenCalled();

    conexionCola.client.status = 'reconnecting';
    await procesador.onModuleDestroy();
    expect(conexionCola.close).toHaveBeenCalledExactlyOnceWith(true);
    expect(conexionWorker.close).toHaveBeenCalledExactlyOnceWith(true);
  });
});
