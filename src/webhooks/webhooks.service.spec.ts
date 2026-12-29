import { getQueueToken } from '@nestjs/bullmq';
import {
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { COLA_WEBHOOKS } from './webhooks.cola.js';
import { WebhooksService } from './webhooks.service.js';

const secreto = 'whsec_prueba';
const ordenId = '11111111-1111-4111-8111-111111111111';
// Solo se usa para firmar y verificar: no hace llamadas a Stripe.
const stripe = new Stripe('sk_test_prueba');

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
        customer_email: 'ana@ejemplo.com',
        customer_details: { name: 'Ana', email: 'ana@ejemplo.com' },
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

describe('WebhooksService', () => {
  let servicio: WebhooksService;
  const cola = { add: vi.fn(), on: vi.fn() };
  const trabajo = { isFailed: vi.fn(), retry: vi.fn() };
  const config = { getOrThrow: vi.fn() };
  const bitacora = { registrar: vi.fn() };

  const crearServicio = async () => {
    const modulo = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: getQueueToken(COLA_WEBHOOKS), useValue: cola },
        { provide: Stripe, useValue: stripe },
        { provide: BitacoraService, useValue: bitacora },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    return modulo.get(WebhooksService);
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    config.getOrThrow.mockReturnValue(secreto);
    cola.add.mockResolvedValue(trabajo);
    trabajo.isFailed.mockResolvedValue(false);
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

  it('encola el pago con el id del aviso como jobId y sin datos personales', async () => {
    await servicio.recibir(...avisoFirmado());
    expect(cola.add).toHaveBeenCalledExactlyOnceWith(
      'checkout.session.completed',
      {
        id: 'evt_prueba',
        tipo: 'checkout.session.completed',
        sesionId: 'cs_prueba',
        ordenId,
        montoTotal: 50000,
        moneda: 'mxn',
      },
      { jobId: 'evt_prueba' },
    );
    expect(trabajo.retry).not.toHaveBeenCalled();
  });

  it('registra aviso_recibido después de encolar, sin esperar a la bitácora', async () => {
    bitacora.registrar.mockReturnValue(new Promise(() => {}));
    await servicio.recibir(...avisoFirmado());
    expect(bitacora.registrar).toHaveBeenCalledExactlyOnceWith(ordenId, [
      { tipo: 'aviso_recibido' },
    ]);
    expect(cola.add.mock.invocationCallOrder[0]).toBeLessThan(
      bitacora.registrar.mock.invocationCallOrder[0],
    );
  });

  it.each([null, 'x'.repeat(200)])(
    'encola sin orden si la referencia no puede ser una orden',
    async (referencia) => {
      await servicio.recibir(
        ...avisoFirmado({ client_reference_id: referencia }),
      );
      expect(cola.add).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ordenId: null }),
        expect.anything(),
      );
      expect(bitacora.registrar).not.toHaveBeenCalled();
    },
  );

  it('reinicia con los intentos en cero un trabajo que ya estaba fallido', async () => {
    trabajo.isFailed.mockResolvedValue(true);
    await servicio.recibir(...avisoFirmado());
    expect(trabajo.retry).toHaveBeenCalledExactlyOnceWith('failed', {
      resetAttemptsMade: true,
      resetAttemptsStarted: true,
    });
  });

  it('no falla si otro aviso igual reinició el trabajo al mismo tiempo', async () => {
    trabajo.isFailed.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    trabajo.retry.mockRejectedValue(new Error('no está fallido'));
    await expect(servicio.recibir(...avisoFirmado())).resolves.toBeUndefined();
  });

  it('responde 500 si no se pudo reiniciar y el trabajo sigue fallido', async () => {
    trabajo.isFailed.mockResolvedValue(true);
    trabajo.retry.mockRejectedValue(new Error('error de Redis'));
    await expect(servicio.recibir(...avisoFirmado())).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('ignora otros tipos de evento y sesiones sin pagar', async () => {
    await servicio.recibir(...avisoFirmado({}, 'checkout.session.expired'));
    await servicio.recibir(...avisoFirmado({ payment_status: 'unpaid' }));
    expect(cola.add).not.toHaveBeenCalled();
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
      await expect(servicio.recibir(c, f)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(cola.add).not.toHaveBeenCalled();
  });

  it('responde 500 si Redis no está disponible', async () => {
    cola.add.mockRejectedValue(new Error('sin conexión'));
    await expect(servicio.recibir(...avisoFirmado())).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
    expect(bitacora.registrar).not.toHaveBeenCalled();
  });
});
