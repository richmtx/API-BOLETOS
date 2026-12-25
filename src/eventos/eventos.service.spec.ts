import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Evento } from './evento.entity.js';
import { EventosService } from './eventos.service.js';

describe('EventosService', () => {
  let servicio: EventosService;
  const repositorio = {
    create: vi.fn((datos: Partial<Evento>) => datos),
    save: vi.fn((evento: Partial<Evento>) =>
      Promise.resolve({ id: 1, ...evento }),
    ),
    find: vi.fn(),
    findOneBy: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const modulo = await Test.createTestingModule({
      providers: [
        EventosService,
        { provide: getRepositoryToken(Evento), useValue: repositorio },
      ],
    }).compile();
    servicio = modulo.get(EventosService);
  });

  it('crea un evento convirtiendo la fecha a Date', async () => {
    const evento = await servicio.crear({
      nombre: 'Concierto',
      descripcion: 'Descripción',
      lugar: 'CDMX',
      fecha: '2030-05-10T20:00:00.000Z',
      precioCentavos: 45000,
      boletosDisponibles: 100,
    });
    expect(evento.id).toBe(1);
    expect(evento.fecha).toEqual(new Date('2030-05-10T20:00:00.000Z'));
  });

  it('lista los eventos ordenados por fecha ascendente', async () => {
    repositorio.find.mockResolvedValue([]);
    await servicio.listar();
    expect(repositorio.find).toHaveBeenCalledWith({ order: { fecha: 'ASC' } });
  });

  it('lanza NotFoundException si el evento no existe', async () => {
    repositorio.findOneBy.mockResolvedValue(null);
    await expect(servicio.buscarPorId(999)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
