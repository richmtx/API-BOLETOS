import { join } from 'node:path';

const TIPOGRAFIAS = join(import.meta.dirname, 'tipografias');

/** resvg solo lee TTF: con WOFF2 el texto desaparece sin marcar error. */
const ARCHIVOS = ['LeagueGothic.ttf', 'Archivo-Bold.ttf'].map((archivo) =>
  join(TIPOGRAFIAS, archivo),
);

const LIMITE_MS = 10_000;

/** Convierte un SVG a PNG del ancho pedido, sin ocupar el hilo principal. */
export async function dibujarPng(svg: string, ancho: number): Promise<Buffer> {
  // Se carga aquí para que, si falta el binario de esta plataforma, falle solo
  // el dibujo y no el arranque de la API.
  const { renderAsync } = await import('@resvg/resvg-js');
  const dibujo = await conLimite(
    renderAsync(svg, {
      fitTo: { mode: 'width', value: ancho },
      font: { loadSystemFonts: false, fontFiles: ARCHIVOS },
    }),
  );
  return dibujo.asPng();
}

/** Un dibujo atorado no debe detener el correo. */
async function conLimite<T>(promesa: Promise<T>): Promise<T> {
  let reloj: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(
      () => rechazar(new Error('El dibujo tardó demasiado')),
      LIMITE_MS,
    );
  });
  try {
    return await Promise.race([promesa, limite]);
  } finally {
    clearTimeout(reloj);
  }
}
