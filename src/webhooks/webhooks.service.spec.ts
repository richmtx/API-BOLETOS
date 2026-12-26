import {
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import { DataSource, QueryFailedError } from 'typeorm';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { ResultadoWebhook, WebhookEvento } from './webhook-evento.entity.js';
import { WebhooksService } from './webhooks.service.js';

const secreto = 'whsec_prueba';
const ordenId = '11111111-1111-4111-8111-111111111111';
// Solo se usa para firmar y verificar: no hace llamadas a Stripe.
const stripe = new Stripe('sk_test_prueba');

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: ordenId,
    totalCentavos: 50000,
    estado: EstadoOrden.Pendiente,
    stripeSessionId: 'cs_prueba',
    ...cambios,
  }) as Orden;

const avisoFirmado = (
  cambiosSesion: Record<string, unknown> = {},
  tipo = 'checkout.session.completed',
): [Buffer, string] => {
  const payload = JSON.stringify({
    id: 'evt_prueba',
    object: 'event',
    type: tipo,
    data: {
      object: {
        id: 'cs_prueba',
        object: 'checkout.session',
        client_reference_id: ordenId,
        payment_status: 'paid',
        amount_total: 50000,
        currency: 'mxn',
        ...cambiosSesion,
      },
    },
  });
  const firma = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: secreto,
  });
  return [Buffer.from(payload), firma];
};

const errorMysql = (code: string) =>
  new QueryFailedError(
    'consulta',
    [],
    Object.assign(new Error(code), { code }),
  );

describe('WebhooksService', () => {
  let servicio: WebhooksService;
  const manager = { insert: vi.fn(), findOne: vi.fn(), update: vi.fn() };
  const dataSource = { transaction: vi.fn() };
  const config = { getOrThrow: vi.fn() };
  let advertencia: ReturnType<typeof vi.spyOn>;

  const crearServicio = async () => {
    const modulo = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: DataSource, useValue: dataSource },
        { provide: Stripe, useValue: stripe },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    return modulo.get(WebhooksService);
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    advertencia = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    config.getOrThrow.mockReturnValue(secreto);
    dataSource.transaction.mockImplementation(
      (trabajo: (m: typeof manager) => unknown) => trabajo(manager),
    );
    servicio = await crearServicio();
  });

  afterEach(() => vi.restoreAllMocks());

  it('no arranca si la clave no empieza con whsec_, y no la muestra', async () => {
    config.getOrThrow.mockReturnValue('clave-incorrecta');
    const error = await crearServicio().catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('debe empezar con whsec_');
    expect((error as Error).message).not.toContain('clave-incorrecta');
  });

  it('marca como pagada la orden pendiente, con bloqueo y en una transacción', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    await servicio.procesar(...avisoFirmado());

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.insert).toHaveBeenCalledExactlyOnceWith(WebhookEvento, {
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

  it('no hace nada más si el aviso ya estaba registrado', async () => {
    manager.insert.mockRejectedValue(errorMysql('ER_DUP_ENTRY'));
    await expect(servicio.procesar(...avisoFirmado())).resolves.toBeUndefined();
    expect(manager.findOne).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('no cambia una orden que ya estaba pagada', async () => {
    manager.findOne.mockResolvedValue(
      ordenDePrueba({ estado: EstadoOrden.Pagada }),
    );
    await servicio.procesar(...avisoFirmado());
    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it.each<[string, Orden | null, Record<string, unknown>, string]>([
    ['la orden no existe', null, {}, 'La orden no existe'],
    [
      'la sesión es distinta',
      ordenDePrueba(),
      { id: 'cs_otra' },
      'La sesión de pago no corresponde a la orden',
    ],
    [
      'el monto es distinto',
      ordenDePrueba(),
      { amount_total: 100 },
      'El monto no coincide: se esperaban 50000 centavos y llegaron 100',
    ],
    [
      'la moneda es distinta',
      ordenDePrueba(),
      { currency: 'usd' },
      'La moneda no coincide: se esperaba mxn y llegó usd',
    ],
    [
      'la orden está cancelada',
      ordenDePrueba({ estado: EstadoOrden.Cancelada }),
      {},
      'La orden está cancelada',
    ],
  ])('rechaza el aviso si %s', async (_caso, orden, cambios, detalle) => {
    manager.findOne.mockResolvedValue(orden);
    await servicio.procesar(...avisoFirmado(cambios));
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(
      WebhookEvento,
      'evt_prueba',
      { resultado: ResultadoWebhook.Rechazado, detalle },
    );
    expect(advertencia).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'x'.repeat(200)])(
    'rechaza sin buscar la orden si la referencia no puede ser una orden',
    async (referencia) => {
      await servicio.procesar(
        ...avisoFirmado({ client_reference_id: referencia }),
      );
      expect(manager.insert).toHaveBeenCalledWith(
        WebhookEvento,
        expect.objectContaining({ ordenId: null }),
      );
      expect(manager.findOne).not.toHaveBeenCalled();
      expect(manager.update).toHaveBeenCalledExactlyOnceWith(
        WebhookEvento,
        'evt_prueba',
        {
          resultado: ResultadoWebhook.Rechazado,
          detalle: 'La orden no existe',
        },
      );
    },
  );

  it('ignora otros tipos de evento y sesiones sin pagar', async () => {
    await servicio.procesar(...avisoFirmado({}, 'checkout.session.expired'));
    await servicio.procesar(...avisoFirmado({ payment_status: 'unpaid' }));
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('responde 400 si falta la firma o el cuerpo, o si no son válidos', async () => {
    const [cuerpo, firma] = avisoFirmado();
    const alterado = Buffer.from(cuerpo.toString().replace('50000', '1'));
    const casos: [Buffer | undefined, string | undefined][] = [
      [cuerpo, undefined],
      [undefined, firma],
      [cuerpo, 't=1,v1=abc'],
      [alterado, firma],
    ];
    for (const [c, f] of casos) {
      await expect(servicio.procesar(c, f)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('responde 500 si falla MySQL', async () => {
    manager.findOne.mockResolvedValue(ordenDePrueba());
    manager.update.mockRejectedValue(errorMysql('ER_LOCK_DEADLOCK'));
    await expect(servicio.procesar(...avisoFirmado())).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});
