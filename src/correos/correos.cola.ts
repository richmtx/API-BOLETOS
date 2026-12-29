import { Backoffs } from 'bullmq';
import type { DefaultJobOptions, Job } from 'bullmq';

export const COLA_CORREOS = 'correos';

/** Solo el id: el nombre, el correo y los códigos se leen de la base de datos. */
export interface CorreoBoletos {
  ordenId: string;
}

export const OPCIONES_CORREO: DefaultJobOptions = {
  attempts: 8,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: false,
};

/**
 * Hora del siguiente intento de un trabajo que acaba de fallar. La espera sale
 * de las opciones que el trabajo heredó de la cola, con la función de BullMQ.
 */
export async function calcularProximoIntento(
  trabajo: Job<CorreoBoletos>,
  error: Error,
): Promise<Date | null> {
  const falloEn = Date.now();
  // BullMQ solo pone finishedOn cuando ya no va a reintentar.
  if (trabajo.finishedOn) return null;
  const configuracion = Backoffs.normalize(trabajo.opts.backoff ?? 0);
  const espera = configuracion
    ? await Backoffs.calculate(
        configuracion,
        trabajo.attemptsMade,
        error,
        trabajo,
      )
    : 0;
  return new Date(falloEn + (espera ?? 0));
}
