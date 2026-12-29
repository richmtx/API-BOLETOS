import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import Stripe from 'stripe';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { AvisoPago, COLA_WEBHOOKS } from './webhooks.cola.js';

const LARGO_ID_ORDEN = 36;

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly secreto: string;

  constructor(
    @InjectQueue(COLA_WEBHOOKS)
    private readonly cola: Queue<AvisoPago>,
    private readonly stripe: Stripe,
    private readonly bitacora: BitacoraService,
    config: ConfigService,
  ) {
    this.secreto = config.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
    if (!this.secreto.startsWith('whsec_')) {
      throw new Error(
        'STRIPE_WEBHOOK_SECRET debe empezar con whsec_. La API se detuvo porque no podría verificar los avisos de Stripe.',
      );
    }
    this.cola.on('error', (error) =>
      this.logger.error(`Error en la cola: ${this.describirError(error)}`),
    );
  }

  async recibir(cuerpo?: Buffer, firma?: string): Promise<void> {
    const aviso = this.verificarFirma(cuerpo, firma);

    if (
      aviso.type !== 'checkout.session.completed' ||
      aviso.data.object.payment_status !== 'paid'
    ) {
      return;
    }

    const sesion = aviso.data.object;
    // Un id más largo no puede ser de una orden y no cabría en la columna.
    const referencia = sesion.client_reference_id;
    const ordenId =
      referencia && referencia.length <= LARGO_ID_ORDEN ? referencia : null;

    try {
      await this.encolar({
        id: aviso.id,
        tipo: aviso.type,
        sesionId: sesion.id,
        ordenId,
        montoTotal: sesion.amount_total,
        moneda: sesion.currency,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo encolar el aviso ${aviso.id}: ${this.describirError(error)}`,
      );
      // Con un 500, Stripe vuelve a mandar el aviso.
      throw new InternalServerErrorException('No se pudo recibir el aviso');
    }

    // Sin esperarlo, para no retrasar la respuesta a Stripe.
    if (ordenId) {
      void this.bitacora.registrar(ordenId, [{ tipo: TipoPaso.AvisoRecibido }]);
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

  private async encolar(aviso: AvisoPago): Promise<void> {
    // Si el jobId ya existe, BullMQ no agrega nada y devuelve ese mismo id.
    const trabajo = await this.cola.add(aviso.tipo, aviso, { jobId: aviso.id });
    if (await trabajo.isFailed()) {
      await this.reiniciar(trabajo);
    }
  }

  private async reiniciar(trabajo: Job<AvisoPago>): Promise<void> {
    try {
      await trabajo.retry('failed', {
        resetAttemptsMade: true,
        resetAttemptsStarted: true,
      });
    } catch (error) {
      // Otro aviso igual pudo reiniciarlo al mismo tiempo: ya no está fallido.
      if (await trabajo.isFailed()) throw error;
    }
  }

  private describirError(error: unknown): string {
    if (!(error instanceof Error)) return 'error inesperado';
    // Al no poder conectar, Node puede dar un error sin mensaje, solo con código.
    return error.message || (error as { code?: string }).code || error.name;
  }
}
