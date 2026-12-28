import Stripe from 'stripe';
import { QueryFailedError } from 'typeorm';

/** Solo el código: el mensaje original puede traer datos personales. */
export function codigoDeError(error: unknown): string {
  // Sin conexión con MySQL, el código viene en el error y no en driverError.
  const origen = error instanceof QueryFailedError ? error.driverError : error;
  const codigo = (origen as { code?: unknown } | null)?.code;
  if (typeof codigo === 'string') return codigo;
  // Stripe no siempre pone código, por ejemplo cuando no se pudo conectar.
  if (error instanceof Stripe.errors.StripeError) return error.type;
  return 'error inesperado';
}
