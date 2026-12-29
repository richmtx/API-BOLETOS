import {
  BadGatewayException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import Stripe from 'stripe';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Evento } from '../eventos/evento.entity.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { PagosService } from './pagos.service.js';

const unDiaEnMs = 24 * 60 * 60 * 1000;
const ordenId = '11111111-1111-4111-8111-111111111111';

const ordenDePrueba = (cambios: Partial<Orden> = {}): Orden =>
  ({
    id: ordenId,
    correoComprador: 'ana@ejemplo.com',
    cantidad: 2,
    precioUnitarioCentavos: 25000,
    estado: EstadoOrden.Pendiente,
    stripeSessionId: null,
    expiraEn: new Date(Date.now() + unDiaEnMs),
    evento: {
      id: 7,
      nombre: 'Concierto de prueba',
      fecha: new Date(Date.now() + unDiaEnMs),
    } as Evento,
    ...cambios,
  }) as Orden;

// La consulta solo guarda la sesión si la orden sigue pendiente y sin vencer.
const vigente = [
  {
    id: ordenId,
    estado: EstadoOrden.Pendiente,
    expiraEn: expect.objectContaining({ type: 'moreThan' }),
  },
  {
    id: ordenId,
    estado: EstadoOrden.Pendiente,
    expiraEn: expect.objectContaining({ type: 'isNull' }),
  },
];

describe('PagosService', () => {
  let servicio: PagosService;
  const manager = { update: vi.fn() };
  const repositorio = {
    findOne: vi.fn(),
    manager: { transaction: vi.fn() },
  };
  const bitacora = { anotar: vi.fn(), publicar: vi.fn() };
  const pasos = [{ id: 1 }];
  const sesiones = { create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() };
  const config = {
    get: (_clave: string, porDefecto: string) => porDefecto,
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    manager.update.mockResolvedValue({ affected: 1 });
    repositorio.manager.transaction.mockImplementation(
      (trabajo: (m: typeof manager) => unknown) => trabajo(manager),
    );
    bitacora.anotar.mockResolvedValue(pasos);
    const modulo = await Test.createTestingModule({
      providers: [
        PagosService,
        { provide: getRepositoryToken(Orden), useValue: repositorio },
        { provide: Stripe, useValue: { checkout: { sessions: sesiones } } },
        { provide: BitacoraService, useValue: bitacora },
        { provide: ConfigService, useValue: config },
      ],
    })
      .setLogger(false)
      .compile();
    servicio = modulo.get(PagosService);
  });

  it('crea una sesión nueva, guarda solo su id y devuelve la url', async () => {
    repositorio.findOne.mockResolvedValue(ordenDePrueba());
    sesiones.create.mockResolvedValue({ id: 'cs_nueva', url: 'url-nueva' });

    await expect(servicio.crear(ordenId)).resolves.toEqual({
      url: 'url-nueva',
    });

    const urlOrden = `http://localhost:4200/ordenes/${ordenId}`;
    expect(sesiones.create).toHaveBeenCalledExactlyOnceWith(
      {
        mode: 'payment',
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: 'mxn',
              product_data: { name: 'Concierto de prueba' },
              unit_amount: 25000,
            },
            quantity: 2,
          },
        ],
        customer_email: 'ana@ejemplo.com',
        client_reference_id: ordenId,
        metadata: { ordenId },
        locale: 'es-419',
        success_url: `${urlOrden}?pago=exitoso`,
        cancel_url: `${urlOrden}?pago=cancelado`,
      },
      { idempotencyKey: `${ordenId}-inicial` },
    );
    expect(sesiones.retrieve).not.toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Orden, vigente, {
      stripeSessionId: 'cs_nueva',
    });
  });

  it('anota sesion_pago_creada en la transacción y la transmite al terminar', async () => {
    repositorio.findOne.mockResolvedValue(ordenDePrueba());
    sesiones.create.mockResolvedValue({ id: 'cs_nueva', url: 'url-nueva' });
    repositorio.manager.transaction.mockImplementation(
      async (trabajo: (m: typeof manager) => unknown) => {
        const resultado = await trabajo(manager);
        expect(bitacora.publicar).not.toHaveBeenCalled();
        return resultado;
      },
    );
    await servicio.crear(ordenId);
    expect(bitacora.anotar).toHaveBeenCalledExactlyOnceWith(manager, ordenId, [
      { tipo: 'sesion_pago_creada' },
    ]);
    expect(bitacora.publicar).toHaveBeenCalledExactlyOnceWith(pasos);
  });

  it('reutiliza la url de una sesión abierta', async () => {
    repositorio.findOne.mockResolvedValue(
      ordenDePrueba({ stripeSessionId: 'cs_abierta' }),
    );
    sesiones.retrieve.mockResolvedValue({
      id: 'cs_abierta',
      status: 'open',
      url: 'url-abierta',
    });

    await expect(servicio.crear(ordenId)).resolves.toEqual({
      url: 'url-abierta',
    });
    expect(sesiones.retrieve).toHaveBeenCalledWith('cs_abierta');
    expect(sesiones.create).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('responde 409 si la sesión ya está completa', async () => {
    repositorio.findOne.mockResolvedValue(
      ordenDePrueba({ stripeSessionId: 'cs_completa' }),
    );
    sesiones.retrieve.mockResolvedValue({
      id: 'cs_completa',
      status: 'complete',
      url: null,
    });

    await expect(servicio.crear(ordenId)).rejects.toThrow(
      new ConflictException(
        'El pago de esta orden ya se realizó y se está confirmando',
      ),
    );
    expect(sesiones.create).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('crea otra sesión si la anterior expiró', async () => {
    repositorio.findOne.mockResolvedValue(
      ordenDePrueba({ stripeSessionId: 'cs_expirada' }),
    );
    sesiones.retrieve.mockResolvedValue({
      id: 'cs_expirada',
      status: 'expired',
      url: null,
    });
    sesiones.create.mockResolvedValue({ id: 'cs_nueva', url: 'url-nueva' });

    await expect(servicio.crear(ordenId)).resolves.toEqual({
      url: 'url-nueva',
    });
    expect(sesiones.create).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      idempotencyKey: `${ordenId}-cs_expirada`,
    });
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Orden, vigente, {
      stripeSessionId: 'cs_nueva',
    });
  });

  it.each([EstadoOrden.Pagada, EstadoOrden.Cancelada])(
    'responde 409 si la orden está %s',
    async (estado) => {
      repositorio.findOne.mockResolvedValue(ordenDePrueba({ estado }));
      await expect(servicio.crear(ordenId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(sesiones.create).not.toHaveBeenCalled();
    },
  );

  it('responde 409 si la orden ya venció, aunque siga pendiente', async () => {
    repositorio.findOne.mockResolvedValue(
      ordenDePrueba({
        stripeSessionId: 'cs_abierta',
        expiraEn: new Date(Date.now() - 1),
      }),
    );
    await expect(servicio.crear(ordenId)).rejects.toThrow(
      new ConflictException(
        'La orden ya venció. Crea una nueva para comprar tus boletos',
      ),
    );
    expect(sesiones.retrieve).not.toHaveBeenCalled();
    expect(sesiones.create).not.toHaveBeenCalled();
  });

  it('permite pagar una orden antigua sin hora de vencimiento', async () => {
    repositorio.findOne.mockResolvedValue(ordenDePrueba({ expiraEn: null }));
    sesiones.create.mockResolvedValue({ id: 'cs_nueva', url: 'url-nueva' });
    await expect(servicio.crear(ordenId)).resolves.toEqual({
      url: 'url-nueva',
    });
  });

  it.each([
    ['', () => sesiones.expire.mockResolvedValue({ status: 'expired' })],
    [
      ', aunque no se pueda cerrar',
      () => sesiones.expire.mockRejectedValue(new Error('detalle interno')),
    ],
  ])(
    'cierra la sesión nueva y responde 409 si la orden venció mientras tanto%s',
    async (_caso, prepararCierre) => {
      repositorio.findOne.mockResolvedValue(ordenDePrueba());
      manager.update.mockResolvedValue({ affected: 0 });
      sesiones.create.mockResolvedValue({ id: 'cs_nueva', url: 'url-nueva' });
      prepararCierre();
      await expect(servicio.crear(ordenId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(sesiones.expire).toHaveBeenCalledExactlyOnceWith('cs_nueva');
      expect(bitacora.anotar).not.toHaveBeenCalled();
    },
  );

  it('responde 409 si el evento ya pasó', async () => {
    repositorio.findOne.mockResolvedValue(
      ordenDePrueba({
        evento: { fecha: new Date(Date.now() - unDiaEnMs) } as Evento,
      }),
    );
    await expect(servicio.crear(ordenId)).rejects.toThrow(
      new ConflictException('El evento ya pasó'),
    );
    expect(sesiones.create).not.toHaveBeenCalled();
  });

  it('responde 404 si la orden no existe', async () => {
    repositorio.findOne.mockResolvedValue(null);
    await expect(servicio.crear(ordenId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(sesiones.create).not.toHaveBeenCalled();
  });

  it.each([
    ['crear', null],
    ['consultar', 'cs_abierta'],
  ])(
    'responde 502 sin detalles internos si Stripe falla al %s la sesión',
    async (_accion, stripeSessionId) => {
      const falla = new Error('detalle interno');
      repositorio.findOne.mockResolvedValue(ordenDePrueba({ stripeSessionId }));
      sesiones.create.mockRejectedValue(falla);
      sesiones.retrieve.mockRejectedValue(falla);

      await expect(servicio.crear(ordenId)).rejects.toThrow(
        new BadGatewayException(
          'No se pudo procesar el pago con Stripe. Intenta de nuevo más tarde',
        ),
      );
      expect(manager.update).not.toHaveBeenCalled();
    },
  );
});
