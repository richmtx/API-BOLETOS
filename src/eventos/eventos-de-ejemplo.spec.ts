import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Repository } from 'typeorm';
import { CrearEventoDto } from './dto/crear-evento.dto.js';
import type { Evento } from './evento.entity.js';
import { crearEventosDeEjemplo, sembrarEventos } from './eventos-de-ejemplo.js';

describe('crearEventosDeEjemplo', () => {
  it('crea 6 eventos distintos que cumplen las reglas de la API', async () => {
    const eventos = crearEventosDeEjemplo(new Date());
    expect(eventos).toHaveLength(6);
    for (const campo of ['nombre', 'lugar', 'precioCentavos'] as const) {
      expect(new Set(eventos.map((evento) => evento[campo])).size).toBe(6);
    }
    expect(eventos.some((evento) => evento.boletosDisponibles < 10)).toBe(true);
    for (const evento of eventos) {
      const dto = plainToInstance(CrearEventoDto, {
        ...evento,
        fecha: evento.fecha.toISOString(),
      });
      expect(await validate(dto)).toEqual([]);
    }
  });

  it('cuenta los días según la fecha de Ciudad de México', () => {
    // En UTC ya es 1 de enero; en Ciudad de México todavía es 31 de diciembre.
    const [primero] = crearEventosDeEjemplo(new Date('2027-01-01T03:00:00Z'));
    // 21 días después, a las 20:30: el 21 de enero.
    expect(primero.fecha).toEqual(new Date('2027-01-22T02:30:00Z'));
  });
});

describe('sembrarEventos', () => {
  const find = vi.fn();
  const insert = vi.fn();
  const repositorio = { find, insert } as unknown as Repository<Evento>;
  const eventos = crearEventosDeEjemplo(new Date());

  beforeEach(() => vi.resetAllMocks());

  it('inserta los 6 si no existe ninguno', async () => {
    find.mockResolvedValue([]);
    await expect(sembrarEventos(repositorio)).resolves.toBe(6);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('inserta solo los que faltan', async () => {
    find.mockResolvedValue(eventos.slice(1));
    await expect(sembrarEventos(repositorio)).resolves.toBe(1);
    expect(insert).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ nombre: eventos[0].nombre }),
    ]);
  });

  it('no inserta nada si ya existen todos', async () => {
    find.mockResolvedValue(eventos);
    await expect(sembrarEventos(repositorio)).resolves.toBe(0);
    expect(insert).not.toHaveBeenCalled();
  });
});
