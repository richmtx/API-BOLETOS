import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { disenarCartel } from './diseno-cartel.js';
import { elegirTintas } from './tintas.js';
import { componerTitular, separarNombre } from './titular.js';

/**
 * Salieron del código original de boletera-web ejecutado en Chrome (no en Node:
 * ver barajar en familias/conferencia.ts). La huella cubre todos los trazos.
 */
const valores = JSON.parse(
  readFileSync(join(import.meta.dirname, 'valores-boletera-web.json'), 'utf8'),
) as {
  id: number;
  nombre: string;
  descripcion: string;
  tipo: string;
  giro: number;
  fechaALaDerecha: boolean;
  fondo: string;
  panel: string;
  tintas: string[];
  titular: [string, number][];
  huella: string;
}[];

/** Los motores difieren en el último decimal de Math.sin, que no se ve. */
const sacarHuella = (diseno: unknown) =>
  createHash('sha256')
    .update(
      JSON.stringify(diseno, (_, valor: unknown) =>
        typeof valor === 'number' ? Math.round(valor * 1e6) / 1e6 : valor,
      ),
    )
    .digest('hex');

describe('el dibujo es el mismo que en boletera-web', () => {
  it('hay varios eventos de cada familia', () => {
    for (const tipo of [
      'rock',
      'boleros',
      'teatro',
      'comedia',
      'festival',
      'conferencia',
      'general',
    ]) {
      expect(
        valores.filter((valor) => valor.tipo === tipo).length,
      ).toBeGreaterThanOrEqual(4);
    }
  });

  it.each(valores)('$tipo $id: $nombre', (valor) => {
    const diseno = disenarCartel(valor);
    const { principal, secundario } = separarNombre(valor.nombre);
    expect({
      tipo: diseno.tipo,
      giro: diseno.giro,
      fechaALaDerecha: diseno.fechaALaDerecha,
      fondo: diseno.fondo,
      panel: diseno.panel,
      tintas: elegirTintas(diseno),
      titular: componerTitular(principal, {
        alto: secundario ? 54 : 66,
        maximo: 46,
        minimo: 9,
      }).map(({ texto, tamano }) => [texto, tamano]),
      huella: sacarHuella(diseno),
    }).toEqual({
      tipo: valor.tipo,
      giro: valor.giro,
      fechaALaDerecha: valor.fechaALaDerecha,
      fondo: valor.fondo,
      panel: valor.panel,
      tintas: valor.tintas,
      titular: valor.titular,
      huella: valor.huella,
    });
  });
});
