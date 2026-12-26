import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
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
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
