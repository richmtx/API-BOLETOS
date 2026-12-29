import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModoDemoGuard } from './modo-demo.guard.js';
import { leerModoDemo } from './modo-demo.js';

const configCon = (valor?: string) =>
  ({
    get: (_llave: string, defecto: string) => valor ?? defecto,
  }) as unknown as ConfigService;

describe('modo demo', () => {
  it('está activo por defecto y se puede apagar', () => {
    expect(leerModoDemo(configCon())).toBe(true);
    expect(leerModoDemo(configCon('true'))).toBe(true);
    expect(leerModoDemo(configCon('false'))).toBe(false);
  });

  it.each(['', 'no', 'FALSE'])('no arranca con el valor "%s"', (valor) => {
    expect(() => leerModoDemo(configCon(valor))).toThrow(
      'MODO_DEMO debe ser true o false',
    );
  });

  it('la ruta responde 404 cuando está apagado', () => {
    expect(new ModoDemoGuard(configCon()).canActivate()).toBe(true);
    expect(() => new ModoDemoGuard(configCon('false')).canActivate()).toThrow(
      NotFoundException,
    );
  });
});
