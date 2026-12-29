import { Logger } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { Orden } from '../ordenes/orden.entity.js';
import { BitacoraService, INTERVALO_LATIDO_MS } from './bitacora.service.js';
import { CanalBitacora } from './canal-bitacora.js';
import { PasoOrden, TipoPaso } from './paso-orden.entity.js';
import type { PasoPublico } from './paso-publico.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

const guardado = (id: number, tipo = TipoPaso.OrdenApartada) => ({
  id,
  ordenId,
  tipo,
  intento: null,
  intentosTotales: null,
  proximoIntentoEn: null,
  codigoError: null,
  simulado: false,
  creadoEn: new Date(1_800_000_000_000 + id),
});

const publico = (id: number, tipo?: TipoPaso): PasoPublico => {
  const { ordenId: _ordenId, ...paso } = guardado(id, tipo);
  return paso;
};

const errorMysql = (code: string) =>
  new QueryFailedError(
    'consulta',
    ['dato-privado'],
    Object.assign(new Error('dato-privado'), { code }),
  );

describe('BitacoraService', () => {
  let servicio: BitacoraService;
  let canal: CanalBitacora;
  let publicar: ReturnType<typeof vi.spyOn>;
  let advertencia: ReturnType<typeof vi.spyOn>;
  const mock = {
    query: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    insert: vi.fn(),
    existsBy: vi.fn(),
  };
  const manager = mock as unknown as EntityManager;
  const dataSource = { manager: mock, transaction: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    advertencia = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    dataSource.transaction.mockImplementation(
      (trabajo: (m: typeof mock) => unknown) => trabajo(mock),
    );
    mock.find.mockResolvedValue([]);
    mock.findOne.mockResolvedValue({ id: ordenId });
    let id = 0;
    mock.insert.mockImplementation(() =>
      Promise.resolve({ identifiers: [{ id: ++id }] }),
    );
    const modulo = await Test.createTestingModule({
      providers: [
        BitacoraService,
        CanalBitacora,
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();
    servicio = modulo.get(BitacoraService);
    canal = modulo.get(CanalBitacora);
    publicar = vi.spyOn(canal, 'publicar');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('anotar', () => {
    it('guarda los pasos en orden y no los transmite todavía', async () => {
      const pasos = await servicio.anotar(manager, ordenId, [
        { tipo: TipoPaso.PagoConfirmado },
        { tipo: TipoPaso.BoletosGenerados },
      ]);
      expect(pasos.map(({ id, tipo }) => [id, tipo])).toEqual([
        [1, 'pago_confirmado'],
        [2, 'boletos_generados'],
      ]);
      expect(mock.insert).toHaveBeenCalledWith(PasoOrden, {
        ordenId,
        tipo: 'pago_confirmado',
        intento: null,
        intentosTotales: null,
        proximoIntentoEn: null,
        codigoError: null,
        simulado: false,
        creadoEn: expect.any(Date),
      });
      expect(publicar).not.toHaveBeenCalled();
    });

    it('no repite un tipo ya registrado, salvo correo_fallido', async () => {
      mock.find.mockResolvedValue([
        { id: 1, tipo: TipoPaso.CorreoEncolado },
        { id: 2, tipo: TipoPaso.CorreoFallido },
      ]);
      const pasos = await servicio.anotar(manager, ordenId, [
        { tipo: TipoPaso.CorreoEncolado },
        { tipo: TipoPaso.CorreoFallido, intento: 2 },
      ]);
      expect(pasos).toHaveLength(1);
      expect(pasos[0]).toMatchObject({ tipo: 'correo_fallido', intento: 2 });
    });

    it('si falla deshace solo lo suyo, avisa sin datos y no lanza', async () => {
      mock.insert.mockRejectedValue(errorMysql('ER_NO_SUCH_TABLE'));
      await expect(
        servicio.anotar(manager, ordenId, [{ tipo: TipoPaso.PagoConfirmado }]),
      ).resolves.toEqual([]);
      expect(mock.query.mock.calls).toEqual([
        ['SAVEPOINT bitacora'],
        ['ROLLBACK TO SAVEPOINT bitacora'],
      ]);
      expect(advertencia).toHaveBeenCalledExactlyOnceWith(
        `No se pudo guardar en la bitácora de la orden ${ordenId} (pago_confirmado): ER_NO_SUCH_TABLE`,
      );
    });

    it('lanza el error si MySQL ya había deshecho toda la transacción', async () => {
      const deadlock = errorMysql('ER_LOCK_DEADLOCK');
      mock.insert.mockRejectedValue(deadlock);
      mock.query
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(errorMysql('ER_SP_DOES_NOT_EXIST'));
      await expect(
        servicio.anotar(manager, ordenId, [{ tipo: TipoPaso.PagoConfirmado }]),
      ).rejects.toBe(deadlock);
    });
  });

  describe('registrar', () => {
    it('bloquea la orden y transmite al confirmarse la transacción', async () => {
      dataSource.transaction.mockImplementation(
        async (trabajo: (m: typeof mock) => unknown) => {
          const resultado = await trabajo(mock);
          expect(publicar).not.toHaveBeenCalled();
          return resultado;
        },
      );
      await servicio.registrar(ordenId, [{ tipo: TipoPaso.AvisoRecibido }]);
      expect(mock.findOne).toHaveBeenCalledWith(
        Orden,
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      expect(publicar).toHaveBeenCalledTimes(1);
      const [, paso] = publicar.mock.calls[0] as [string, object];
      expect(paso).not.toHaveProperty('ordenId');
    });

    it('no guarda nada si la orden no existe', async () => {
      mock.findOne.mockResolvedValue(null);
      await servicio.registrar(ordenId, [{ tipo: TipoPaso.AvisoRecibido }]);
      expect(mock.insert).not.toHaveBeenCalled();
      expect(advertencia).not.toHaveBeenCalled();
    });

    it('nunca lanza: si la base falla, avisa y no transmite', async () => {
      dataSource.transaction.mockRejectedValue(errorMysql('ECONNREFUSED'));
      await expect(
        servicio.registrar(ordenId, [{ tipo: TipoPaso.CorreoEncolado }]),
      ).resolves.toBeUndefined();
      expect(advertencia).toHaveBeenCalledTimes(1);
      expect(publicar).not.toHaveBeenCalled();
    });

    it('recorta el código de error al tamaño de la columna', async () => {
      await servicio.registrar(ordenId, [
        { tipo: TipoPaso.CorreoFallido, codigoError: 'X'.repeat(100) },
      ]);
      expect(mock.insert.mock.calls[0][1].codigoError).toHaveLength(60);
    });
  });

  describe('transmitir', () => {
    const conectar = () => {
      const mensajes: MessageEvent[] = [];
      const complete = vi.fn();
      const suscripcion = servicio
        .transmitir(ordenId)
        .subscribe({ next: (mensaje) => mensajes.push(mensaje), complete });
      return { mensajes, complete, suscripcion };
    };
    const leido = () => new Promise((listo) => setImmediate(listo));

    it('manda el historial y después los nuevos, con el id de cada paso', async () => {
      mock.find.mockResolvedValue([guardado(1), guardado(2)]);
      const { mensajes, suscripcion } = conectar();
      await leido();
      servicio.publicar([guardado(3)]);
      expect(mensajes).toEqual([
        { id: '1', data: publico(1) },
        { id: '2', data: publico(2) },
        { id: '3', data: publico(3) },
      ]);
      suscripcion.unsubscribe();
    });

    it('no pierde ni repite los pasos que llegan mientras lee el historial', async () => {
      let responder: (pasos: object[]) => void = () => {};
      mock.find.mockReturnValue(
        new Promise((listo) => {
          responder = listo;
        }),
      );
      const { mensajes, suscripcion } = conectar();
      servicio.publicar([guardado(2), guardado(3)]);
      expect(mensajes).toHaveLength(0);
      responder([guardado(1), guardado(2)]);
      await leido();
      servicio.publicar([guardado(3)]);
      expect(mensajes.map(({ id }) => id)).toEqual(['1', '2', '3']);
      suscripcion.unsubscribe();
    });

    it('manda un latido cada 15 segundos y lo detiene al desconectarse', () => {
      vi.useFakeTimers();
      const { mensajes, suscripcion } = conectar();
      vi.advanceTimersByTime(INTERVALO_LATIDO_MS * 2);
      expect(INTERVALO_LATIDO_MS).toBe(15_000);
      expect(mensajes).toEqual([{ comment: 'latido' }, { comment: 'latido' }]);

      suscripcion.unsubscribe();
      expect(vi.getTimerCount()).toBe(0);
      expect(canal.contarConexiones(ordenId)).toBe(0);
    });

    it('si no puede leer el historial, termina y libera la conexión', async () => {
      const registroError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      mock.find.mockRejectedValue(errorMysql('ECONNREFUSED'));
      const { complete } = conectar();
      await leido();
      expect(complete).toHaveBeenCalledTimes(1);
      expect(canal.contarConexiones(ordenId)).toBe(0);
      expect(registroError.mock.calls[0][0]).not.toContain('dato-privado');
    });
  });
});
