import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CrearOrdenDto } from './dto/crear-orden.dto.js';
import { Orden } from './orden.entity.js';
import { OrdenesService } from './ordenes.service.js';

@Controller('ordenes')
export class OrdenesController {
  constructor(private readonly ordenesService: OrdenesService) {}

  @Post()
  crear(@Body() datos: CrearOrdenDto): Promise<Orden> {
    return this.ordenesService.crear(datos);
  }

  @Get(':id')
  buscarPorId(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new BadRequestException('El id debe ser un UUID válido'),
      }),
    )
    id: string,
  ): Promise<Orden> {
    return this.ordenesService.buscarPorId(id);
  }
}
