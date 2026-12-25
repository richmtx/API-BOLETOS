import { Transform } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';

const recortarEspacios = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

function EsFechaFutura(opciones?: ValidationOptions) {
  return (objeto: object, propiedad: string) => {
    registerDecorator({
      name: 'esFechaFutura',
      target: objeto.constructor,
      propertyName: propiedad,
      options: opciones,
      validator: {
        validate(valor: unknown) {
          if (typeof valor !== 'string') return false;
          const fecha = new Date(valor);
          return !Number.isNaN(fecha.getTime()) && fecha.getTime() > Date.now();
        },
      },
    });
  };
}

export class CrearEventoDto {
  @Transform(recortarEspacios)
  @IsString({ message: 'El nombre debe ser un texto' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(150, { message: 'El nombre no puede tener más de 150 caracteres' })
  nombre: string;

  @Transform(recortarEspacios)
  @IsString({ message: 'La descripción debe ser un texto' })
  @IsNotEmpty({ message: 'La descripción es obligatoria' })
  descripcion: string;

  @Transform(recortarEspacios)
  @IsString({ message: 'El lugar debe ser un texto' })
  @IsNotEmpty({ message: 'El lugar es obligatorio' })
  @MaxLength(200, { message: 'El lugar no puede tener más de 200 caracteres' })
  lugar: string;

  @IsISO8601(
    { strict: true },
    { message: 'La fecha debe ser válida y estar en formato ISO 8601' },
  )
  @EsFechaFutura({ message: 'La fecha debe ser posterior al momento actual' })
  fecha: string;

  @IsInt({ message: 'El precio en centavos debe ser un número entero' })
  @Min(1000, {
    message: 'El precio mínimo es de 1000 centavos ($10.00 MXN)',
  })
  @Max(99999999, {
    message: 'El precio máximo es de 99999999 centavos',
  })
  precioCentavos: number;

  @IsInt({ message: 'Los boletos disponibles deben ser un número entero' })
  @Min(1, { message: 'Debe haber al menos 1 boleto disponible' })
  @Max(100000, {
    message: 'No puede haber más de 100000 boletos disponibles',
  })
  boletosDisponibles: number;
}
