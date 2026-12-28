import { ConfigService } from '@nestjs/config';

const MINIMO = 1;
const MAXIMO = 1440;

export function leerMinutosExpiracion(config: ConfigService): number {
  const valor = config.get<string>('ORDEN_EXPIRA_MINUTOS', '15');
  const minutos = /^\d+$/.test(valor) ? Number(valor) : NaN;
  if (!(minutos >= MINIMO && minutos <= MAXIMO)) {
    throw new Error(
      `ORDEN_EXPIRA_MINUTOS debe ser un número entero de ${MINIMO} a ${MAXIMO}. La API se detuvo porque no sabría cuándo expirar las órdenes.`,
    );
  }
  return minutos;
}
