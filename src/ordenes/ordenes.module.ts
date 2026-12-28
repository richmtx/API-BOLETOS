import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExpiracionesModule } from '../expiraciones/expiraciones.module.js';
import { Orden } from './orden.entity.js';
import { OrdenesController } from './ordenes.controller.js';
import { OrdenesService } from './ordenes.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Orden]), ExpiracionesModule],
  controllers: [OrdenesController],
  providers: [OrdenesService],
})
export class OrdenesModule {}
