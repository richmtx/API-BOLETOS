// Copiado de boletera-web/src/app/cartel/tipo-evento.ts. Si allá cambia el dibujo, hay que
// traer el cambio y actualizar valores-boletera-web.json.
export type TipoEvento =
  | 'rock'
  | 'boleros'
  | 'teatro'
  | 'comedia'
  | 'festival'
  | 'conferencia'
  | 'general';

/** Sin acentos. El orden resuelve los empates: gana el primero. */
const PALABRAS: readonly [TipoEvento, readonly string[]][] = [
  ['festival', ['festival', 'feria', 'aire libre']],
  [
    'conferencia',
    [
      'conferencia',
      'conferencias',
      'congreso',
      'seminario',
      'simposio',
      'charla',
      'charlas',
      'taller',
      'talleres',
      'codigo',
      'programacion',
      'desarrollo web',
      'tecnologia',
    ],
  ],
  [
    'teatro',
    ['teatro', 'teatral', 'obra', 'dramaturgia', 'telon', 'puesta en escena'],
  ],
  [
    'comedia',
    [
      'comedia',
      'comediante',
      'stand up',
      'standup',
      'humor',
      'chistes',
      'monologos',
    ],
  ],
  [
    'boleros',
    [
      'bolero',
      'boleros',
      'balada',
      'baladas',
      'trova',
      'serenata',
      'romantica',
      'romanticas',
    ],
  ],
  ['rock', ['rock', 'punk', 'metal', 'grunge', 'rockero', 'rockera']],
];

const PESO_NOMBRE = 3;
const PESO_DESCRIPCION = 1;

/** La API no manda el tipo: se deduce por palabras clave; el nombre pesa más. */
export function deducirTipo(nombre: string, descripcion = ''): TipoEvento {
  const enNombre = comoFrase(nombre);
  const enDescripcion = comoFrase(descripcion);
  let mejor: TipoEvento = 'general';
  let mejorPuntaje = 0;
  for (const [tipo, palabras] of PALABRAS) {
    let puntaje = 0;
    for (const palabra of palabras) {
      if (enNombre.includes(` ${palabra} `)) puntaje += PESO_NOMBRE;
      if (enDescripcion.includes(` ${palabra} `)) puntaje += PESO_DESCRIPCION;
    }
    if (puntaje > mejorPuntaje) {
      mejor = tipo;
      mejorPuntaje = puntaje;
    }
  }
  return mejor;
}

/** Deja solo palabras separadas por un espacio, para no confundir "rock" con "rocky". */
function comoFrase(texto: string): string {
  return ` ${normalizar(texto)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Minúsculas, sin acentos y sin espacios sobrantes: sirve para comparar textos. */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
