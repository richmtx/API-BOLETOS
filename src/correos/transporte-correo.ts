import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import type { Transporter } from 'nodemailer';

export const TRANSPORTE_CORREO = Symbol('TRANSPORTE_CORREO');

const LIMITE_MS = 5000;

export const transporteCorreo: FactoryProvider<Transporter> = {
  provide: TRANSPORTE_CORREO,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    createTransport({
      host: config.get<string>('SMTP_HOST', '127.0.0.1'),
      port: Number(config.get<string>('SMTP_PORT', '1025')),
      // Mailpit es un servidor de pruebas local, sin cifrado ni contraseña.
      secure: false,
      ignoreTLS: true,
      // Los valores de nodemailer llegan a 10 minutos y detendrían la cola.
      dnsTimeout: LIMITE_MS,
      connectionTimeout: LIMITE_MS,
      greetingTimeout: LIMITE_MS,
      socketTimeout: LIMITE_MS * 2,
    }),
};
