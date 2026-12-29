import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import type { Subscription } from 'rxjs';
import {
  CanalBitacora,
  MAXIMO_CONEXIONES_POR_ORDEN,
} from './canal-bitacora.js';
import type { PasoPublico } from './paso-publico.js';

const paso = (id: number) => ({ id }) as PasoPublico;

describe('CanalBitacora', () => {
  let canal: CanalBitacora;
  beforeEach(() => {
    canal = new CanalBitacora();
  });

  const errorAlConectar = (ordenId: string) => {
    const error = vi.fn();
    canal.escuchar(ordenId).subscribe({ error });
    return error.mock.calls[0]?.[0] as HttpException | undefined;
  };

  it('reparte a todas las conexiones de la orden, sin mezclar órdenes', () => {
    const [a1, a2, b] = [vi.fn(), vi.fn(), vi.fn()];
    canal.escuchar('a').subscribe(a1);
    canal.escuchar('a').subscribe(a2);
    canal.escuchar('b').subscribe(b);
    canal.publicar('a', paso(1));
    canal.publicar('b', paso(2));
    expect(a1.mock.calls).toEqual([[paso(1)]]);
    expect(a2.mock.calls).toEqual([[paso(1)]]);
    expect(b.mock.calls).toEqual([[paso(2)]]);
  });

  it('rechaza con 429 la sexta conexión y libera el lugar al salir una', () => {
    const abiertas: Subscription[] = [];
    for (let i = 0; i < MAXIMO_CONEXIONES_POR_ORDEN; i++) {
      abiertas.push(canal.escuchar('a').subscribe());
    }
    expect(errorAlConectar('a')?.getStatus()).toBe(429);
    expect(errorAlConectar('b')).toBeUndefined();

    abiertas[0].unsubscribe();
    expect(errorAlConectar('a')).toBeUndefined();
    expect(canal.contarConexiones('a')).toBe(5);
  });

  it('no guarda nada de una orden sin conexiones', () => {
    canal.escuchar('a').subscribe().unsubscribe();
    expect(canal['conexiones'].size).toBe(0);
  });

  it('al apagar termina las conexiones abiertas y rechaza las nuevas', () => {
    const complete = vi.fn();
    canal.escuchar('a').subscribe({ complete });
    canal.escuchar('a').subscribe({ complete });
    canal.onModuleDestroy();
    expect(complete).toHaveBeenCalledTimes(2);
    expect(canal.contarConexiones('a')).toBe(0);
    expect(errorAlConectar('a')).toBeInstanceOf(ServiceUnavailableException);
  });
});
