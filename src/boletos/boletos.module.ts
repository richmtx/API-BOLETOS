import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Orden } from '../ordenes/orden.entity.js';
import { Boleto } from './boleto.entity.js';
import { BoletosController } from './boletos.controller.js';
import { BoletosService } from './boletos.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Orden, Boleto])],
  controllers: [BoletosController],
  providers: [BoletosService],
})
export class BoletosModule {}
