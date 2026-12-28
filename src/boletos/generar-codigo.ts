import { randomInt } from 'node:crypto';

// Sin 0, O, 1, I ni L, que se confunden al leer o dictar el código.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GRUPOS = 3;
const LARGO_GRUPO = 4;

/** Genera un código como BOL-7KQ2-M9XA-RT4C. */
export function generarCodigo(): string {
  const grupos = Array.from({ length: GRUPOS }, () =>
    Array.from(
      { length: LARGO_GRUPO },
      () => ALFABETO[randomInt(ALFABETO.length)],
    ).join(''),
  );
  return ['BOL', ...grupos].join('-');
}
