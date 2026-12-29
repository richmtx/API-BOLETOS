import {
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Observable, Subscriber } from 'rxjs';
import type { PasoPublico } from './paso-publico.js';

export const MAXIMO_CONEXIONES_POR_ORDEN = 5;

/**
 * Reparte los pasos nuevos a las conexiones abiertas de cada orden.
 *
 * Vive en la memoria de este proceso: una conexión solo recibe los pasos que
 * se registran en la misma instancia de la API, y el límite de conexiones
 * también es por instancia. Si algún día hay varias, basta con cambiar esta
 * clase: `publicar` mandaría el paso a un canal de Redis (Pub/Sub) y cada
 * instancia, al recibirlo, lo entregaría a sus conexiones como hoy lo hace
 * `publicar`. Quienes la usan no cambiarían, porque el historial siempre se
 * lee de MySQL.
 */
@Injectable()
export class CanalBitacora implements OnModuleDestroy {
  private readonly conexiones = new Map<string, Set<Subscriber<PasoPublico>>>();
  private cerrado = false;

  publicar(ordenId: string, paso: PasoPublico): void {
    for (const conexion of this.conexiones.get(ordenId) ?? []) {
      conexion.next(paso);
    }
  }

  /** El lugar se ocupa al suscribirse y se libera al terminar, por lo que sea. */
  escuchar(ordenId: string): Observable<PasoPublico> {
    return new Observable((conexion) => {
      if (this.cerrado) {
        conexion.error(
          new ServiceUnavailableException('La API se está apagando'),
        );
        return;
      }
      const deLaOrden = this.conexiones.get(ordenId) ?? new Set();
      if (deLaOrden.size >= MAXIMO_CONEXIONES_POR_ORDEN) {
        conexion.error(
          new HttpException(
            `Esta orden ya tiene ${MAXIMO_CONEXIONES_POR_ORDEN} conexiones en vivo abiertas`,
            HttpStatus.TOO_MANY_REQUESTS,
          ),
        );
        return;
      }
      deLaOrden.add(conexion);
      this.conexiones.set(ordenId, deLaOrden);
      return () => {
        deLaOrden.delete(conexion);
        if (deLaOrden.size === 0) this.conexiones.delete(ordenId);
      };
    });
  }

  contarConexiones(ordenId: string): number {
    return this.conexiones.get(ordenId)?.size ?? 0;
  }

  /** Un canal abierto es una petición sin terminar: impediría cerrar el servidor. */
  onModuleDestroy(): void {
    this.cerrado = true;
    for (const deLaOrden of this.conexiones.values()) {
      for (const conexion of deLaOrden) conexion.complete();
    }
  }
}
