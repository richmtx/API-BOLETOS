import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CrearOrdenDto } from './crear-orden.dto.js';

const datosValidos = () => ({
  eventoId: 1,
  nombreComprador: 'Ana López',
  correoComprador: 'ana@ejemplo.com',
  cantidad: 2,
});

async function errores(datos: Record<string, unknown>) {
  const dto = plainToInstance(CrearOrdenDto, datos);
  const resultado = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(
    resultado.map((e) => [e.property, Object.values(e.constraints ?? {})]),
  );
}

describe('CrearOrdenDto', () => {
  it('acepta datos válidos y recorta los espacios del nombre', async () => {
    const dto = plainToInstance(CrearOrdenDto, {
      ...datosValidos(),
      nombreComprador: '  Ana López  ',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.nombreComprador).toBe('Ana López');
  });

  it('rechaza un eventoId que no sea entero mayor o igual a 1', async () => {
    expect(
      (await errores({ ...datosValidos(), eventoId: 0 })).eventoId,
    ).toEqual(['El id del evento debe ser mayor o igual a 1']);
    expect(
      (await errores({ ...datosValidos(), eventoId: '1' })).eventoId,
    ).toContain('El id del evento debe ser un número entero');
  });

  it('rechaza un nombre vacío, con solo espacios o demasiado largo', async () => {
    expect(
      (await errores({ ...datosValidos(), nombreComprador: '   ' }))
        .nombreComprador,
    ).toContain('El nombre del comprador es obligatorio');
    expect(
      (await errores({ ...datosValidos(), nombreComprador: 'a'.repeat(151) }))
        .nombreComprador,
    ).toBeDefined();
  });

  it('rechaza correos inválidos o demasiado largos', async () => {
    expect(
      (await errores({ ...datosValidos(), correoComprador: 'no-es-correo' }))
        .correoComprador,
    ).toEqual(['El correo del comprador debe ser un correo válido']);
    expect(
      (
        await errores({
          ...datosValidos(),
          correoComprador: `${'a'.repeat(250)}@x.com`,
        })
      ).correoComprador,
    ).toBeDefined();
  });

  it('limita la cantidad entre 1 y 10', async () => {
    expect(
      (await errores({ ...datosValidos(), cantidad: 0 })).cantidad,
    ).toEqual(['La cantidad mínima es 1 boleto']);
    expect(
      (await errores({ ...datosValidos(), cantidad: 11 })).cantidad,
    ).toEqual(['La cantidad máxima es 10 boletos por orden']);
    expect(
      (await errores({ ...datosValidos(), cantidad: 1.5 })).cantidad,
    ).toContain('La cantidad debe ser un número entero');
  });

  it('no permite mandar precio, total ni estado', async () => {
    const resultado = await errores({
      ...datosValidos(),
      precioUnitarioCentavos: 1,
      totalCentavos: 1,
      estado: 'pagada',
    });
    expect(Object.keys(resultado).sort()).toEqual([
      'estado',
      'precioUnitarioCentavos',
      'totalCentavos',
    ]);
  });
});
