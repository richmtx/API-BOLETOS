import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { DataSource, IsNull } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { COLA_CORREOS, OPCIONES_CORREO } from './correos.cola.js';
import { CorreosService } from './correos.service.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

describe('CorreosService', () => {
  let servicio: CorreosService;
  const manager = { existsBy: vi.fn() };
  const cola = { add: vi.fn(), on: vi.fn() };
  const bitacora = { registrar: vi.fn() };
  const trabajo = { isFailed: vi.fn(), retry: vi.fn() };

  const existen = (orden: boolean, boletos: boolean) =>
    manager.existsBy.mockImplementation((entidad: unknown) =>
      Promise.resolve(entidad === Orden ? orden : boletos),
    );

  beforeEach(async () => {
    vi.resetAllMocks();
    existen(true, true);
    cola.add.mockResolvedValue(trabajo);
    trabajo.isFailed.mockResolvedValue(false);
    const modulo = await Test.createTestingModule({
      providers: [
        CorreosService,
        { provide: DataSource, useValue: { manager } },
        { provide: getQueueToken(COLA_CORREOS), useValue: cola },
        { provide: BitacoraService, useValue: bitacora },
      ],
    }).compile();
    servicio = modulo.get(CorreosService);
  });

  it('encola solo el id de la orden, con un jobId fijo', async () => {
    await servicio.encolarSiFalta(ordenId);
    expect(manager.existsBy).toHaveBeenCalledWith(Orden, {
      id: ordenId,
      estado: EstadoOrden.Pagada,
      correoEnviadoEn: IsNull(),
    });
    expect(manager.existsBy).toHaveBeenCalledWith(Boleto, { ordenId });
    expect(cola.add).toHaveBeenCalledExactlyOnceWith(
      'enviar-boletos',
      { ordenId },
      { jobId: `correo-${ordenId}` },
    );
    expect(trabajo.retry).not.toHaveBeenCalled();
    expect(bitacora.registrar).toHaveBeenCalledExactlyOnceWith(ordenId, [
      { tipo: 'correo_encolado' },
    ]);
  });

  it.each([
    ['no está pagada o su correo ya se envió', false, true],
    ['no tiene boletos', true, false],
  ])('no encola si la orden %s', async (_caso, orden, boletos) => {
    existen(orden, boletos);
    await servicio.encolarSiFalta(ordenId);
    expect(cola.add).not.toHaveBeenCalled();
    expect(bitacora.registrar).not.toHaveBeenCalled();
  });

  it('lanza el error si no se pudo encolar', async () => {
    const error = new Error('sin conexión');
    cola.add.mockRejectedValue(error);
    await expect(servicio.encolarSiFalta(ordenId)).rejects.toBe(error);
    expect(bitacora.registrar).not.toHaveBeenCalled();
  });

  it('reinicia un correo que ya había agotado sus intentos', async () => {
    trabajo.isFailed.mockResolvedValue(true);
    await servicio.encolarSiFalta(ordenId);
    expect(trabajo.retry).toHaveBeenCalledExactlyOnceWith('failed', {
      resetAttemptsMade: true,
      resetAttemptsStarted: true,
    });
  });

  it('hace 8 intentos y conserva todos los fallidos', () => {
    expect(OPCIONES_CORREO).toEqual({
      attempts: 8,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: false,
    });
  });
});
