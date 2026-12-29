import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { DataSource, IsNull } from 'typeorm';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { Boleto } from '../boletos/boleto.entity.js';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { COLA_CORREOS, CorreoBoletos } from './correos.cola.js';

@Injectable()
export class CorreosService {
  private readonly logger = new Logger(CorreosService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectQueue(COLA_CORREOS)
    private readonly cola: Queue<CorreoBoletos>,
    private readonly bitacora: BitacoraService,
  ) {
    this.cola.on('error', (error: Error & { code?: string }) =>
      this.logger.error(
        `Error en la cola: ${error.message || error.code || error.name}`,
      ),
    );
  }

  /** Encola el correo si la orden está pagada, tiene boletos y no se ha enviado. */
  async encolarSiFalta(ordenId: string): Promise<void> {
    const { manager } = this.dataSource;
    const porEnviar = await manager.existsBy(Orden, {
      id: ordenId,
      estado: EstadoOrden.Pagada,
      correoEnviadoEn: IsNull(),
    });
    if (!porEnviar || !(await manager.existsBy(Boleto, { ordenId }))) return;

    // Si el jobId ya existe, BullMQ no agrega nada: un aviso repetido no
    // provoca otro correo.
    const trabajo = await this.cola.add(
      'enviar-boletos',
      { ordenId },
      { jobId: `correo-${ordenId}` },
    );
    // Uno que agotó sus intentos sigue guardado y bloquearía el nuevo envío.
    if (await trabajo.isFailed()) {
      await this.reiniciar(trabajo);
    }
    void this.bitacora.registrar(ordenId, [{ tipo: TipoPaso.CorreoEncolado }]);
  }

  private async reiniciar(trabajo: Job<CorreoBoletos>): Promise<void> {
    try {
      await trabajo.retry('failed', {
        resetAttemptsMade: true,
        resetAttemptsStarted: true,
      });
    } catch (error) {
      // Otro aviso pudo reiniciarlo al mismo tiempo: ya no está fallido.
      if (await trabajo.isFailed()) throw error;
    }
  }
}
