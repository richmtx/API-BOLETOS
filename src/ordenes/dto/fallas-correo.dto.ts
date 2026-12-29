import { IsInt, Max, Min } from 'class-validator';

export class FallasCorreoDto {
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(0, { message: 'La cantidad mínima es 0 fallas' })
  @Max(3, { message: 'La cantidad máxima es 3 fallas' })
  cantidad: number;
}
