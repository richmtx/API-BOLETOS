import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Job } from 'bullmq';
import { DataSource, QueryFailedError } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { CorreosService } from '../correos/correos.service.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { ResultadoWebhook, WebhookEvento } from './webhook-evento.entity.js';
import { AvisoPago, COLA_WEBHOOKS } from './webhooks.cola.js';
import { WebhooksProcessor } from './webhooks.processor.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: ordenId,
    cantidad: 2,
    totalCentavos: 50000,
    estado: EstadoOrden.Pendiente,
    stripeSessionId: 'cs_prueba',
    ...cambios,
  }) as Orden;

const trabajoDePrueba = (
  cambiosAviso: Partial<AvisoPago> = {},
  cambiosTrabajo: Partial<Job<AvisoPago>> = {},
): Job<AvisoPago> =>
  ({
    id: 'evt_prueba',
    data: {
      id: 'evt_prueba',
      tipo: 'checkout.session.completed',
      sesionId: 'cs_prueba',
      ordenId,
      montoTotal: 50000,
      moneda: 'mxn',
      ...cambiosAviso,
    },
    opts: { attempts: 5 },
    ...cambiosTrabajo,
  }) as Job<AvisoPago>;

const errorMysql = (code: string, mensaje = code) =>
  new QueryFailedError(
    'consulta',
    [],
    Object.assign(new Error(mensaje), { code }),
  );

describe('WebhooksProcessor', () => {
  let procesador: WebhooksProcessor;
  const manager = { insert: vi.fn(), findOne: vi.fn(), update: vi.fn() };
  const dataSource = { transaction: vi.fn() };
  const correosService = { encolarSiFalta: vi.fn() };
  const bitacora = { anotar: vi.fn(), publicar: vi.fn(), registrar: vi.fn() };
  const pasos = [{ id: 1 }, { id: 2 }];
  const conexionCola = { client: { status: 'ready' }, close: vi.fn() };
  const conexionWorker = { close: vi.fn() };
  let advertencia: ReturnType<typeof vi.spyOn>;
  let registroError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetAllMocks();
    advertencia = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    registroError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    dataSource.transaction.mockImplementation(
      (trabajo: (m: typeof manager) => unknown) => trabajo(manager),
    );
    bitacora.anotar.mockResolvedValue(pasos);
    const modulo = await Test.createTestingModule({
      providers: [
        WebhooksProcessor,
        { provide: DataSource, useValue: dataSource },
        { provide: CorreosService, useValue: correosService },
        { provide: BitacoraService, useValue: bitacora },
        {
          provide: getQueueToken(COLA_WEBHOOKS),
          useValue: { getBackend: () => conexionCola },
        },
      ],
    }).compile();
    procesador = modulo.get(WebhooksProcessor);
  });

  afterEach(() => vi.restoreAllMocks());

  it('marca como pagada la orden pendiente, con bloqueo y en una transacción', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    await procesador.process(trabajoDePrueba());

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.insert).toHaveBeenCalledWith(WebhookEvento, {
      id: 'evt_prueba',
      tipo: 'checkout.session.completed',
      ordenId,
      resultado: ResultadoWebhook.Procesado,
    });
    expect(manager.findOne).toHaveBeenCalledWith(Orden, {
      where: { id: ordenId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Orden, ordenId, {
      estado: EstadoOrden.Pagada,
    });
    expect(advertencia).not.toHaveBeenCalled();
  });

  it('crea los boletos en la transacción y encola el correo al terminarla', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    dataSource.transaction.mockImplementation(
      async (trabajo: (m: typeof manager) => unknown) => {
        const resultado = await trabajo(manager);
        expect(manager.insert).toHaveBeenLastCalledWith(Boleto, [
          { ordenId, codigo: expect.any(String) },
          { ordenId, codigo: expect.any(String) },
        ]);
        expect(correosService.encolarSiFalta).not.toHaveBeenCalled();
        return resultado;
      },
    );
    await procesador.process(trabajoDePrueba());
    expect(manager.insert).toHaveBeenCalledTimes(2);
    expect(correosService.encolarSiFalta).toHaveBeenCalledExactlyOnceWith(
      ordenId,
    );
  });

  it('anota el pago y los boletos en la transacción y los transmite al terminar', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    dataSource.transaction.mockImplementation(
      async (trabajo: (m: typeof manager) => unknown) => {
        const resultado = await trabajo(manager);
        expect(bitacora.publicar).not.toHaveBeenCalled();
        return resultado;
      },
    );
    await procesador.process(trabajoDePrueba());
    expect(bitacora.registrar).toHaveBeenCalledExactlyOnceWith(ordenId, [
      { tipo: 'aviso_recibido' },
    ]);
    expect(bitacora.registrar.mock.invocationCallOrder[0]).toBeLessThan(
      dataSource.transaction.mock.invocationCallOrder[0],
    );
    expect(bitacora.anotar).toHaveBeenCalledExactlyOnceWith(manager, ordenId, [
      { tipo: 'pago_confirmado' },
      { tipo: 'boletos_generados' },
    ]);
    expect(bitacora.publicar).toHaveBeenCalledExactlyOnceWith(pasos);
  });

  it('no transmite nada si la transacción no se pudo confirmar', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    dataSource.transaction.mockImplementation(
      async (trabajo: (m: typeof manager) => unknown) => {
        await trabajo(manager);
        throw errorMysql('ER_LOCK_DEADLOCK');
      },
    );
    await expect(procesador.process(trabajoDePrueba())).rejects.toThrow();
    expect(bitacora.publicar).not.toHaveBeenCalled();
  });

  it('no encola el correo si no se pudieron crear los boletos', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    manager.insert
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(errorMysql('ER_LOCK_DEADLOCK'));
    await expect(procesador.process(trabajoDePrueba())).rejects.toThrow(
      'No se pudo procesar el aviso: ER_LOCK_DEADLOCK',
    );
    expect(correosService.encolarSiFalta).not.toHaveBeenCalled();
  });

  it('lanza un error si no se pudo encolar el correo, solo con su código', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    correosService.encolarSiFalta.mockRejectedValue(
      Object.assign(new Error('dato-privado'), { code: 'ECONNREFUSED' }),
    );
    await expect(procesador.process(trabajoDePrueba())).rejects.toThrow(
      'No se pudo encolar el correo: ECONNREFUSED',
    );
  });

  it('con un aviso repetido no cambia nada, pero sí revisa el correo', async () => {
    manager.insert.mockRejectedValue(errorMysql('ER_DUP_ENTRY'));
    await expect(
      procesador.process(trabajoDePrueba()),
    ).resolves.toBeUndefined();
    expect(manager.findOne).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(bitacora.anotar).not.toHaveBeenCalled();
    expect(correosService.encolarSiFalta).toHaveBeenCalledExactlyOnceWith(
      ordenId,
    );
  });

  it('no cambia una orden que ya estaba pagada', async () => {
    manager.findOne.mockResolvedValue(
      ordenDePrueba({ estado: EstadoOrden.Pagada }),
    );
    await procesador.process(trabajoDePrueba());
    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(bitacora.anotar).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it.each<[string, Orden | null, Partial<AvisoPago>, string]>([
    ['la orden no existe', null, {}, 'La orden no existe'],
    [
      'la sesión es distinta',
      ordenDePrueba(),
      { sesionId: 'cs_otra' },
      'La sesión de pago no corresponde a la orden',
    ],
    [
      'el monto es distinto',
      ordenDePrueba(),
      { montoTotal: 100 },
      'El monto no coincide: se esperaban 50000 centavos y llegaron 100',
    ],
    [
      'la moneda es distinta',
      ordenDePrueba(),
      { moneda: 'usd' },
      'La moneda no coincide: se esperaba mxn y llegó usd',
    ],
    [
      'la orden está cancelada',
      ordenDePrueba({ estado: EstadoOrden.Cancelada }),
      {},
      'La orden está cancelada',
    ],
  ])(
    'rechaza el aviso, sin fallar el trabajo, si %s',
    async (_caso, orden, cambios, detalle) => {
      manager.findOne.mockResolvedValue(orden);
      await expect(
        procesador.process(trabajoDePrueba(cambios)),
      ).resolves.toBeUndefined();
      expect(manager.update).toHaveBeenCalledExactlyOnceWith(
        WebhookEvento,
        'evt_prueba',
        { resultado: ResultadoWebhook.Rechazado, detalle },
      );
      expect(advertencia).toHaveBeenCalledTimes(1);
      expect(bitacora.anotar).not.toHaveBeenCalled();
    },
  );

  it('rechaza sin buscar la orden si el aviso no trae una', async () => {
    await procesador.process(trabajoDePrueba({ ordenId: null }));
    expect(manager.findOne).not.toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(
      WebhookEvento,
      'evt_prueba',
      { resultado: ResultadoWebhook.Rechazado, detalle: 'La orden no existe' },
    );
  });

  it.each([
    [
      'de una consulta',
      errorMysql('ER_LOCK_DEADLOCK', 'dato-privado'),
      'ER_LOCK_DEADLOCK',
    ],
    [
      'de conexión',
      Object.assign(new Error('dato-privado'), { code: 'ECONNREFUSED' }),
      'ECONNREFUSED',
    ],
    ['desconocido', new Error('dato-privado'), 'error inesperado'],
  ])(
    'lanza un error %s para que BullMQ reintente, solo con su código',
    async (_caso, original, codigo) => {
      manager.findOne.mockResolvedValue(ordenDePrueba());
      manager.update.mockRejectedValue(original);
      const error = await procesador
        .process(trabajoDePrueba())
        .catch((e: Error) => e);
      expect((error as Error).message).toBe(
        `No se pudo procesar el aviso: ${codigo}`,
      );
      expect((error as Error).stack).not.toContain('dato-privado');
    },
  );

  it('registra cada falla y distingue cuando ya no quedan intentos', () => {
    const error = new Error('ER_LOCK_DEADLOCK');
    procesador.alFallar(trabajoDePrueba({}, { attemptsMade: 2 }), error);
    expect(registroError).toHaveBeenLastCalledWith(
      'Falló el trabajo evt_prueba, intento 2 de 5: ER_LOCK_DEADLOCK. Se reintentará',
    );

    procesador.alFallar(
      trabajoDePrueba({}, { attemptsMade: 5, finishedOn: Date.now() }),
      error,
    );
    expect(registroError).toHaveBeenLastCalledWith(
      'Falló el trabajo evt_prueba, intento 5 de 5: ER_LOCK_DEADLOCK. Ya no quedan intentos',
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
