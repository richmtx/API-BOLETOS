import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { CrearEventoDto } from './dto/crear-evento.dto.js';
import { Evento } from './evento.entity.js';
import { EventosService } from './eventos.service.js';

@Controller('eventos')
export class EventosController {
  constructor(private readonly eventosService: EventosService) {}

  @Post()
  crear(@Body() datos: CrearEventoDto): Promise<Evento> {
    return this.eventosService.crear(datos);
  }

  @Get()
  listar(): Promise<Evento[]> {
    return this.eventosService.listar();
  }

  @Get(':id')
  buscarPorId(
    @Param(
      'id',
      new ParseIntPipe({
        exceptionFactory: () =>
          new BadRequestException('El id debe ser un número entero'),
      }),
    )
    id: number,
  ): Promise<Evento> {
    return this.eventosService.buscarPorId(id);
  }
}
