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
import { IsNull, MoreThan, Repository } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { leerUrlFrontend } from '../comun/url-frontend.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';

@Injectable()
export class PagosService {
  private readonly logger = new Logger(PagosService.name);
  private readonly urlFrontend: string;

  constructor(
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    private readonly stripe: Stripe,
    private readonly bitacora: BitacoraService,
    config: ConfigService,
  ) {
    this.urlFrontend = leerUrlFrontend(config);
  }

  async crear(ordenId: string): Promise<{ url: string }> {
    const orden = await this.buscarOrden(ordenId);

    if (orden.estado !== EstadoOrden.Pendiente) {
      throw new ConflictException(
        `La orden no está pendiente de pago: está ${orden.estado}`,
      );
    }

    if (orden.expiraEn && orden.expiraEn.getTime() <= Date.now()) {
      throw new ConflictException(
        'La orden ya venció. Crea una nueva para comprar tus boletos',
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
    if (!(await this.guardarSesion(orden.id, sesion.id))) {
      await this.cerrarSesion(sesion.id);
      throw new ConflictException(
        'La orden venció o dejó de estar pendiente mientras se preparaba el pago',
      );
    }
    return { url };
  }

  /** Devuelve false si la orden ya no está pendiente o ya venció. */
  private async guardarSesion(id: string, sesionId: string): Promise<boolean> {
    const vigente = { id, estado: EstadoOrden.Pendiente };
    const pasos = await this.ordenesRepositorio.manager.transaction(
      async (manager) => {
        const { affected } = await manager.update(
          Orden,
          [
            { ...vigente, expiraEn: MoreThan(new Date()) },
            // Las órdenes anteriores a la expiración nunca vencen.
            { ...vigente, expiraEn: IsNull() },
          ],
          { stripeSessionId: sesionId },
        );
        if (affected !== 1) return null;
        return this.bitacora.anotar(manager, id, [
          { tipo: TipoPaso.SesionPagoCreada },
        ]);
      },
    );
    if (!pasos) return false;
    this.bitacora.publicar(pasos);
    return true;
  }

  private async cerrarSesion(sesionId: string): Promise<void> {
    try {
      await this.llamarStripe(() =>
        this.stripe.checkout.sessions.expire(sesionId),
      );
    } catch {
      // La falla ya quedó registrada. El comprador nunca recibió esta url, así
      // que se le responde lo importante: la orden ya no se puede pagar.
    }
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
    const urlOrden = `${this.urlFrontend}/ordenes/${orden.id}`;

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
          success_url: `${urlOrden}?pago=exitoso`,
          cancel_url: `${urlOrden}?pago=cancelado`,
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
