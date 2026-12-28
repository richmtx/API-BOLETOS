import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { crearOpcionesCors } from './comun/opciones-cors.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors(crearOpcionesCors(app.get(ConfigService)));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errores: ValidationError[]) =>
        new BadRequestException(
          errores.flatMap((error) =>
            Object.entries(error.constraints ?? {}).map(([regla, mensaje]) =>
              regla === 'whitelistValidation'
                ? `La propiedad ${error.property} no está permitida`
                : mensaje,
            ),
          ),
        ),
    }),
  );
  // Al apagar, el worker termina el trabajo en curso antes de cerrar.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
