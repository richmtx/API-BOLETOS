import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BitacoraController } from './bitacora.controller.js';
import { BitacoraService } from './bitacora.service.js';
import { CanalBitacora } from './canal-bitacora.js';
import { PasoOrden } from './paso-orden.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([PasoOrden])],
  controllers: [BitacoraController],
  providers: [BitacoraService, CanalBitacora],
  exports: [BitacoraService],
})
export class BitacoraModule {}
