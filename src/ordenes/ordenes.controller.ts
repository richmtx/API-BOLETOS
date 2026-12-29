import {
  BadRequestException,
  Body,
  ClassSerializerInterceptor,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ModoDemoGuard } from '../comun/modo-demo.guard.js';
import { CrearOrdenDto } from './dto/crear-orden.dto.js';
import { FallasCorreoDto } from './dto/fallas-correo.dto.js';
import { Orden } from './orden.entity.js';
import { OrdenesService } from './ordenes.service.js';

@Controller('ordenes')
@UseInterceptors(ClassSerializerInterceptor)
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

  @Post(':id/fallas-correo')
  @HttpCode(200)
  @UseGuards(ModoDemoGuard)
  simularFallasCorreo(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new BadRequestException('El id debe ser un UUID válido'),
      }),
    )
    id: string,
    @Body() { cantidad }: FallasCorreoDto,
  ): Promise<{ cantidad: number }> {
    return this.ordenesService.simularFallasCorreo(id, cantidad);
  }
}
