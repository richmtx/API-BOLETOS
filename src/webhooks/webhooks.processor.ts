import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { BitacoraService, PasoGuardado } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { crearBoletos } from '../boletos/crear-boletos.js';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { CorreosService } from '../correos/correos.service.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { ResultadoWebhook, WebhookEvento } from './webhook-evento.entity.js';
import { AvisoPago, COLA_WEBHOOKS } from './webhooks.cola.js';

@Processor(COLA_WEBHOOKS)
export class WebhooksProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(WebhooksProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectQueue(COLA_WEBHOOKS)
    private readonly cola: Queue<AvisoPago>,
    private readonly correosService: CorreosService,
    private readonly bitacora: BitacoraService,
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

  async process(trabajo: Job<AvisoPago>): Promise<void> {
    const aviso = trabajo.data;
    let motivoRechazo: string | null;
    const pasos: PasoGuardado[] = [];
    if (aviso.ordenId) {
      // Este trabajo puede empezar antes de que se guarde ese paso: aquí se
      // asegura que quede antes del pago. Si ya está, no se repite. Va fuera de
      // la transacción porque dentro no se vería lo que se acaba de guardar.
      await this.bitacora.registrar(aviso.ordenId, [
        { tipo: TipoPaso.AvisoRecibido },
      ]);
    }
    try {
      motivoRechazo = await this.dataSource.transaction((manager) =>
        this.registrarPago(manager, aviso, pasos),
      );
    } catch (error) {
      // BullMQ guarda el error en Redis: el original puede traer datos de la
      // consulta o de la conexión, así que solo se conserva su código.
      throw new Error(`No se pudo procesar el aviso: ${codigoDeError(error)}`);
    }

    this.bitacora.publicar(pasos);

    // Un rechazo es un trabajo terminado: reintentarlo daría el mismo resultado.
    if (motivoRechazo) {
      this.logger.warn(`Aviso ${aviso.id} rechazado: ${motivoRechazo}`);
    }

    // También con un aviso repetido: si antes se guardó el pago pero no se pudo
    // encolar el correo, el reintento llega hasta aquí y lo encola.
    if (aviso.ordenId) {
      await this.encolarCorreo(aviso.ordenId);
    }
  }

  private async encolarCorreo(ordenId: string): Promise<void> {
    try {
      await this.correosService.encolarSiFalta(ordenId);
    } catch (error) {
      throw new Error(`No se pudo encolar el correo: ${codigoDeError(error)}`);
    }
  }

  @OnWorkerEvent('failed')
  alFallar(trabajo: Job<AvisoPago> | undefined, error: Error): void {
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

  /**
   * Agrega a `pasos` lo que se debe transmitir al confirmar la transacción.
   * Devuelve el motivo si el aviso se rechazó, o null si se procesó o ya existía.
   */
  private async registrarPago(
    manager: EntityManager,
    aviso: AvisoPago,
    pasos: PasoGuardado[],
  ): Promise<string | null> {
    try {
      await manager.insert(WebhookEvento, {
        id: aviso.id,
        tipo: aviso.tipo,
        ordenId: aviso.ordenId,
        resultado: ResultadoWebhook.Procesado,
      });
    } catch (error) {
      // La llave primaria garantiza que un aviso repetido no se procese dos veces.
      if (
        error instanceof QueryFailedError &&
        codigoDeError(error) === 'ER_DUP_ENTRY'
      ) {
        return null;
      }
      throw error;
    }

    const orden = aviso.ordenId
      ? await manager.findOne(Orden, {
          where: { id: aviso.ordenId },
          lock: { mode: 'pessimistic_write' },
        })
      : null;

    const motivo = this.motivoDeRechazo(orden, aviso);
    if (motivo) {
      await manager.update(WebhookEvento, aviso.id, {
        resultado: ResultadoWebhook.Rechazado,
        detalle: motivo,
      });
      return motivo;
    }

    if (orden?.estado === EstadoOrden.Pendiente) {
      await manager.update(Orden, orden.id, { estado: EstadoOrden.Pagada });
      await crearBoletos(manager, orden);
      pasos.push(
        ...(await this.bitacora.anotar(manager, orden.id, [
          { tipo: TipoPaso.PagoConfirmado },
          { tipo: TipoPaso.BoletosGenerados },
        ])),
      );
    }
    return null;
  }

  private motivoDeRechazo(
    orden: Orden | null,
    aviso: AvisoPago,
  ): string | null {
    if (!orden) return 'La orden no existe';
    if (orden.stripeSessionId !== aviso.sesionId) {
      return 'La sesión de pago no corresponde a la orden';
    }
    if (aviso.montoTotal !== orden.totalCentavos) {
      return `El monto no coincide: se esperaban ${orden.totalCentavos} centavos y llegaron ${aviso.montoTotal}`;
    }
    if (aviso.moneda !== 'mxn') {
      return `La moneda no coincide: se esperaba mxn y llegó ${aviso.moneda}`;
    }
    if (orden.estado === EstadoOrden.Cancelada) {
      return 'La orden está cancelada';
    }
    return null;
  }
}
