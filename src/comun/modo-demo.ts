import { ConfigService } from '@nestjs/config';

/** Con el modo demo se pueden simular fallas del correo. */
export function leerModoDemo(config: ConfigService): boolean {
  const valor = config.get<string>('MODO_DEMO', 'true');
  if (valor !== 'true' && valor !== 'false') {
    throw new Error(
      'MODO_DEMO debe ser true o false. La API se detuvo porque no sabría si permitir fallas simuladas.',
    );
  }
  return valor === 'true';
}
