import type { DefaultJobOptions } from 'bullmq';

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
