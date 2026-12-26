import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { ResultadoWebhook, WebhookEvento } from './webhook-evento.entity.js';

const LARGO_ID_ORDEN = 36;

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly secreto: string;

  constructor(
    private readonly dataSource: DataSource,
    private readonly stripe: Stripe,
    config: ConfigService,
  ) {
    this.secreto = config.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
    if (!this.secreto.startsWith('whsec_')) {
      throw new Error(
        'STRIPE_WEBHOOK_SECRET debe empezar con whsec_. La API se detuvo porque no podría verificar los avisos de Stripe.',
      );
    }
  }

  async procesar(cuerpo?: Buffer, firma?: string): Promise<void> {
    const aviso = this.verificarFirma(cuerpo, firma);

    if (
      aviso.type !== 'checkout.session.completed' ||
      aviso.data.object.payment_status !== 'paid'
    ) {
      return;
    }

    const sesion = aviso.data.object;
    let motivoRechazo: string | null;
    try {
      motivoRechazo = await this.dataSource.transaction((manager) =>
        this.registrarPago(manager, aviso, sesion),
      );
    } catch (error) {
      const codigo = this.codigoMysql(error) ?? 'error inesperado';
      this.logger.error(`No se pudo procesar el aviso ${aviso.id}: ${codigo}`);
      // Con un 500, Stripe vuelve a mandar el aviso.
      throw new InternalServerErrorException('No se pudo procesar el aviso');
    }

    if (motivoRechazo) {
      this.logger.warn(`Aviso ${aviso.id} rechazado: ${motivoRechazo}`);
    }
  }

  private verificarFirma(cuerpo?: Buffer, firma?: string): Stripe.Event {
    if (!cuerpo || !firma) {
      throw new BadRequestException('Falta el cuerpo o la firma del aviso');
    }
    try {
      return this.stripe.webhooks.constructEvent(cuerpo, firma, this.secreto);
    } catch {
      throw new BadRequestException('La firma del aviso no es válida');
    }
  }

  /** Devuelve el motivo si el aviso se rechazó, o null si se procesó o ya existía. */
  private async registrarPago(
    manager: EntityManager,
    aviso: Stripe.Event,
    sesion: Stripe.Checkout.Session,
  ): Promise<string | null> {
    // Un id más largo no puede ser de una orden y no cabría en la columna.
    const referencia = sesion.client_reference_id;
    const ordenId =
      referencia && referencia.length <= LARGO_ID_ORDEN ? referencia : null;

    try {
      await manager.insert(WebhookEvento, {
        id: aviso.id,
        tipo: aviso.type,
        ordenId,
        resultado: ResultadoWebhook.Procesado,
      });
    } catch (error) {
      // La llave primaria garantiza que un aviso repetido no se procese dos veces.
      if (this.codigoMysql(error) === 'ER_DUP_ENTRY') return null;
      throw error;
    }

    const orden = ordenId
      ? await manager.findOne(Orden, {
          where: { id: ordenId },
          lock: { mode: 'pessimistic_write' },
        })
      : null;

    const motivo = this.motivoDeRechazo(orden, sesion);
    if (motivo) {
      await manager.update(WebhookEvento, aviso.id, {
        resultado: ResultadoWebhook.Rechazado,
        detalle: motivo,
      });
      return motivo;
    }

    if (orden?.estado === EstadoOrden.Pendiente) {
      await manager.update(Orden, orden.id, { estado: EstadoOrden.Pagada });
    }
    return null;
  }

  private motivoDeRechazo(
    orden: Orden | null,
    sesion: Stripe.Checkout.Session,
  ): string | null {
    if (!orden) return 'La orden no existe';
    if (orden.stripeSessionId !== sesion.id) {
      return 'La sesión de pago no corresponde a la orden';
    }
    if (sesion.amount_total !== orden.totalCentavos) {
      return `El monto no coincide: se esperaban ${orden.totalCentavos} centavos y llegaron ${sesion.amount_total}`;
    }
    if (sesion.currency !== 'mxn') {
      return `La moneda no coincide: se esperaba mxn y llegó ${sesion.currency}`;
    }
    if (orden.estado === EstadoOrden.Cancelada) {
      return 'La orden está cancelada';
    }
    return null;
  }

  private codigoMysql(error: unknown): string | undefined {
    return error instanceof QueryFailedError
      ? (error.driverError as { code?: string }).code
      : undefined;
  }
}
