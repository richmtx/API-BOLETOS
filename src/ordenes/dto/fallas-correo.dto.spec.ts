import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FallasCorreoDto } from './fallas-correo.dto.js';

const errores = (datos: object) =>
  validateSync(plainToInstance(FallasCorreoDto, datos));

describe('FallasCorreoDto', () => {
  it.each([0, 1, 3])('acepta %s', (cantidad) => {
    expect(errores({ cantidad })).toHaveLength(0);
  });

  it.each([-1, 4, 1.5, '2', null, undefined])('rechaza %s', (cantidad) => {
    expect(errores({ cantidad })).toHaveLength(1);
  });
});
