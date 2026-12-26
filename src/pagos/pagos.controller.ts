import {
  BadRequestException,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { PagosService } from './pagos.service.js';

@Controller('ordenes')
export class PagosController {
  constructor(private readonly pagosService: PagosService) {}

  @Post(':id/pago')
  crear(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new BadRequestException('El id debe ser un UUID válido'),
      }),
    )
    id: string,
  ): Promise<{ url: string }> {
    return this.pagosService.crear(id);
  }
}
