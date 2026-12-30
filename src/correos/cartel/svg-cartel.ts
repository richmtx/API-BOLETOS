import type { Evento } from '../../eventos/evento.entity.js';
import { escaparHtml } from '../escapar-html.js';
import { TINTAS } from './colores.js';
import {
  type Capa,
  disenarCartel,
  type DisenoCartel,
} from './diseno-cartel.js';
import { type FechaCartel, formatearFecha } from './fecha-cartel.js';
import { obtenerCiudad, obtenerRecinto } from './lugar.js';
import { elegirLetra } from './tintas.js';
import {
  componerTitular,
  type LineaTitular,
  medirTexto,
  separarNombre,
} from './titular.js';

export type EventoCartel = Pick<
  Evento,
  'id' | 'nombre' | 'descripcion' | 'lugar' | 'fecha'
>;

export interface SvgCartel {
  svg: string;
  ancho: number;
  alto: number;
}

interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export const ANCHO_CARTEL = 600;

// Medidas del cartel ancho del sitio (cartel.scss, de 35rem en adelante), que es
// el que usa a 600 px: el arte a un lado y el texto al otro.
/** Espacio transparente para que las esquinas no se corten al inclinarlo */
const HOLGURA = { x: 6, y: 8 };
const MARGEN = 13;
const HONDO = 32;
const AIRE = 16;
const PARTE_ARTE = 0.41;
const ALTO_MINIMO = 440;
/** El nombre más alto que se admite, como porcentaje del ancho del texto */
const ALTO_NOMBRE = 180;
const SEPARACION = 7;

const HOJA = ANCHO_CARTEL - HOLGURA.x * 2;
const IMPRESO = HOJA - MARGEN * 2;
const ANCHO_ARTE = Math.round(IMPRESO * PARTE_ARTE);
const TEXTO_X = MARGEN + ANCHO_ARTE + HONDO + AIRE;
const TEXTO_ANCHO = MARGEN + IMPRESO - AIRE - TEXTO_X;

const RECINTO = { letra: 17, renglon: 21, maximo: 3 };
const LETRA_HORA = 46;

/** Lo que tienen las dos tipografías incluidas; lo demás saldría como cuadros vacíos. */
const DIBUJABLE = /^[\x20-\x7E\u00A0-\u00FF–—‘’“”…]*$/;

/**
 * Compone el cartel del evento. Lanza un error si el texto tiene letras que las
 * tipografías no incluyen (otros alfabetos, emojis).
 */
export function crearSvgCartel(evento: EventoCartel): SvgCartel {
  const nombre = limpiar(evento.nombre);
  const recinto = partirRecinto(limpiar(obtenerRecinto(evento.lugar)));
  const ciudad = limpiar(obtenerCiudad(evento.lugar));
  if (![nombre, ciudad, ...recinto].every((texto) => DIBUJABLE.test(texto))) {
    throw new Error('El cartel tiene letras que sus tipografías no incluyen');
  }
  const diseno = disenarCartel(evento);
  const fecha = formatearFecha(evento.fecha);

  const titular = componerNombre(nombre);
  const altoNombre = (medirNombre(titular) * TEXTO_ANCHO) / 100;
  const altoPie = Math.max(recinto.length * RECINTO.renglon, LETRA_HORA * 0.82);
  const alto = Math.ceil(
    Math.max(
      ALTO_MINIMO,
      MARGEN * 2 + AIRE * 2 + altoNombre + 28 + altoPie + 12,
    ),
  );
  const impreso = {
    x: MARGEN,
    y: MARGEN,
    ancho: IMPRESO,
    alto: alto - MARGEN * 2,
  };
  const abajo = impreso.y + impreso.alto - AIRE;
  const letra = TINTAS[elegirLetra(diseno.panel)];

  const altoTotal = alto + HOLGURA.y * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO_CARTEL}" height="${altoTotal}" viewBox="0 0 ${ANCHO_CARTEL} ${altoTotal}">
<g transform="rotate(${diseno.giro} ${ANCHO_CARTEL / 2} ${altoTotal / 2}) translate(${HOLGURA.x} ${HOLGURA.y})">
<rect width="${HOJA}" height="${alto}" fill="${TINTAS.papel}"/>
${dibujarArte(diseno, { ...impreso, ancho: ANCHO_ARTE + HONDO })}
${dibujarPanel(diseno, impreso)}
${dibujarFecha(diseno, fecha)}
${dibujarCiudad(diseno, ciudad, impreso.alto)}
<g fill="${letra}">
${dibujarNombre(titular, abajo - altoPie - 28 - altoNombre)}
${recinto.map((renglon, i) => escribirDatos(renglon, TEXTO_X, abajo - 4 - (recinto.length - 1 - i) * RECINTO.renglon, RECINTO.letra)).join('')}
${escribir(fecha.hora, TEXTO_X + TEXTO_ANCHO, abajo - 4, LETRA_HORA, 'end')}
</g>
</g>
</svg>`;
  return { svg, ancho: ANCHO_CARTEL, alto: altoTotal };
}

/** Cada pasada se encima con multiply, como en la ilustración del sitio. */
function dibujarArte(diseno: DisenoCartel, caja: Caja): string {
  const { x, y, ancho, alto } = caja;
  // El sitio dibuja 14 px más allá de cada orilla y rellena la caja ("slice").
  const escala = Math.max((ancho + 28) / 400, (alto + 28) / 600);
  const desgaste = Array.from(
    { length: Math.ceil(alto / 420) },
    (_, i) =>
      `<rect x="${x}" y="${y + i * 420}" width="420" height="420" filter="url(#desgaste)"/>`,
  );
  // El filtro es boletera-web/public/texturas/desgaste.svg.
  return `<defs>
<clipPath id="arte"><rect x="${x}" y="${y}" width="${ancho}" height="${alto}"/></clipPath>
<filter id="desgaste" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".16 .2" numOctaves="5" seed="21" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .965  0 0 0 0 .941  0 0 0 0 .886  0 0 0 -15 4.45"/></filter>
</defs>
<g clip-path="url(#arte)" style="isolation:isolate">
<rect x="${x}" y="${y}" width="${ancho}" height="${alto}" fill="${TINTAS[diseno.fondo]}"/>
${diseno.capas.map((capa) => dibujarCapa(capa, `translate(${x + ancho / 2} ${y + alto / 2}) scale(${escala}) translate(-200 -300)`)).join('\n')}
${desgaste.join('')}
</g>`;
}

function dibujarCapa({ opaca, formas }: Capa, lugar: string): string {
  const trazos = formas.map(({ d, tinta, trazo }) =>
    trazo
      ? `<path d="${d}" fill="none" stroke="${TINTAS[tinta]}" stroke-width="${trazo}"/>`
      : `<path d="${d}" fill="${TINTAS[tinta]}"/>`,
  );
  const mezcla = opaca ? '' : ' style="mix-blend-mode:multiply"';
  return `<g fill-rule="evenodd" transform="${lugar}"${mezcla}>${trazos.join('')}</g>`;
}

function dibujarPanel(diseno: DisenoCartel, impreso: Caja): string {
  const { y, alto } = impreso;
  const x = MARGEN + ANCHO_ARTE;
  const derecha = MARGEN + IMPRESO;
  const orilla = diseno.corte.map(
    ([avance, hondura]) =>
      `${redondear(x + hondura * HONDO)} ${redondear(y + avance * alto)}`,
  );
  return `<path d="M${orilla.join('L')}L${derecha} ${y + alto}L${derecha} ${y}Z" fill="${TINTAS[diseno.panel]}"/>`;
}

function dibujarFecha(diseno: DisenoCartel, fecha: FechaCartel): string {
  const ancho = 100;
  const x = MARGEN + (diseno.fechaALaDerecha ? ANCHO_ARTE - ancho : 0);
  const centro = x + ancho / 2;
  return `<rect x="${x}" y="${MARGEN}" width="${ancho}" height="120" fill="${TINTAS.negro}"/>
<g fill="${TINTAS.papel}">${escribirDatos(fecha.diaSemana.toUpperCase(), centro, MARGEN + 23, 16, 'middle')}${escribir(fecha.dia, centro, MARGEN + 87, 82, 'middle')}${escribirDatos(`${fecha.mes} ${fecha.anio}`.toUpperCase(), centro, MARGEN + 109, 16, 'middle')}</g>`;
}

/** Va en vertical, en la esquina contraria a la fecha. */
function dibujarCiudad(
  diseno: DisenoCartel,
  ciudad: string,
  altoArte: number,
): string {
  if (!ciudad) return '';
  const minima = 15;
  const texto = recortar(ciudad, (altoArte - 48) / minima, medirTexto);
  const largo = medirTexto(texto);
  const letra = Math.max(minima, Math.min(30, 324 / largo));
  const ancho = letra + 8;
  const x = diseno.fechaALaDerecha ? MARGEN : MARGEN + ANCHO_ARTE - 12 - ancho;
  const alto = largo * letra + 24;
  const linea = letra * 0.37;
  const lugar = diseno.fechaALaDerecha
    ? `translate(${x + ancho / 2 + linea} ${MARGEN + alto - 12}) rotate(-90)`
    : `translate(${x + ancho / 2 - linea} ${MARGEN + 12}) rotate(90)`;
  return `<rect x="${x}" y="${MARGEN}" width="${ancho}" height="${alto}" fill="${TINTAS.papel}"/>
<g fill="${TINTAS.negro}" transform="${lugar}">${escribir(texto, 0, 0, letra)}</g>`;
}

interface NombreCompuesto {
  principal: LineaTitular[];
  secundario: LineaTitular[];
}

/** Igual que titular-cartel.ts, y si aun así no cabe baja el tamaño de todo. */
function componerNombre(nombre: string): NombreCompuesto {
  const partes = separarNombre(nombre);
  const compuesto = {
    principal: componerTitular(partes.principal, {
      alto: partes.secundario ? 54 : 66,
      maximo: 46,
      minimo: 9,
    }),
    secundario: componerTitular(partes.secundario, {
      alto: 13,
      maximo: 17,
      minimo: 9,
    }),
  };
  const escala = Math.min(1, ALTO_NOMBRE / medirNombre(compuesto));
  const reducir = (linea: LineaTitular) => ({
    ...linea,
    tamano: linea.tamano * escala,
  });
  return {
    principal: compuesto.principal.map(reducir),
    secundario: compuesto.secundario.map(reducir),
  };
}

const altoDeLinea = (linea: LineaTitular) => (linea.acento ? 1 : 0.85);

function medirNombre({ principal, secundario }: NombreCompuesto): number {
  return [...principal, ...secundario].reduce(
    (alto, linea) => alto + linea.tamano * altoDeLinea(linea),
    secundario.length ? SEPARACION : 0,
  );
}

function dibujarNombre(
  { principal, secundario }: NombreCompuesto,
  arriba: number,
): string {
  let cursor = arriba;
  const escribirLineas = (lineas: LineaTitular[]) =>
    lineas
      .map((linea) => {
        const letra = (linea.tamano * TEXTO_ANCHO) / 100;
        cursor += altoDeLinea(linea) * letra;
        return escribir(linea.texto, TEXTO_X, cursor - letra * 0.06, letra);
      })
      .join('');
  let svg = escribirLineas(principal);
  if (secundario.length) {
    const hueco = (SEPARACION * TEXTO_ANCHO) / 100;
    svg += `<rect x="${TEXTO_X}" y="${redondear(cursor + hueco * 0.4)}" width="${TEXTO_ANCHO}" height="3"/>`;
    cursor += hueco;
    svg += escribirLineas(secundario);
  }
  return svg;
}

type Ancla = 'start' | 'middle' | 'end';

/** Texto en League Gothic, siempre en mayúsculas salvo la "h" de la hora. */
function escribir(
  texto: string,
  x: number,
  y: number,
  letra: number,
  ancla: Ancla = 'start',
): string {
  const impreso = /^\d+:\d+\sh$/.test(texto) ? texto : texto.toUpperCase();
  return `<text x="${redondear(x)}" y="${redondear(y)}" font-family="League Gothic" font-size="${redondear(letra)}" text-anchor="${ancla}">${escaparHtml(impreso)}</text>`;
}

function escribirDatos(
  texto: string,
  x: number,
  y: number,
  letra: number,
  ancla: Ancla = 'start',
): string {
  return `<text x="${redondear(x)}" y="${redondear(y)}" font-family="Archivo" font-weight="700" font-size="${letra}" text-anchor="${ancla}">${escaparHtml(texto)}</text>`;
}

/** Parte el recinto en pocos renglones; el nombre completo va en el texto del correo. */
function partirRecinto(recinto: string): string[] {
  const ancho = (TEXTO_ANCHO - LETRA_HORA * 2.3 - 8) / RECINTO.letra;
  const renglones: string[] = [];
  for (const palabra of recinto.split(' ').filter(Boolean)) {
    const ultimo = renglones.at(-1);
    if (ultimo && medirArchivo(`${ultimo} ${palabra}`) <= ancho) {
      renglones[renglones.length - 1] = `${ultimo} ${palabra}`;
    } else {
      renglones.push(palabra);
    }
  }
  const visibles = renglones.slice(0, RECINTO.maximo);
  if (renglones.length > RECINTO.maximo) {
    visibles[RECINTO.maximo - 1] += '…';
  }
  return visibles.map((renglon) => recortar(renglon, ancho, medirArchivo));
}

/** Ancho aproximado en em de un texto en Archivo Bold. */
function medirArchivo(texto: string): number {
  let ancho = 0;
  for (const letra of texto.normalize('NFD').replace(/\p{Diacritic}/gu, '')) {
    if (/[ijlI.,:;'!| ]/.test(letra)) ancho += 0.29;
    else if (/[frt()-]/.test(letra)) ancho += 0.38;
    else if (/[mwMW…@%]/.test(letra)) ancho += 0.95;
    else if (/[A-Z&]/.test(letra)) ancho += 0.75;
    else ancho += 0.61;
  }
  return ancho;
}

function recortar(
  texto: string,
  ancho: number,
  medir: (texto: string) => number,
): string {
  if (medir(texto) <= ancho) return texto;
  const letras = Array.from(texto.replace(/…$/, ''));
  while (letras.length && medir(`${letras.join('')}...`) > ancho) letras.pop();
  return `${letras.join('').trimEnd()}…`;
}

function limpiar(texto: string): string {
  return texto.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function redondear(valor: number): number {
  return Math.round(valor * 100) / 100;
}
