import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import Stripe from 'stripe';
import { Repository } from 'typeorm';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';

@Injectable()
export class PagosService {
  private readonly logger = new Logger(PagosService.name);

  constructor(
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    private readonly stripe: Stripe,
    private readonly config: ConfigService,
  ) {}

  async crear(ordenId: string): Promise<{ url: string }> {
    const orden = await this.buscarOrden(ordenId);

    if (orden.estado !== EstadoOrden.Pendiente) {
      throw new ConflictException(
        `La orden no está pendiente de pago: está ${orden.estado}`,
      );
    }

    if (orden.evento.fecha.getTime() <= Date.now()) {
      throw new ConflictException('El evento ya pasó');
    }

    const sesionAnteriorId = orden.stripeSessionId;
    if (sesionAnteriorId) {
      const sesionAnterior = await this.llamarStripe(() =>
        this.stripe.checkout.sessions.retrieve(sesionAnteriorId),
      );

      if (sesionAnterior.status === 'complete') {
        throw new ConflictException(
          'El pago de esta orden ya se realizó y se está confirmando',
        );
      }

      if (sesionAnterior.status !== 'expired') {
        return { url: this.obtenerUrl(sesionAnterior) };
      }
    }

    const sesion = await this.crearSesion(orden);
    const url = this.obtenerUrl(sesion);
    await this.ordenesRepositorio.update(orden.id, {
      stripeSessionId: sesion.id,
    });
    return { url };
  }

  private async buscarOrden(id: string): Promise<Orden> {
    const orden = await this.ordenesRepositorio.findOne({
      where: { id },
      relations: { evento: true },
    });
    if (!orden) {
      throw new NotFoundException(`No existe una orden con id ${id}`);
    }
    return orden;
  }

  private crearSesion(orden: Orden): Promise<Stripe.Checkout.Session> {
    const appUrl = this.config.get<string>('APP_URL', 'http://localhost:3000');
    // Temporal: mientras no hay front, Stripe regresa a la consulta de la orden.
    const urlOrden = `${appUrl}/ordenes/${orden.id}`;

    return this.llamarStripe(() =>
      this.stripe.checkout.sessions.create(
        {
          mode: 'payment',
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              price_data: {
                currency: 'mxn',
                product_data: { name: orden.evento.nombre },
                unit_amount: orden.precioUnitarioCentavos,
              },
              quantity: orden.cantidad,
            },
          ],
          customer_email: orden.correoComprador,
          client_reference_id: orden.id,
          metadata: { ordenId: orden.id },
          locale: 'es-419',
          success_url: urlOrden,
          cancel_url: urlOrden,
        },
        // Dos peticiones simultáneas comparten la llave y reciben la misma sesión.
        {
          idempotencyKey: `${orden.id}-${orden.stripeSessionId ?? 'inicial'}`,
        },
      ),
    );
  }

  private obtenerUrl(sesion: Stripe.Checkout.Session): string {
    if (!sesion.url) {
      this.logger.error(`La sesión ${sesion.id} de Stripe no tiene url`);
      throw this.errorDeStripe();
    }
    return sesion.url;
  }

  private async llamarStripe<T>(llamada: () => Promise<T>): Promise<T> {
    try {
      return await llamada();
    } catch (error) {
      // No se registra el mensaje original: puede incluir parte de la clave.
      const detalle =
        error instanceof Stripe.errors.StripeError
          ? `${error.type}, código ${error.code ?? 'sin código'}, petición ${error.requestId ?? 'sin id'}`
          : 'error inesperado';
      this.logger.error(`Falló la llamada a Stripe: ${detalle}`);
      throw this.errorDeStripe();
    }
  }

  private errorDeStripe(): BadGatewayException {
    return new BadGatewayException(
      'No se pudo procesar el pago con Stripe. Intenta de nuevo más tarde',
    );
  }
}
