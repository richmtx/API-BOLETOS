import { ConfigService } from '@nestjs/config';
import { leerUrlFrontend } from './url-frontend.js';

/** Solo el front puede llamar a la API desde un navegador. */
export function crearOpcionesCors(config: ConfigService) {
  return {
    // Como lista, los demás orígenes no reciben el header de permiso. Se usa el
    // origen porque el navegador nunca manda la ruta.
    origin: [new URL(leerUrlFrontend(config)).origin],
    methods: ['GET', 'POST'],
  };
}
