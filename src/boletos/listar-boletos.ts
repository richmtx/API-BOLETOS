import type { Repository } from 'typeorm';
import type { Boleto } from './boleto.entity.js';

export interface BoletoNumerado {
  numero: number;
  codigo: string;
}

/** La usan el correo y la API, para que cada boleto tenga el mismo número. */
export async function listarBoletos(
  repositorio: Repository<Boleto>,
  ordenId: string,
): Promise<BoletoNumerado[]> {
  const boletos = await repositorio.find({
    where: { ordenId },
    // Un orden estable mantiene la numeración de los boletos en cada consulta.
    order: { id: 'ASC' },
  });
  return boletos.map(({ codigo }, indice) => ({ numero: indice + 1, codigo }));
}
