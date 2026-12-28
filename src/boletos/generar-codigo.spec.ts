import { generarCodigo } from './generar-codigo.js';

describe('generarCodigo', () => {
  const codigos = Array.from({ length: 2000 }, generarCodigo);

  it('usa el formato BOL-XXXX-XXXX-XXXX sin caracteres que se confundan', () => {
    for (const codigo of codigos) {
      expect(codigo).toMatch(/^BOL(-[A-HJKMNP-Z2-9]{4}){3}$/);
    }
  });

  it('no repite códigos', () => {
    expect(new Set(codigos).size).toBe(codigos.length);
  });
});
