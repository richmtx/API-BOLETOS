import { ConfigService } from '@nestjs/config';
import { leerUrlFrontend } from './url-frontend.js';

const config = (valor?: string) =>
  ({
    get: (_clave: string, porDefecto: string) => valor ?? porDefecto,
  }) as unknown as ConfigService;

describe('leerUrlFrontend', () => {
  it.each([
    [undefined, 'http://localhost:4200'],
    ['http://localhost:4200/', 'http://localhost:4200'],
    ['https://boletera.test', 'https://boletera.test'],
    ['https://ejemplo.test/boletera/', 'https://ejemplo.test/boletera'],
  ])('con %s usa %s', (valor, url) => {
    expect(leerUrlFrontend(config(valor))).toBe(url);
  });

  it.each(['', '*', 'localhost:4200', 'ftp://localhost', 'http://', 'hola'])(
    'detiene la API si el valor es "%s"',
    (valor) => {
      expect(() => leerUrlFrontend(config(valor))).toThrow(
        'FRONTEND_URL debe ser una URL http o https válida',
      );
    },
  );
});
