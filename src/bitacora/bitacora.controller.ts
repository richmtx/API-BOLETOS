import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Sse,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { BitacoraService } from './bitacora.service.js';
import type { PasoPublico } from './paso-publico.js';

const validarId = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException('El id debe ser un UUID válido'),
});

@Controller('ordenes')
export class BitacoraController {
  constructor(private readonly bitacoraService: BitacoraService) {}

  @Get(':id/bitacora')
  @Header('Cache-Control', 'no-store')
  listar(@Param('id', validarId) id: string): Promise<PasoPublico[]> {
    return this.bitacoraService.listar(id);
  }

  // @Sse ya manda los headers que evitan la caché y el buffering de proxies.
  @Sse(':id/bitacora/en-vivo')
  async transmitir(
    @Param('id', validarId) id: string,
  ): Promise<Observable<MessageEvent>> {
    await this.bitacoraService.exigirOrden(id);
    return this.bitacoraService.transmitir(id);
  }
}
