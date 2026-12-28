import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DelayedError } from 'bullmq';
import type { Job } from 'bullmq';
import { COLA_EXPIRACIONES, ExpiracionOrden } from './expiraciones.cola.js';
import { ExpiracionesProcessor } from './expiraciones.processor.js';
import { ExpiracionesService } from './expiraciones.service.js';

const moveToDelayed = vi.fn();

const trabajoDePrueba = (
  cambios: Partial<Job<ExpiracionOrden>> = {},
): Job<ExpiracionOrden> =>
  ({
    id: 'expirar-orden-1',
    name: 'expirar-orden',
    data: { ordenId: 'orden-1' },
    opts: { attempts: 5 },
    moveToDelayed,
    ...cambios,
  }) as unknown as Job<ExpiracionOrden>;

describe('ExpiracionesProcessor', () => {
  let procesador: ExpiracionesProcessor;
  let registroError: ReturnType<typeof vi.spyOn>;
  const servicio = { expirar: vi.fn(), revisarVencidas: vi.fn() };
  const conexionCola = { client: { status: 'ready' }, close: vi.fn() };
  const conexionWorker = { close: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    registroError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    servicio.expirar.mockResolvedValue(null);
    const modulo = await Test.createTestingModule({
      providers: [
        ExpiracionesProcessor,
        { provide: ExpiracionesService, useValue: servicio },
        {
          provide: getQueueToken(COLA_EXPIRACIONES),
          useValue: { getBackend: () => conexionCola },
        },
      ],
    }).compile();
    procesador = modulo.get(ExpiracionesProcessor);
  });

  afterEach(() => vi.restoreAllMocks());

  it('expira la orden del trabajo programado', async () => {
    await procesador.process(trabajoDePrueba(), 'token');
    expect(servicio.expirar).toHaveBeenCalledExactlyOnceWith('orden-1');
    expect(moveToDelayed).not.toHaveBeenCalled();
  });

  it('vuelve a programar el mismo trabajo si la orden todavía no vence', async () => {
    const venceEn = new Date(Date.now() + 60_000);
    servicio.expirar.mockResolvedValue(venceEn);
    await expect(
      procesador.process(trabajoDePrueba(), 'token'),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalledExactlyOnceWith(
      venceEn.getTime(),
      'token',
    );
  });

  it('ejecuta la revisión periódica', async () => {
    await procesador.process(
      trabajoDePrueba({ name: 'revisar-vencidas', data: {} }),
    );
    expect(servicio.revisarVencidas).toHaveBeenCalledTimes(1);
    expect(servicio.expirar).not.toHaveBeenCalled();
  });

  it('lanza el error solo con su código para que BullMQ reintente', async () => {
    servicio.expirar.mockRejectedValue(
      Object.assign(new Error('dato-privado'), { code: 'ECONNREFUSED' }),
    );
    const error = await procesador
      .process(trabajoDePrueba())
      .catch((e: Error) => e);
    expect((error as Error).message).toBe('No se pudo expirar: ECONNREFUSED');
    expect((error as Error).stack).not.toContain('dato-privado');
  });

  it('registra el trabajo, el intento, el total y el código', () => {
    const error = new Error('No se pudo expirar: ECONNREFUSED');
    procesador.alFallar(trabajoDePrueba({ attemptsMade: 2 }), error);
    expect(registroError).toHaveBeenLastCalledWith(
      'Falló el trabajo expirar-orden-1, intento 2 de 5: No se pudo expirar: ECONNREFUSED. Se reintentará',
    );

    procesador.alFallar(
      trabajoDePrueba({ attemptsMade: 5, finishedOn: Date.now() }),
      error,
    );
    expect(registroError).toHaveBeenLastCalledWith(
      'Falló el trabajo expirar-orden-1, intento 5 de 5: No se pudo expirar: ECONNREFUSED. Ya no quedan intentos',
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
