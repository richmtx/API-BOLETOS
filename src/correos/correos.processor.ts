import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Inject, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Job, Queue } from 'bullmq';
import type { Transporter } from 'nodemailer';
import { Repository } from 'typeorm';
import { Boleto } from '../boletos/boleto.entity.js';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { Orden } from '../ordenes/orden.entity.js';
import { COLA_CORREOS, CorreoBoletos } from './correos.cola.js';
import { crearCorreoBoletos } from './plantilla-boletos.js';
import { TRANSPORTE_CORREO } from './transporte-correo.js';

@Processor(COLA_CORREOS)
export class CorreosProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(CorreosProcessor.name);
  private readonly remitente: string;

  constructor(
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    @InjectRepository(Boleto)
    private readonly boletosRepositorio: Repository<Boleto>,
    @Inject(TRANSPORTE_CORREO)
    private readonly transporte: Transporter,
    @InjectQueue(COLA_CORREOS)
    private readonly cola: Queue<CorreoBoletos>,
    config: ConfigService,
  ) {
    super();
    this.remitente = config.get<string>(
      'CORREO_REMITENTE',
      'Boletera <boletos@boletera.local>',
    );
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

  async process(trabajo: Job<CorreoBoletos>): Promise<void> {
    try {
      await this.enviar(trabajo.data.ordenId);
    } catch (error) {
      // BullMQ guarda el error en Redis y el original puede traer el correo del
      // comprador, así que solo se conserva su código.
      throw new Error(`No se pudo enviar el correo: ${codigoDeError(error)}`);
    }
  }

  @OnWorkerEvent('failed')
  alFallar(trabajo: Job<CorreoBoletos> | undefined, error: Error): void {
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

  private async enviar(ordenId: string): Promise<void> {
    const orden = await this.ordenesRepositorio.findOneOrFail({
      where: { id: ordenId },
      relations: { evento: true },
    });
    if (orden.correoEnviadoEn) return;

    const boletos = await this.boletosRepositorio.find({
      where: { ordenId },
      // Un orden estable mantiene la numeración de los boletos en cada intento.
      order: { id: 'ASC' },
    });

    await this.transporte.sendMail({
      ...(await crearCorreoBoletos(orden, boletos)),
      from: this.remitente,
      // Como objeto, nodemailer no interpreta el nombre como otra dirección.
      to: { name: orden.nombreComprador, address: orden.correoComprador },
      // Si un reintento repite el envío, es reconocible como el mismo mensaje.
      messageId: `<boletos-${orden.id}@boletera.local>`,
    });

    await this.ordenesRepositorio.update(orden.id, {
      correoEnviadoEn: new Date(),
    });
  }
}
