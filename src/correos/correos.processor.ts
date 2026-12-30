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
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { listarBoletos } from '../boletos/listar-boletos.js';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { leerModoDemo } from '../comun/modo-demo.js';
import { leerUrlFrontend } from '../comun/url-frontend.js';
import { Orden } from '../ordenes/orden.entity.js';
import {
  calcularProximoIntento,
  COLA_CORREOS,
  CorreoBoletos,
} from './correos.cola.js';
import { crearCorreoBoletos } from './plantilla-boletos.js';
import { TRANSPORTE_CORREO } from './transporte-correo.js';

export const FALLA_SIMULADA = 'FALLA_SIMULADA';

@Processor(COLA_CORREOS)
export class CorreosProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(CorreosProcessor.name);
  private readonly remitente: string;
  private readonly modoDemo: boolean;
  private readonly urlFrontend: string;

  constructor(
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    @InjectRepository(Boleto)
    private readonly boletosRepositorio: Repository<Boleto>,
    @Inject(TRANSPORTE_CORREO)
    private readonly transporte: Transporter,
    @InjectQueue(COLA_CORREOS)
    private readonly cola: Queue<CorreoBoletos>,
    private readonly bitacora: BitacoraService,
    config: ConfigService,
  ) {
    super();
    this.remitente = config.get<string>(
      'CORREO_REMITENTE',
      'Boletera <boletos@boletera.local>',
    );
    this.modoDemo = leerModoDemo(config);
    this.urlFrontend = leerUrlFrontend(config);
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
      await this.enviar(trabajo);
    } catch (error) {
      // BullMQ guarda el error en Redis y el original puede traer el correo del
      // comprador, así que solo se conserva su código.
      const code = codigoDeError(error);
      throw Object.assign(new Error(`No se pudo enviar el correo: ${code}`), {
        code,
      });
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
    this.registrarFalla(trabajo, error).catch((falla: unknown) =>
      this.logger.warn(
        `No se pudo registrar la falla del trabajo ${trabajo.id}: ${codigoDeError(falla)}`,
      ),
    );
  }

  @OnWorkerEvent('error')
  alTenerError(error: Error & { code?: string }): void {
    this.logger.error(
      `Error en el worker: ${error.message || error.code || error.name}`,
    );
  }

  private async registrarFalla(
    trabajo: Job<CorreoBoletos>,
    error: Error,
  ): Promise<void> {
    const proximoIntentoEn = await calcularProximoIntento(trabajo, error);
    const codigoError = codigoDeError(error);
    await this.bitacora.registrar(trabajo.data.ordenId, [
      // El primer intento puede fallar antes de que se guarde ese paso.
      { tipo: TipoPaso.CorreoEncolado },
      {
        tipo: TipoPaso.CorreoFallido,
        intento: trabajo.attemptsMade,
        intentosTotales: trabajo.opts.attempts,
        proximoIntentoEn,
        codigoError,
        simulado: codigoError === FALLA_SIMULADA,
      },
    ]);
  }

  private async enviar(trabajo: Job<CorreoBoletos>): Promise<void> {
    const { ordenId } = trabajo.data;
    const orden = await this.ordenesRepositorio.findOneOrFail({
      where: { id: ordenId },
      relations: { evento: true },
    });
    if (orden.correoEnviadoEn) return;

    // attemptsMade cuenta los intentos que ya fallaron, sin incluir este.
    if (this.modoDemo && trabajo.attemptsMade < orden.fallasCorreoSimuladas) {
      throw Object.assign(new Error('Falla simulada'), {
        code: FALLA_SIMULADA,
      });
    }

    const boletos = await listarBoletos(this.boletosRepositorio, ordenId);

    await this.transporte.sendMail({
      ...(await crearCorreoBoletos(orden, boletos, this.urlFrontend)),
      from: this.remitente,
      // Como objeto, nodemailer no interpreta el nombre como otra dirección.
      to: { name: orden.nombreComprador, address: orden.correoComprador },
      // Si un reintento repite el envío, es reconocible como el mismo mensaje.
      messageId: `<boletos-${orden.id}@boletera.local>`,
    });

    const pasos = await this.ordenesRepositorio.manager.transaction(
      async (manager) => {
        await manager.update(Orden, orden.id, { correoEnviadoEn: new Date() });
        return this.bitacora.anotar(manager, orden.id, [
          { tipo: TipoPaso.CorreoEncolado },
          { tipo: TipoPaso.CorreoEnviado },
        ]);
      },
    );
    this.bitacora.publicar(pasos);
  }
}
