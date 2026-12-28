import type { EntityManager } from 'typeorm';
import { Boleto } from './boleto.entity.js';
import { crearBoletos } from './crear-boletos.js';

describe('crearBoletos', () => {
  const insert = vi.fn();
  const manager = { insert } as unknown as EntityManager;

  beforeEach(() => vi.resetAllMocks());

  it('crea un boleto con código distinto por cada unidad, en una sola consulta', async () => {
    await crearBoletos(manager, { id: 'orden-1', cantidad: 3 });

    expect(insert).toHaveBeenCalledTimes(1);
    const [entidad, boletos] = insert.mock.calls[0] as [
      typeof Boleto,
      Pick<Boleto, 'ordenId' | 'codigo'>[],
    ];
    expect(entidad).toBe(Boleto);
    expect(boletos).toHaveLength(3);
    expect(boletos.every(({ ordenId }) => ordenId === 'orden-1')).toBe(true);
    expect(new Set(boletos.map(({ codigo }) => codigo)).size).toBe(3);
  });

  it('deja pasar el error para que se revierta la transacción', async () => {
    const error = new Error('falla');
    insert.mockRejectedValue(error);
    await expect(
      crearBoletos(manager, { id: 'orden-1', cantidad: 1 }),
    ).rejects.toBe(error);
  });
});
