import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { BitacoraController } from './bitacora.controller.js';
import { BitacoraService } from './bitacora.service.js';
import { CanalBitacora } from './canal-bitacora.js';
import { TipoPaso } from './paso-orden.entity.js';

const ordenId = '11111111-1111-4111-8111-111111111111';
const paso = {
  id: 1,
  tipo: TipoPaso.OrdenApartada,
  intento: null,
  intentosTotales: null,
  proximoIntentoEn: null,
  codigoError: null,
  simulado: false,
  creadoEn: '2026-12-28T12:00:00.000Z',
};

describe('BitacoraController', () => {
  let app: INestApplication<App>;
  let canal: CanalBitacora;
  let url: string;
  const manager = { existsBy: vi.fn(), find: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    manager.existsBy.mockResolvedValue(true);
    manager.find.mockResolvedValue([{ ...paso, ordenId }]);
    const modulo = await Test.createTestingModule({
      controllers: [BitacoraController],
      providers: [
        BitacoraService,
        CanalBitacora,
        { provide: DataSource, useValue: { manager } },
      ],
    }).compile();
    app = modulo.createNestApplication();
    canal = modulo.get(CanalBitacora);
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/ordenes`;
  });

  afterEach(() => app.close());

  it('lista los pasos sin el id de la orden y sin caché', async () => {
    await request(app.getHttpServer())
      .get(`/ordenes/${ordenId}/bitacora`)
      .expect('Cache-Control', 'no-store')
      .expect(200, [paso]);
  });

  it('da una lista vacía si la orden es anterior a la bitácora', async () => {
    manager.find.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get(`/ordenes/${ordenId}/bitacora`)
      .expect(200, []);
  });

  it.each(['bitacora', 'bitacora/en-vivo'])(
    'valida el id y la orden en %s antes de responder',
    async (ruta) => {
      expect((await fetch(`${url}/123/${ruta}`)).status).toBe(400);
      manager.existsBy.mockResolvedValue(false);
      const respuesta = await fetch(`${url}/${ordenId}/${ruta}`);
      expect(respuesta.status).toBe(404);
      expect(respuesta.headers.get('content-type')).toContain('json');
      expect(canal.contarConexiones(ordenId)).toBe(0);
    },
  );

  it('abre hasta 5 canales, da 429 al sexto y los libera al desconectarse', async () => {
    const controles = Array.from({ length: 5 }, () => new AbortController());
    const canales = await Promise.all(
      controles.map(({ signal }) =>
        fetch(`${url}/${ordenId}/bitacora/en-vivo`, { signal }),
      ),
    );
    expect(canales.map(({ status }) => status)).toEqual(Array(5).fill(200));
    const { headers, body } = canales[0];
    expect(headers.get('content-type')).toBe('text/event-stream');
    expect(headers.get('cache-control')).toContain('no-store');
    expect(headers.get('x-accel-buffering')).toBe('no');

    const lector = body!.pipeThrough(new TextDecoderStream()).getReader();
    let texto = '';
    while (!texto.includes('data:')) texto += (await lector.read()).value;
    expect(texto.trim()).toBe(`id: 1\ndata: ${JSON.stringify(paso)}`);

    const sexta = await fetch(`${url}/${ordenId}/bitacora/en-vivo`);
    expect(sexta.status).toBe(429);

    controles.forEach((control) => control.abort());
    await vi.waitFor(() => expect(canal.contarConexiones(ordenId)).toBe(0));
  });

  it('se apaga con un canal abierto y se lo cierra al cliente', async () => {
    const abierto = await fetch(`${url}/${ordenId}/bitacora/en-vivo`);
    const texto = abierto.text();
    await app.close();
    await expect(texto).resolves.toContain('id: 1');
  });
});
