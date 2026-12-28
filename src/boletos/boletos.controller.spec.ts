import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { Boleto } from './boleto.entity.js';
import { BoletosController } from './boletos.controller.js';
import { BoletosService } from './boletos.service.js';

const ordenId = '11111111-1111-4111-8111-111111111111';

describe('GET /ordenes/:id/boletos', () => {
  let app: INestApplication<App>;
  const ordenes = { findOneBy: vi.fn() };
  const boletos = { find: vi.fn() };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [BoletosController],
      providers: [
        BoletosService,
        { provide: getRepositoryToken(Orden), useValue: ordenes },
        { provide: getRepositoryToken(Boleto), useValue: boletos },
      ],
    }).compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    ordenes.findOneBy.mockResolvedValue({
      id: ordenId,
      estado: EstadoOrden.Pagada,
      nombreComprador: 'Ana Prueba',
    });
  });

  afterAll(() => app.close());

  const consultar = (id = ordenId) =>
    request(app.getHttpServer()).get(`/ordenes/${id}/boletos`);

  it('devuelve solo número y código, sin guardarse en caché', async () => {
    boletos.find.mockResolvedValue([
      { id: 'a', ordenId, codigo: 'BOL-AAAA-BBBB-CCCC' },
      { id: 'b', ordenId, codigo: 'BOL-DDDD-EEEE-FFFF' },
    ]);
    await consultar()
      .expect('Cache-Control', 'no-store')
      .expect(200, [
        { numero: 1, codigo: 'BOL-AAAA-BBBB-CCCC' },
        { numero: 2, codigo: 'BOL-DDDD-EEEE-FFFF' },
      ]);
  });

  it('devuelve una lista vacía si la orden pagada no tiene boletos', async () => {
    boletos.find.mockResolvedValue([]);
    await consultar().expect(200, []);
  });

  it('responde 400 si el id no es un UUID', async () => {
    const { status, body } = await consultar('123');
    expect(status).toBe(400);
    expect(body.message).toBe('El id debe ser un UUID válido');
    expect(ordenes.findOneBy).not.toHaveBeenCalled();
  });

  it('responde 404 si la orden no existe', async () => {
    ordenes.findOneBy.mockResolvedValue(null);
    const { status, body } = await consultar();
    expect(status).toBe(404);
    expect(body.message).toBe(`No existe una orden con id ${ordenId}`);
  });

  it.each([EstadoOrden.Pendiente, EstadoOrden.Cancelada])(
    'responde 409 si la orden está %s',
    async (estado) => {
      ordenes.findOneBy.mockResolvedValue({ id: ordenId, estado });
      const { status, body } = await consultar();
      expect(status).toBe(409);
      expect(body.message).toBe(`La orden no está pagada: está ${estado}`);
      expect(boletos.find).not.toHaveBeenCalled();
    },
  );
});
