import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BitacoraModule } from '../bitacora/bitacora.module.js';
import { CorreosModule } from '../correos/correos.module.js';
import { PagosModule } from '../pagos/pagos.module.js';
import { WebhookEvento } from './webhook-evento.entity.js';
import { COLA_WEBHOOKS, OPCIONES_TRABAJO } from './webhooks.cola.js';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksProcessor } from './webhooks.processor.js';
import { WebhooksService } from './webhooks.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([WebhookEvento]),
    BullModule.registerQueue({
      name: COLA_WEBHOOKS,
      defaultJobOptions: OPCIONES_TRABAJO,
    }),
    BitacoraModule,
    CorreosModule,
    PagosModule,
  ],
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhooksProcessor],
})
export class WebhooksModule {}
