import type { EntityManager } from 'typeorm';
import type { Orden } from '../ordenes/orden.entity.js';
import { Boleto } from './boleto.entity.js';
import { generarCodigo } from './generar-codigo.js';

/**
 * Crea un boleto por cada unidad de la orden. Recibe el manager de la
 * transacción que confirma el pago: si algo falla, no se guarda nada.
 */
export async function crearBoletos(
  manager: EntityManager,
  orden: Pick<Orden, 'id' | 'cantidad'>,
): Promise<void> {
  await manager.insert(
    Boleto,
    Array.from({ length: orden.cantidad }, () => ({
      ordenId: orden.id,
      codigo: generarCodigo(),
    })),
  );
}
