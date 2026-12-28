import { ConfigService } from '@nestjs/config';
import { leerMinutosExpiracion } from './minutos-expiracion.js';

const config = (valor?: string) =>
  ({
    get: (_clave: string, porDefecto: string) => valor ?? porDefecto,
  }) as unknown as ConfigService;

describe('leerMinutosExpiracion', () => {
  it.each([
    [undefined, 15],
    ['1', 1],
    ['1440', 1440],
  ])('con %s usa %i minutos', (valor, minutos) => {
    expect(leerMinutosExpiracion(config(valor))).toBe(minutos);
  });

  it.each(['0', '1441', '-5', '1.5', '1e2', 'quince', ''])(
    'detiene la API si el valor es "%s"',
    (valor) => {
      expect(() => leerMinutosExpiracion(config(valor))).toThrow(
        'ORDEN_EXPIRA_MINUTOS debe ser un número entero de 1 a 1440',
      );
    },
  );
});
