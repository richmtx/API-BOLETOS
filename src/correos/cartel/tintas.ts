// Copiado de boletera-web/src/app/cartel/boleto.ts. Si allá cambia el dibujo, hay que
// traer el cambio y actualizar valores-boletera-web.json.
import type { DisenoCartel, Tinta } from './diseno-cartel.js';

/** Tinta de letra con contraste AA sobre cada color. */
export function elegirLetra(fondo: Tinta): Tinta {
  return fondo === 'negro' || fondo === 'azul' ? 'papel' : 'negro';
}

/** Tintas del cartel, sin la del bloque donde se apoya la pila, para que los boletos resalten. */
export function elegirTintas(diseno: DisenoCartel): Tinta[] {
  const formas = diseno.capas.flatMap((capa) =>
    capa.formas.map((forma) => forma.tinta),
  );
  const tintas = new Set<Tinta>([diseno.fondo, ...formas, 'papel']);
  tintas.delete(diseno.panel);
  tintas.delete('negro');
  return [...tintas];
}
