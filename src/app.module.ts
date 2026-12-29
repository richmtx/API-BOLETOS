import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { BitacoraModule } from './bitacora/bitacora.module.js';
import { BoletosModule } from './boletos/boletos.module.js';
import { CorreosModule } from './correos/correos.module.js';
import { EventosModule } from './eventos/eventos.module.js';
import { ExpiracionesModule } from './expiraciones/expiraciones.module.js';
import { OrdenesModule } from './ordenes/ordenes.module.js';
import { PagosModule } from './pagos/pagos.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'mysql',
        host: config.getOrThrow<string>('DB_HOST'),
        port: Number(config.getOrThrow<string>('DB_PORT')),
        username: config.getOrThrow<string>('DB_USER'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_NAME'),
        autoLoadEntities: true,
        synchronize: false,
        extra: {
          allowPublicKeyRetrieval: process.env.NODE_ENV !== 'production',
        },
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redis = {
          host: config.get<string>('REDIS_HOST', '127.0.0.1'),
          port: Number(config.get<string>('REDIS_PORT', '6379')),
        };
        // El worker sí debe esperar a que Redis vuelva: con la conexión de la
        // cola, un corte durante un trabajo lo deja repitiendo errores sin parar.
        const opcionesWorker = { connection: redis, skipVersionCheck: false };
        return {
          connection: { ...redis, enableOfflineQueue: false },
          // Sin esto, BullMQ espera a que Redis conecte y la petición se cuelga
          // aunque enableOfflineQueue sea false. La revisión de versión se omite
          // porque se haría antes de que la conexión esté lista.
          skipWaitingForReady: true,
          skipVersionCheck: true,
          defaultWorkerOptions: opcionesWorker,
        };
      },
    }),
    BitacoraModule,
    BoletosModule,
    CorreosModule,
    EventosModule,
    ExpiracionesModule,
    OrdenesModule,
    PagosModule,
    WebhooksModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }