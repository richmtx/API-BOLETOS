import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const recortarEspacios = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CrearOrdenDto {
  @IsInt({ message: 'El id del evento debe ser un número entero' })
  @Min(1, { message: 'El id del evento debe ser mayor o igual a 1' })
  eventoId: number;

  @Transform(recortarEspacios)
  @IsString({ message: 'El nombre del comprador debe ser un texto' })
  @IsNotEmpty({ message: 'El nombre del comprador es obligatorio' })
  @MaxLength(150, {
    message: 'El nombre del comprador no puede tener más de 150 caracteres',
  })
  nombreComprador: string;

  @Transform(recortarEspacios)
  @IsEmail({}, { message: 'El correo del comprador debe ser un correo válido' })
  @MaxLength(254, {
    message: 'El correo del comprador no puede tener más de 254 caracteres',
  })
  correoComprador: string;

  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad mínima es 1 boleto' })
  @Max(10, { message: 'La cantidad máxima es 10 boletos por orden' })
  cantidad: number;
}
