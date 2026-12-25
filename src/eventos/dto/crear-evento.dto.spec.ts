import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CrearEventoDto } from './crear-evento.dto.js';

const datosValidos = () => ({
  nombre: 'Concierto de prueba',
  descripcion: 'Una noche de música en vivo',
  lugar: 'Auditorio Nacional, CDMX',
  fecha: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  precioCentavos: 45000,
  boletosDisponibles: 500,
});

async function errores(datos: Record<string, unknown>) {
  const dto = plainToInstance(CrearEventoDto, datos);
  const resultado = await validate(dto);
  return Object.fromEntries(
    resultado.map((e) => [e.property, Object.values(e.constraints ?? {})]),
  );
}

describe('CrearEventoDto', () => {
  it('acepta datos válidos', async () => {
    expect(await errores(datosValidos())).toEqual({});
  });

  it('rechaza textos vacíos o con solo espacios', async () => {
    const resultado = await errores({
      ...datosValidos(),
      nombre: '   ',
      descripcion: '',
      lugar: ' ',
    });
    expect(resultado.nombre).toContain('El nombre es obligatorio');
    expect(resultado.descripcion).toContain('La descripción es obligatoria');
    expect(resultado.lugar).toContain('El lugar es obligatorio');
  });

  it('rechaza textos demasiado largos', async () => {
    const resultado = await errores({
      ...datosValidos(),
      nombre: 'a'.repeat(151),
      lugar: 'a'.repeat(201),
    });
    expect(resultado.nombre).toBeDefined();
    expect(resultado.lugar).toBeDefined();
  });

  it('rechaza fechas inválidas o pasadas', async () => {
    expect(
      (await errores({ ...datosValidos(), fecha: 'mañana' })).fecha,
    ).toContain('La fecha debe ser válida y estar en formato ISO 8601');
    expect(
      (await errores({ ...datosValidos(), fecha: '2020-01-01T20:00:00Z' }))
        .fecha,
    ).toEqual(['La fecha debe ser posterior al momento actual']);
  });

  it('valida los límites de precio y boletos', async () => {
    const resultado = await errores({
      ...datosValidos(),
      precioCentavos: 999,
      boletosDisponibles: 1.5,
    });
    expect(resultado.precioCentavos).toEqual([
      'El precio mínimo es de 1000 centavos ($10.00 MXN)',
    ]);
    expect(resultado.boletosDisponibles).toContain(
      'Los boletos disponibles deben ser un número entero',
    );
    expect(
      (await errores({ ...datosValidos(), precioCentavos: 100000000 }))
        .precioCentavos,
    ).toBeDefined();
    expect(
      (await errores({ ...datosValidos(), boletosDisponibles: 100001 }))
        .boletosDisponibles,
    ).toBeDefined();
  });
});
