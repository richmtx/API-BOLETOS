import { dibujarPng } from './dibujar-png.js';
import {
  ANCHO_CARTEL,
  crearSvgCartel,
  type EventoCartel,
} from './svg-cartel.js';

export interface ImagenCartel {
  png: Buffer;
  /** Medidas para mostrarla; el PNG tiene el doble de pixeles */
  ancho: number;
  alto: number;
}

/** Cada cartel pesa unos 200 KB. */
export const LIMITE_CARTELES = 20;

const guardados = new Map<string, Promise<ImagenCartel>>();

/**
 * El cartel del evento, dibujado una sola vez mientras no cambie su contenido.
 * Dos correos simultáneos del mismo evento comparten el mismo dibujo.
 */
export function obtenerCartel(evento: EventoCartel): Promise<ImagenCartel> {
  const { id, nombre, descripcion, lugar, fecha } = evento;
  const llave = JSON.stringify([id, nombre, descripcion, lugar, fecha]);
  const cartel = guardados.get(llave) ?? dibujarCartel(evento);
  // Se vuelve a poner al final: el primero siempre es el menos usado.
  guardados.delete(llave);
  guardados.set(llave, cartel);
  if (guardados.size > LIMITE_CARTELES) {
    guardados.delete(guardados.keys().next().value!);
  }
  cartel.catch(() => {
    if (guardados.get(llave) === cartel) guardados.delete(llave);
  });
  return cartel;
}

async function dibujarCartel(evento: EventoCartel): Promise<ImagenCartel> {
  const { svg, ancho, alto } = crearSvgCartel(evento);
  return { png: await dibujarPng(svg, ANCHO_CARTEL * 2), ancho, alto };
}
