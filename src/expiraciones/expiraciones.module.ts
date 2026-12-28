import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { PagosModule } from '../pagos/pagos.module.js';
import { COLA_EXPIRACIONES, OPCIONES_EXPIRACION } from './expiraciones.cola.js';
import { ExpiracionesProcessor } from './expiraciones.processor.js';
import { ExpiracionesService } from './expiraciones.service.js';

@Module({
  imports: [
    BullModule.registerQueue({
      name: COLA_EXPIRACIONES,
      defaultJobOptions: OPCIONES_EXPIRACION,
    }),
    PagosModule,
  ],
  providers: [ExpiracionesService, ExpiracionesProcessor],
  exports: [ExpiracionesService],
})
export class ExpiracionesModule {}
