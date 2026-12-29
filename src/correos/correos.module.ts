import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BitacoraModule } from '../bitacora/bitacora.module.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { Orden } from '../ordenes/orden.entity.js';
import { COLA_CORREOS, OPCIONES_CORREO } from './correos.cola.js';
import { CorreosProcessor } from './correos.processor.js';
import { CorreosService } from './correos.service.js';
import { transporteCorreo } from './transporte-correo.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Orden, Boleto]),
    BitacoraModule,
    BullModule.registerQueue({
      name: COLA_CORREOS,
      defaultJobOptions: OPCIONES_CORREO,
    }),
  ],
  providers: [CorreosService, CorreosProcessor, transporteCorreo],
  exports: [CorreosService],
})
export class CorreosModule {}
