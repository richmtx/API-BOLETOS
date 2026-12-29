import type { PasoOrden } from './paso-orden.entity.js';

export type PasoPublico = Pick<
  PasoOrden,
  | 'id'
  | 'tipo'
  | 'intento'
  | 'intentosTotales'
  | 'proximoIntentoEn'
  | 'codigoError'
  | 'simulado'
  | 'creadoEn'
>;

/** Lo que se muestra de un paso, igual en la lista y en el canal en vivo. */
export function aPasoPublico(paso: PasoPublico): PasoPublico {
  return {
    id: paso.id,
    tipo: paso.tipo,
    intento: paso.intento,
    intentosTotales: paso.intentosTotales,
    proximoIntentoEn: paso.proximoIntentoEn,
    codigoError: paso.codigoError,
    simulado: paso.simulado,
    creadoEn: paso.creadoEn,
  };
}
