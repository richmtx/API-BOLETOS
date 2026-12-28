import { Controller, INestApplication, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { crearOpcionesCors } from './opciones-cors.js';

@Controller('prueba')
class PruebaController {
  @Post()
  crear() {
    return { ok: true };
  }
}

const front = 'https://boletera.test';

describe('crearOpcionesCors', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [PruebaController],
    }).compile();
    app = modulo.createNestApplication();
    app.enableCors(
      crearOpcionesCors({
        get: () => `${front}/app/`,
      } as unknown as ConfigService),
    );
    await app.init();
  });

  afterAll(() => app.close());

  const peticionPrevia = (origen: string) =>
    request(app.getHttpServer())
      .options('/prueba')
      .set('Origin', origen)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

  it('permite al front mandar un POST con JSON', async () => {
    const { status, headers } = await peticionPrevia(front);
    expect(status).toBe(204);
    expect(headers['access-control-allow-origin']).toBe(front);
    expect(headers['access-control-allow-methods']).toBe('GET,POST');
    expect(headers['access-control-allow-headers']).toBe('content-type');
  });

  it('no da permiso a otro origen', async () => {
    const previa = await peticionPrevia('https://otro.test');
    expect(previa.headers).not.toHaveProperty('access-control-allow-origin');

    const directa = await request(app.getHttpServer())
      .post('/prueba')
      .set('Origin', 'https://otro.test');
    expect(directa.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('sigue atendiendo peticiones sin origen, como las de Stripe', () =>
    request(app.getHttpServer()).post('/prueba').expect(201, { ok: true }));
});
