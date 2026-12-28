import type { Repository } from 'typeorm';
import type { Boleto } from './boleto.entity.js';
import { listarBoletos } from './listar-boletos.js';

describe('listarBoletos', () => {
  const find = vi.fn();
  const repositorio = { find } as unknown as Repository<Boleto>;

  it('numera desde 1 en un orden estable y solo devuelve número y código', async () => {
    find.mockResolvedValue([
      { id: 'a', ordenId: 'orden-1', codigo: 'BOL-AAAA-BBBB-CCCC' },
      { id: 'b', ordenId: 'orden-1', codigo: 'BOL-DDDD-EEEE-FFFF' },
    ]);
    await expect(listarBoletos(repositorio, 'orden-1')).resolves.toEqual([
      { numero: 1, codigo: 'BOL-AAAA-BBBB-CCCC' },
      { numero: 2, codigo: 'BOL-DDDD-EEEE-FFFF' },
    ]);
    expect(find).toHaveBeenCalledExactlyOnceWith({
      where: { ordenId: 'orden-1' },
      order: { id: 'ASC' },
    });
  });
});
