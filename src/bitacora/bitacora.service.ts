import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { DataSource, EntityManager, In } from 'typeorm';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { Orden } from '../ordenes/orden.entity.js';
import { CanalBitacora } from './canal-bitacora.js';
import {
  LARGO_CODIGO_ERROR,
  PasoOrden,
  TipoPaso,
} from './paso-orden.entity.js';
import { aPasoPublico, PasoPublico } from './paso-publico.js';

export const INTERVALO_LATIDO_MS = 15_000;

export type NuevoPaso = Pick<PasoOrden, 'tipo'> &
  Partial<
    Pick<
      PasoOrden,
      | 'intento'
      | 'intentosTotales'
      | 'proximoIntentoEn'
      | 'codigoError'
      | 'simulado'
    >
  >;

export type PasoGuardado = PasoPublico & Pick<PasoOrden, 'ordenId'>;

@Injectable()
export class BitacoraService {
  private readonly logger = new Logger(BitacoraService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly canal: CanalBitacora,
  ) {}

  /**
   * Guarda pasos dentro de la transacción del cambio que describen. Quien la
   * llama debe tener bloqueada la orden, y pasar el resultado a `publicar`
   * cuando la transacción termine. Si antes del bloqueo ya leyó algo, MySQL no
   * le muestra los pasos guardados después de esa lectura y podría repetirlos.
   *
   * Si la bitácora falla, solo se deshace lo suyo y la compra continúa.
   */
  async anotar(
    manager: EntityManager,
    ordenId: string,
    pasos: NuevoPaso[],
  ): Promise<PasoGuardado[]> {
    await manager.query('SAVEPOINT bitacora');
    try {
      return await this.guardar(manager, ordenId, pasos);
    } catch (error) {
      try {
        await manager.query('ROLLBACK TO SAVEPOINT bitacora');
      } catch {
        // MySQL ya deshizo toda la transacción, por ejemplo por un deadlock.
        // Seguir guardaría la compra a medias: hay que dejar que falle entera.
        throw error;
      }
      this.advertir(ordenId, pasos, error);
      return [];
    }
  }

  /** Transmite pasos cuya transacción ya se confirmó. */
  publicar(pasos: PasoGuardado[]): void {
    for (const paso of pasos) {
      this.canal.publicar(paso.ordenId, aPasoPublico(paso));
    }
  }

  /** Guarda y transmite pasos que no cambian datos de la compra. Nunca falla. */
  async registrar(ordenId: string, pasos: NuevoPaso[]): Promise<void> {
    try {
      const guardados = await this.dataSource.transaction(async (manager) => {
        // Con el bloqueo, dos avisos iguales a la vez no duplican el paso.
        const orden = await manager.findOne(Orden, {
          select: { id: true },
          where: { id: ordenId },
          lock: { mode: 'pessimistic_write' },
        });
        return orden ? this.guardar(manager, ordenId, pasos) : [];
      });
      this.publicar(guardados);
    } catch (error) {
      this.advertir(ordenId, pasos, error);
    }
  }

  /** Las órdenes anteriores a la bitácora dan una lista vacía. */
  async listar(ordenId: string): Promise<PasoPublico[]> {
    await this.exigirOrden(ordenId);
    return this.leerPasos(ordenId);
  }

  async exigirOrden(ordenId: string): Promise<void> {
    if (!(await this.dataSource.manager.existsBy(Orden, { id: ordenId }))) {
      throw new NotFoundException(`No existe una orden con id ${ordenId}`);
    }
  }

  /** Los pasos guardados, después los nuevos, y un latido cada 15 segundos. */
  transmitir(ordenId: string): Observable<MessageEvent> {
    return new Observable((cliente) => {
      const enviados = new Set<number>();
      // Lo que llega mientras se lee el historial espera aquí su turno.
      let enEspera: PasoPublico[] | null = [];
      const enviar = (paso: PasoPublico) => {
        if (enviados.has(paso.id)) return;
        enviados.add(paso.id);
        cliente.next({ id: String(paso.id), data: paso });
      };

      cliente.add(
        this.canal.escuchar(ordenId).subscribe({
          next: (paso) => (enEspera ? enEspera.push(paso) : enviar(paso)),
          error: (error) => cliente.error(error),
          complete: () => cliente.complete(),
        }),
      );
      if (cliente.closed) return;

      // Como comentario, el navegador lo ignora y solo mantiene viva la conexión.
      const latido = setInterval(
        () => cliente.next({ comment: 'latido' }),
        INTERVALO_LATIDO_MS,
      );
      cliente.add(() => clearInterval(latido));

      this.leerPasos(ordenId).then(
        (guardados) => {
          const recibidos = enEspera ?? [];
          enEspera = null;
          [...guardados, ...recibidos].forEach(enviar);
        },
        (error: unknown) => {
          this.logger.error(
            `No se pudo leer la bitácora de la orden ${ordenId}: ${codigoDeError(error)}`,
          );
          // Al cerrarse, el navegador se vuelve a conectar solo.
          cliente.complete();
        },
      );
    });
  }

  private async leerPasos(ordenId: string): Promise<PasoPublico[]> {
    const pasos = await this.dataSource.manager.find(PasoOrden, {
      where: { ordenId },
      order: { id: 'ASC' },
    });
    return pasos.map(aPasoPublico);
  }

  /** Cada tipo se guarda una vez por orden, salvo las fallas del correo. */
  private async guardar(
    manager: EntityManager,
    ordenId: string,
    pasos: NuevoPaso[],
  ): Promise<PasoGuardado[]> {
    const anteriores = await manager.find(PasoOrden, {
      select: { id: true, tipo: true },
      where: { ordenId, tipo: In(pasos.map(({ tipo }) => tipo)) },
    });
    const registrados = new Set(anteriores.map(({ tipo }) => tipo));

    const guardados: PasoGuardado[] = [];
    for (const nuevo of pasos) {
      if (nuevo.tipo !== TipoPaso.CorreoFallido && registrados.has(nuevo.tipo))
        continue;
      const paso = {
        ordenId,
        tipo: nuevo.tipo,
        intento: nuevo.intento ?? null,
        intentosTotales: nuevo.intentosTotales ?? null,
        proximoIntentoEn: nuevo.proximoIntentoEn ?? null,
        codigoError: nuevo.codigoError?.slice(0, LARGO_CODIGO_ERROR) ?? null,
        simulado: nuevo.simulado ?? false,
        creadoEn: new Date(),
      };
      const { identifiers } = await manager.insert(PasoOrden, paso);
      guardados.push({ ...paso, id: identifiers[0].id as number });
    }
    return guardados;
  }

  private advertir(ordenId: string, pasos: NuevoPaso[], error: unknown): void {
    const tipos = pasos.map(({ tipo }) => tipo).join(', ');
    this.logger.warn(
      `No se pudo guardar en la bitácora de la orden ${ordenId} (${tipos}): ${codigoDeError(error)}`,
    );
  }
}
