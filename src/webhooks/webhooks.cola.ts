import type { DefaultJobOptions } from 'bullmq';

export const COLA_WEBHOOKS = 'webhooks';

/** Lo mínimo para confirmar el pago: sin nombres, correos ni el aviso completo. */
export interface AvisoPago {
  id: string;
  tipo: string;
  sesionId: string;
  ordenId: string | null;
  montoTotal: number | null;
  moneda: string | null;
}

export const OPCIONES_TRABAJO: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: false,
};
