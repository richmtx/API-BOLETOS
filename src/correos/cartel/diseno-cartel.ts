// Copiado de boletera-web/src/app/cartel/diseno-cartel.ts. Si allá cambia el dibujo, hay que
// traer el cambio y actualizar valores-boletera-web.json.
import type { Evento } from '../../eventos/evento.entity.js';
import { type Azar, crearAzar } from './azar.js';
import { dibujarBoleros } from './familias/boleros.js';
import { dibujarComedia } from './familias/comedia.js';
import { dibujarConferencia } from './familias/conferencia.js';
import { dibujarFestival } from './familias/festival.js';
import { dibujarGeneral } from './familias/general.js';
import { dibujarRock } from './familias/rock.js';
import { dibujarTeatro } from './familias/teatro.js';
import { deducirTipo, type TipoEvento } from './tipo-evento.js';
import type { Punto } from './trazos.js';

export type Tinta =
  'negro' | 'papel' | 'bermellon' | 'amarillo' | 'azul' | 'rosa' | 'turquesa';

export interface Forma {
  d: string;
  tinta: Tinta;
  /** Si existe, la forma es una línea de este grosor en vez de una mancha */
  trazo?: number;
}

/** Una pasada de tinta. Se encima con multiply, salvo que sea opaca. */
export interface Capa {
  opaca: boolean;
  formas: Forma[];
}

/** Dibujo sobre un lienzo de 400 × 600; el motivo vive en el cuadro central. */
export interface Dibujo {
  fondo: Tinta;
  /** Color del bloque donde va el texto */
  panel: Tinta;
  capas: [Capa, Capa, Capa];
  /** Orilla recortada del bloque de texto: avance (0-1) y hondura (0-1) */
  corte: Punto[];
}

export interface DisenoCartel extends Dibujo {
  tipo: TipoEvento;
  /** Inclinación con la que quedó pegado, en grados */
  giro: number;
  fechaALaDerecha: boolean;
}

const FAMILIAS: Record<TipoEvento, (azar: Azar) => Dibujo> = {
  rock: dibujarRock,
  boleros: dibujarBoleros,
  teatro: dibujarTeatro,
  comedia: dibujarComedia,
  festival: dibujarFestival,
  conferencia: dibujarConferencia,
  general: dibujarGeneral,
};

export function disenarCartel(
  evento: Pick<Evento, 'id' | 'nombre' | 'descripcion'>,
): DisenoCartel {
  const tipo = deducirTipo(evento.nombre, evento.descripcion);
  const azar = crearAzar(evento.id);
  const giro = Math.round(azar.entre(-1.3, 1.3) * 100) / 100;
  const fechaALaDerecha = azar.elegir([true, false]);
  return { tipo, giro, fechaALaDerecha, ...FAMILIAS[tipo](azar) };
}
