import type { DefaultJobOptions, JobsOptions } from 'bullmq';

export const COLA_EXPIRACIONES = 'expiraciones';

export const TRABAJO_EXPIRAR = 'expirar-orden';
export const TRABAJO_REVISAR = 'revisar-vencidas';

export const INTERVALO_REVISION_MS = 5 * 60 * 1000;

/** Solo el id de la orden. La revisión periódica no lleva datos. */
export interface ExpiracionOrden {
  ordenId?: string;
}

export const OPCIONES_EXPIRACION: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: false,
};

// La siguiente revisión hace de reintento. No se conservan para que no
// desplacen a las expiraciones, que comparten el límite de 1000 completados.
export const OPCIONES_REVISION: JobsOptions = {
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
};
