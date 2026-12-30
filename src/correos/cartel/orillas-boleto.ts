import { TINTAS } from './colores.js';
import type { Tinta } from './diseno-cartel.js';
import { dibujarPng } from './dibujar-png.js';
import { elegirLetra } from './tintas.js';

export const ANCHO_BOLETO = 360;
export const LINEA = 3;
/** Alto en px de cada orilla: las medidas salen de BOLETO_VERTICAL (contorno.ts del sitio). */
export const ALTO_ORILLA = 14;
export const ALTO_TROQUEL = 26;

const MORDIDA = 8.5;
const MORDIDAS = 11;
const MUESCA = 12;

export interface OrillasBoleto {
  arriba: Buffer;
  troquel: Buffer;
  abajo: Buffer;
}

const guardadas = new Map<Tinta, Promise<OrillasBoleto>>();

/** Las partes del boleto que el HTML de un correo no puede recortar. Hay a lo más una por tinta. */
export function obtenerOrillas(tinta: Tinta): Promise<OrillasBoleto> {
  let orillas = guardadas.get(tinta);
  if (!orillas) {
    orillas = dibujarOrillas(tinta);
    guardadas.set(tinta, orillas);
    // Un error no se guarda: el siguiente correo lo vuelve a intentar.
    orillas.catch(() => guardadas.delete(tinta));
  }
  return orillas;
}

async function dibujarOrillas(tinta: Tinta): Promise<OrillasBoleto> {
  const [arriba, troquel, abajo] = await Promise.all(
    [
      crearSvg(tinta, ALTO_ORILLA, trazarOrilla()),
      crearSvg(tinta, ALTO_TROQUEL, trazarTroquel(tinta)),
      crearSvg(
        tinta,
        ALTO_ORILLA,
        `<g transform="matrix(1 0 0 -1 0 ${ALTO_ORILLA})">${trazarOrilla()}</g>`,
      ),
    ].map((svg) => dibujarPng(svg, ANCHO_BOLETO * 2)),
  );
  return { arriba, troquel, abajo };
}

function crearSvg(tinta: Tinta, alto: number, contenido: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ANCHO_BOLETO} ${alto}" width="${ANCHO_BOLETO}" height="${alto}"><g fill="${TINTAS[tinta]}" stroke="${TINTAS.negro}" stroke-width="${LINEA}" stroke-linejoin="round">${contenido}</g></svg>`;
}

function trazarOrilla(): string {
  const medio = LINEA / 2;
  const recto = ((ANCHO_BOLETO - LINEA) / MORDIDAS - MORDIDA * 2) / 2;
  const mordidas =
    `h${recto}a${MORDIDA} ${MORDIDA} 0 0 0 ${MORDIDA * 2} 0h${recto}`.repeat(
      MORDIDAS,
    );
  // Se sale por abajo para que ahí no quede línea: sigue el cuerpo del boleto.
  const fuera = ALTO_ORILLA + LINEA;
  return `<path d="M${medio} ${fuera}V${medio}${mordidas}V${fuera}Z"/>`;
}

function trazarTroquel(tinta: Tinta): string {
  const medio = LINEA / 2;
  const derecha = ANCHO_BOLETO - medio;
  const centro = ALTO_TROQUEL / 2;
  const [arriba, abajo] = [centro - MUESCA + medio, centro + MUESCA - medio];
  const radio = MUESCA - medio;
  const fuera = ALTO_TROQUEL + LINEA;
  return `<path d="M${medio} ${-LINEA}V${arriba}a${radio} ${radio} 0 0 1 0 ${abajo - arriba}V${fuera}H${derecha}V${abajo}a${radio} ${radio} 0 0 1 0 ${arriba - abajo}V${-LINEA}Z"/>
<path d="M${MUESCA + 10} ${centro}H${ANCHO_BOLETO - MUESCA - 8}" fill="none" stroke="${TINTAS[elegirLetra(tinta)]}" stroke-dasharray="7 8" stroke-linejoin="miter"/>`;
}
