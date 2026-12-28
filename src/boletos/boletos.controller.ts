import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { BoletosService } from './boletos.service.js';
import type { BoletoNumerado } from './listar-boletos.js';

@Controller('ordenes')
export class BoletosController {
  constructor(private readonly boletosService: BoletosService) {}

  @Get(':id/boletos')
  @Header('Cache-Control', 'no-store')
  listar(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new BadRequestException('El id debe ser un UUID válido'),
      }),
    )
    id: string,
  ): Promise<BoletoNumerado[]> {
    return this.boletosService.listar(id);
  }
}
