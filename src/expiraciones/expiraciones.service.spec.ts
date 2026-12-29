import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import { DataSource } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Evento } from '../eventos/evento.entity.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { COLA_EXPIRACIONES, OPCIONES_EXPIRACION } from './expiraciones.cola.js';
import { ExpiracionesService } from './expiraciones.service.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: ordenId,
    eventoId: 7,
    cantidad: 3,
    estado: EstadoOrden.Pendiente,
    stripeSessionId: null,
    expiraEn: new Date(Date.now() - 1000),
    ...cambios,
  }) as Orden;

const rechazoDeStripe = () =>
  new Stripe.errors.StripeInvalidRequestError({
    type: 'invalid_request_error',
    message: 'La sesión no está abierta',
  });

describe('ExpiracionesService', () => {
  let servicio: ExpiracionesService;
  let advertencia: ReturnType<typeof vi.spyOn>;
  let registroError: ReturnType<typeof vi.spyOn>;
  const lectura = { findOneBy: vi.fn(), find: vi.fn() };
  const manager = { findOne: vi.fn(), update: vi.fn(), increment: vi.fn() };
  const dataSource = { manager: lectura, transaction: vi.fn() };
  const sesiones = { retrieve: vi.fn(), expire: vi.fn() };
  const bitacora = { anotar: vi.fn(), publicar: vi.fn() };
  const pasos = [{ id: 1 }];
  const redis = { status: 'ready', on: vi.fn() };
  const cola = {
    add: vi.fn(),
    on: vi.fn(),
    upsertJobScheduler: vi.fn(),
    getBackend: () => ({ client: Promise.resolve(redis) }),
  };

  /** La misma orden al leerla y al bloquearla, salvo los cambios indicados. */
  const preparar = (orden: Orden | null, alBloquear: Partial<Orden> = {}) => {
    lectura.findOneBy.mockResolvedValue(orden);
    manager.findOne.mockResolvedValue(
      orden && Object.assign({}, orden, alBloquear),
    );
  };

  const esperarCancelacion = () => {
    expect(manager.findOne).toHaveBeenCalledExactlyOnceWith(Orden, {
      where: { id: ordenId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Orden, ordenId, {
      estado: EstadoOrden.Cancelada,
    });
    expect(manager.increment).toHaveBeenCalledExactlyOnceWith(
      Evento,
      { id: 7 },
      'boletosDisponibles',
      3,
    );
    expect(bitacora.anotar).toHaveBeenCalledExactlyOnceWith(manager, ordenId, [
      { tipo: 'orden_expirada' },
    ]);
    expect(bitacora.publicar).toHaveBeenCalledExactlyOnceWith(pasos);
  };

  const esperarSinCambios = () => {
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.increment).not.toHaveBeenCalled();
    expect(bitacora.anotar).not.toHaveBeenCalled();
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    redis.status = 'ready';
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
        ExpiracionesService,
        { provide: DataSource, useValue: dataSource },
        { provide: Stripe, useValue: { checkout: { sessions: sesiones } } },
        { provide: BitacoraService, useValue: bitacora },
        { provide: getQueueToken(COLA_EXPIRACIONES), useValue: cola },
      ],
    }).compile();
    servicio = modulo.get(ExpiracionesService);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('programar', () => {
    it('agrega el trabajo para la hora de vencimiento, solo con el id', async () => {
      vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      await servicio.programar({ id: ordenId, expiraEn: new Date(1_060_000) });
      expect(cola.add).toHaveBeenCalledExactlyOnceWith(
        'expirar-orden',
        { ordenId },
        { jobId: `expirar-${ordenId}`, delay: 60_000 },
      );
    });

    it('hace 5 intentos y conserva todos los fallidos', () => {
      expect(OPCIONES_EXPIRACION).toEqual({
        attempts: 5,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { count: 1000 },
        removeOnFail: false,
      });
    });
  });

  describe('expirar', () => {
    it.each([
      ['no existe', null],
      ['está pagada', ordenDePrueba({ estado: EstadoOrden.Pagada })],
      ['ya está cancelada', ordenDePrueba({ estado: EstadoOrden.Cancelada })],
      ['no tiene expiraEn', ordenDePrueba({ expiraEn: null })],
    ])('no hace nada si la orden %s', async (_caso, orden) => {
      preparar(orden);
      await expect(servicio.expirar(ordenId)).resolves.toBeNull();
      expect(sesiones.retrieve).not.toHaveBeenCalled();
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('devuelve la hora de vencimiento si todavía no vence', async () => {
      const expiraEn = new Date(Date.now() + 60_000);
      preparar(ordenDePrueba({ expiraEn }));
      await expect(servicio.expirar(ordenId)).resolves.toBe(expiraEn);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('sin sesión de pago, cancela la orden y devuelve sus boletos', async () => {
      preparar(ordenDePrueba());
      await expect(servicio.expirar(ordenId)).resolves.toBeNull();
      expect(sesiones.retrieve).not.toHaveBeenCalled();
      esperarCancelacion();
    });

    it('cierra la sesión abierta antes de abrir la transacción', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve.mockResolvedValue({ status: 'open' });
      await servicio.expirar(ordenId);
      expect(sesiones.expire).toHaveBeenCalledTimes(1);
      expect(sesiones.expire.mock.calls[0][0]).toBe('cs_1');
      expect(sesiones.expire.mock.invocationCallOrder[0]).toBeLessThan(
        dataSource.transaction.mock.invocationCallOrder[0],
      );
      esperarCancelacion();
    });

    it('cancela sin cerrar la sesión si ya estaba expirada', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve.mockResolvedValue({ status: 'expired' });
      await servicio.expirar(ordenId);
      expect(sesiones.expire).not.toHaveBeenCalled();
      esperarCancelacion();
    });

    it('no cancela si la sesión está completa: registra un aviso', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve.mockResolvedValue({ status: 'complete' });
      await expect(servicio.expirar(ordenId)).resolves.toBeNull();
      expect(advertencia).toHaveBeenCalledTimes(1);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('si se paga justo al cerrarla, vuelve a consultar y no cancela', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve
        .mockResolvedValueOnce({ status: 'open' })
        .mockResolvedValueOnce({ status: 'complete' });
      sesiones.expire.mockRejectedValue(rechazoDeStripe());
      await servicio.expirar(ordenId);
      expect(sesiones.retrieve).toHaveBeenCalledTimes(2);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('si otro proceso la cerró primero, vuelve a consultar y cancela', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve
        .mockResolvedValueOnce({ status: 'open' })
        .mockResolvedValueOnce({ status: 'expired' });
      sesiones.expire.mockRejectedValue(rechazoDeStripe());
      await servicio.expirar(ordenId);
      esperarCancelacion();
    });

    it('lanza el error si Stripe la rechaza siempre, sin consultar sin fin', async () => {
      preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
      sesiones.retrieve.mockResolvedValue({ status: 'open' });
      sesiones.expire.mockRejectedValue(rechazoDeStripe());
      await expect(servicio.expirar(ordenId)).rejects.toBeInstanceOf(
        Stripe.errors.StripeInvalidRequestError,
      );
      expect(sesiones.retrieve).toHaveBeenCalledTimes(3);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it.each(['retrieve', 'expire'] as const)(
      'lanza el error y no cancela si Stripe falla en %s',
      async (metodo) => {
        const falla = new Stripe.errors.StripeConnectionError({
          type: 'api_error',
        });
        preparar(ordenDePrueba({ stripeSessionId: 'cs_1' }));
        sesiones.retrieve.mockResolvedValue({ status: 'open' });
        sesiones[metodo].mockRejectedValue(falla);
        await expect(servicio.expirar(ordenId)).rejects.toBe(falla);
        expect(dataSource.transaction).not.toHaveBeenCalled();
      },
    );

    it('lanza un error para reintentar si la sesión cambió', async () => {
      preparar(ordenDePrueba(), { stripeSessionId: 'cs_nueva' });
      await expect(servicio.expirar(ordenId)).rejects.toMatchObject({
        code: 'SESION_CAMBIADA',
      });
      esperarSinCambios();
    });

    it.each([EstadoOrden.Pagada, EstadoOrden.Cancelada])(
      'no devuelve boletos si al bloquearla ya está %s',
      async (estado) => {
        preparar(ordenDePrueba(), { estado });
        await expect(servicio.expirar(ordenId)).resolves.toBeNull();
        esperarSinCambios();
      },
    );

    it('deja pasar el error de MySQL para que se revierta la transacción', async () => {
      const falla = new Error('sin conexión');
      preparar(ordenDePrueba());
      manager.increment.mockRejectedValue(falla);
      await expect(servicio.expirar(ordenId)).rejects.toBe(falla);
      expect(bitacora.publicar).not.toHaveBeenCalled();
    });
  });

  describe('revisarVencidas', () => {
    it('busca hasta 100 órdenes y, si una falla, sigue con las demás', async () => {
      lectura.find.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      const expirar = vi
        .spyOn(servicio, 'expirar')
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(
          Object.assign(new Error('dato-privado'), { code: 'ECONNREFUSED' }),
        )
        .mockResolvedValueOnce(null);

      await servicio.revisarVencidas();

      expect(lectura.find).toHaveBeenCalledExactlyOnceWith(
        Orden,
        expect.objectContaining({
          where: {
            estado: EstadoOrden.Pendiente,
            expiraEn: expect.objectContaining({ type: 'lessThanOrEqual' }),
          },
          take: 100,
        }),
      );
      expect(expirar.mock.calls).toEqual([['a'], ['b'], ['c']]);
      expect(registroError).toHaveBeenCalledExactlyOnceWith(
        'La revisión no pudo expirar la orden b: ECONNREFUSED',
      );
    });
  });

  describe('al arrancar', () => {
    it('programa la revisión cada 5 minutos con un id fijo', async () => {
      await servicio.onApplicationBootstrap();
      expect(cola.upsertJobScheduler).toHaveBeenCalledExactlyOnceWith(
        'revisar-vencidas',
        { every: 300_000 },
        {
          name: 'revisar-vencidas',
          opts: { attempts: 1, removeOnComplete: true, removeOnFail: true },
        },
      );
    });

    it('con Redis caído arranca y la programa cuando vuelve', async () => {
      redis.status = 'connecting';
      await servicio.onApplicationBootstrap();
      expect(cola.upsertJobScheduler).not.toHaveBeenCalled();

      const [evento, alConectar] = redis.on.mock.calls[0] as [
        string,
        () => void,
      ];
      expect(evento).toBe('ready');
      alConectar();
      expect(cola.upsertJobScheduler).toHaveBeenCalledTimes(1);
    });

    it('no detiene la API si no se pudo programar', async () => {
      cola.upsertJobScheduler.mockRejectedValue(new Error('sin conexión'));
      await expect(servicio.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(registroError).toHaveBeenCalledTimes(1);
    });
  });
});
