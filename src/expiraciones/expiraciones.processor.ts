import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import { DelayedError } from 'bullmq';
import type { Job, Queue } from 'bullmq';
import { codigoDeError } from '../comun/codigo-de-error.js';
import {
  COLA_EXPIRACIONES,
  ExpiracionOrden,
  TRABAJO_REVISAR,
} from './expiraciones.cola.js';
import { ExpiracionesService } from './expiraciones.service.js';

// Varios a la vez, para que una revisión larga no retrase a las expiraciones.
@Processor(COLA_EXPIRACIONES, { concurrency: 5 })
export class ExpiracionesProcessor
  extends WorkerHost
  implements OnModuleDestroy
{
  private readonly logger = new Logger(ExpiracionesProcessor.name);

  constructor(
    private readonly expiracionesService: ExpiracionesService,
    @InjectQueue(COLA_EXPIRACIONES)
    private readonly cola: Queue<ExpiracionOrden>,
  ) {
    super();
  }

  /** Con Redis caído, BullMQ esperaría la conexión y la API nunca se apagaría. */
  async onModuleDestroy(): Promise<void> {
    const conexionCola = this.cola.getBackend();
    const redis = await conexionCola.client;
    if (redis.status !== 'ready') {
      await Promise.all([
        conexionCola.close(true),
        this.worker.getBackend().close(true),
      ]);
    }
  }

  async process(trabajo: Job<ExpiracionOrden>, token?: string): Promise<void> {
    const venceEn = await this.ejecutar(trabajo);
    if (venceEn) {
      // Agregarla otra vez no serviría: su jobId es el de este mismo trabajo.
      await trabajo.moveToDelayed(venceEn.getTime(), token);
      throw new DelayedError();
    }
  }

  @OnWorkerEvent('failed')
  alFallar(trabajo: Job<ExpiracionOrden> | undefined, error: Error): void {
    if (!trabajo) {
      this.logger.error(`Falló un trabajo que ya no existe: ${error.message}`);
      return;
    }
    // BullMQ solo pone finishedOn cuando ya no va a reintentar.
    const siguiente = trabajo.finishedOn
      ? 'Ya no quedan intentos'
      : 'Se reintentará';
    this.logger.error(
      `Falló el trabajo ${trabajo.id}, intento ${trabajo.attemptsMade} de ${trabajo.opts.attempts}: ${error.message}. ${siguiente}`,
    );
  }

  @OnWorkerEvent('error')
  alTenerError(error: Error & { code?: string }): void {
    this.logger.error(
      `Error en el worker: ${error.message || error.code || error.name}`,
    );
  }

  private async ejecutar(trabajo: Job<ExpiracionOrden>): Promise<Date | null> {
    const { ordenId } = trabajo.data;
    try {
      if (trabajo.name === TRABAJO_REVISAR) {
        await this.expiracionesService.revisarVencidas();
        return null;
      }
      return ordenId ? await this.expiracionesService.expirar(ordenId) : null;
    } catch (error) {
      // BullMQ guarda el error en Redis: el original puede traer datos
      // personales, así que solo se conserva su código.
      throw new Error(`No se pudo expirar: ${codigoDeError(error)}`);
    }
  }
}
