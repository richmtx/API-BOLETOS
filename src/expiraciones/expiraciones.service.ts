import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import Stripe from 'stripe';
import { DataSource, LessThanOrEqual } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { Evento } from '../eventos/evento.entity.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import {
  COLA_EXPIRACIONES,
  ExpiracionOrden,
  INTERVALO_REVISION_MS,
  OPCIONES_REVISION,
  TRABAJO_EXPIRAR,
  TRABAJO_REVISAR,
} from './expiraciones.cola.js';

const MAXIMO_POR_REVISION = 100;
const CONSULTAS_POR_INTENTO = 3;

// Por defecto Stripe espera 80 segundos por petición y detendría la cola.
const OPCIONES_STRIPE = { timeout: 10_000, maxNetworkRetries: 1 };

@Injectable()
export class ExpiracionesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ExpiracionesService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly stripe: Stripe,
    private readonly bitacora: BitacoraService,
    @InjectQueue(COLA_EXPIRACIONES)
    private readonly cola: Queue<ExpiracionOrden>,
  ) {
    this.cola.on('error', (error: Error & { code?: string }) =>
      this.logger.error(
        `Error en la cola: ${error.message || error.code || error.name}`,
      ),
    );
  }

  /** No espera a Redis: si está caído, la revisión se programa cuando vuelva. */
  async onApplicationBootstrap(): Promise<void> {
    const redis = await this.cola.getBackend().client;
    redis.on('ready', () => void this.programarRevision());
    if (redis.status === 'ready') {
      await this.programarRevision();
    }
  }

  /** Agrega el trabajo que expira la orden a su hora. */
  async programar(orden: Pick<Orden, 'id' | 'expiraEn'>): Promise<void> {
    if (!orden.expiraEn) return;
    await this.cola.add(
      TRABAJO_EXPIRAR,
      { ordenId: orden.id },
      {
        jobId: `expirar-${orden.id}`,
        delay: Math.max(0, orden.expiraEn.getTime() - Date.now()),
      },
    );
  }

  /**
   * Cancela la orden vencida y devuelve sus boletos. Si todavía no vence,
   * devuelve la hora en que se debe volver a intentar.
   */
  async expirar(ordenId: string): Promise<Date | null> {
    const orden = await this.dataSource.manager.findOneBy(Orden, {
      id: ordenId,
    });
    if (orden?.estado !== EstadoOrden.Pendiente || !orden.expiraEn) return null;
    if (orden.expiraEn.getTime() > Date.now()) return orden.expiraEn;

    const { stripeSessionId } = orden;
    if (stripeSessionId && !(await this.cerrarSesion(stripeSessionId))) {
      this.logger.warn(
        `La orden ${ordenId} venció, pero ya se pagó: no se cancela y queda en espera del aviso de Stripe`,
      );
      return null;
    }

    await this.cancelar(ordenId, stripeSessionId);
    return null;
  }

  /** Expira las órdenes vencidas que se quedaron sin trabajo programado. */
  async revisarVencidas(): Promise<void> {
    const vencidas = await this.dataSource.manager.find(Orden, {
      select: { id: true },
      where: {
        estado: EstadoOrden.Pendiente,
        expiraEn: LessThanOrEqual(new Date()),
      },
      order: { expiraEn: 'ASC' },
      take: MAXIMO_POR_REVISION,
    });
    for (const { id } of vencidas) {
      try {
        await this.expirar(id);
      } catch (error) {
        this.logger.error(
          `La revisión no pudo expirar la orden ${id}: ${codigoDeError(error)}`,
        );
      }
    }
  }

  private async programarRevision(): Promise<void> {
    try {
      // Con el mismo id, BullMQ actualiza el programador en vez de duplicarlo.
      await this.cola.upsertJobScheduler(
        TRABAJO_REVISAR,
        { every: INTERVALO_REVISION_MS },
        { name: TRABAJO_REVISAR, opts: OPCIONES_REVISION },
      );
    } catch (error) {
      this.logger.error(
        `No se pudo programar la revisión de órdenes vencidas: ${codigoDeError(error)}`,
      );
    }
  }

  /** Devuelve false si la sesión ya se pagó, o true si ya no se puede pagar. */
  private async cerrarSesion(sesionId: string): Promise<boolean> {
    const { sessions } = this.stripe.checkout;
    for (let consulta = 1; ; consulta++) {
      const { status } = await sessions.retrieve(sesionId, {}, OPCIONES_STRIPE);
      if (status === 'complete') return false;
      if (status === 'expired') return true;
      try {
        await sessions.expire(sesionId, {}, OPCIONES_STRIPE);
        return true;
      } catch (error) {
        // Stripe la rechaza si cambió de estado, por ejemplo si se acaba de
        // pagar: hay que consultarla otra vez antes de decidir.
        const rechazada =
          error instanceof Stripe.errors.StripeInvalidRequestError;
        if (!rechazada || consulta === CONSULTAS_POR_INTENTO) throw error;
      }
    }
  }

  private async cancelar(
    ordenId: string,
    sesionRevisada: string | null,
  ): Promise<void> {
    const pasos = await this.dataSource.transaction(async (manager) => {
      const orden = await manager.findOne(Orden, {
        where: { id: ordenId },
        lock: { mode: 'pessimistic_write' },
      });
      // Con el bloqueo, solo la primera expiración la encuentra pendiente: así
      // los boletos se devuelven una sola vez.
      if (orden?.estado !== EstadoOrden.Pendiente) return [];
      if (orden.stripeSessionId !== sesionRevisada) {
        throw Object.assign(new Error('La sesión de pago cambió'), {
          code: 'SESION_CAMBIADA',
        });
      }

      await manager.update(Orden, ordenId, { estado: EstadoOrden.Cancelada });
      await manager.increment(
        Evento,
        { id: orden.eventoId },
        'boletosDisponibles',
        orden.cantidad,
      );
      return this.bitacora.anotar(manager, ordenId, [
        { tipo: TipoPaso.OrdenExpirada },
      ]);
    });
    this.bitacora.publicar(pasos);
  }
}
