import { ConfigService } from '@nestjs/config';

/** Devuelve la dirección del front sin diagonal al final. */
export function leerUrlFrontend(config: ConfigService): string {
  const valor = config.get<string>('FRONTEND_URL', 'http://localhost:4200');
  const url = URL.canParse(valor) ? new URL(valor) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error(
      'FRONTEND_URL debe ser una URL http o https válida, como http://localhost:4200. La API se detuvo porque no sabría a qué front dar permiso ni a dónde regresar después del pago.',
    );
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}
