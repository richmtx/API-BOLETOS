import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import Stripe from 'stripe';
import { BitacoraModule } from '../bitacora/bitacora.module.js';
import { Orden } from '../ordenes/orden.entity.js';
import { PagosController } from './pagos.controller.js';
import { PagosService } from './pagos.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Orden]), BitacoraModule],
  controllers: [PagosController],
  providers: [
    PagosService,
    {
      provide: Stripe,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const clave = config.getOrThrow<string>('STRIPE_SECRET_KEY');
        if (!clave.startsWith('sk_test_')) {
          throw new Error(
            'STRIPE_SECRET_KEY debe ser una clave de prueba (sk_test_). La API se detuvo para evitar cobros reales.',
          );
        }
        return new Stripe(clave);
      },
    },
  ],
  exports: [Stripe],
})
export class PagosModule {}
