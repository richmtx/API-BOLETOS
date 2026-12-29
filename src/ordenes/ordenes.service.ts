import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import { BitacoraService, PasoGuardado } from '../bitacora/bitacora.service.js';
import { TipoPaso } from '../bitacora/paso-orden.entity.js';
import { codigoDeError } from '../comun/codigo-de-error.js';
import { Evento } from '../eventos/evento.entity.js';
import { ExpiracionesService } from '../expiraciones/expiraciones.service.js';
import { CrearOrdenDto } from './dto/crear-orden.dto.js';
import { leerMinutosExpiracion } from './minutos-expiracion.js';
import { EstadoOrden, Orden } from './orden.entity.js';

@Injectable()
export class OrdenesService {
  private readonly logger = new Logger(OrdenesService.name);
  private readonly minutosExpiracion: number;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    private readonly expiracionesService: ExpiracionesService,
    private readonly bitacora: BitacoraService,
    config: ConfigService,
  ) {
    this.minutosExpiracion = leerMinutosExpiracion(config);
  }

  async crear(datos: CrearOrdenDto): Promise<Orden> {
    const orden = await this.guardar(datos);
    try {
      await this.expiracionesService.programar(orden);
    } catch (error) {
      // La orden ya existe y es válida: la revisión periódica la expirará.
      this.logger.warn(
        `No se pudo programar la expiración de la orden ${orden.id}: ${codigoDeError(error)}`,
      );
    }
    return orden;
  }

  private async guardar(datos: CrearOrdenDto): Promise<Orden> {
    let pasos: PasoGuardado[] = [];
    const guardada = await this.dataSource.transaction(async (manager) => {
      const evento = await manager.findOne(Evento, {
        where: { id: datos.eventoId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!evento) {
        throw new NotFoundException(
          `No existe un evento con id ${datos.eventoId}`,
        );
      }

      if (evento.fecha.getTime() <= Date.now()) {
        throw new ConflictException('El evento ya pasó');
      }

      if (evento.boletosDisponibles < datos.cantidad) {
        throw new ConflictException(
          `No hay boletos suficientes: quedan ${evento.boletosDisponibles}`,
        );
      }

      const totalCentavos = evento.precioCentavos * datos.cantidad;

      await manager.update(Evento, evento.id, {
        boletosDisponibles: evento.boletosDisponibles - datos.cantidad,
      });

      const orden = manager.create(Orden, {
        eventoId: evento.id,
        nombreComprador: datos.nombreComprador,
        correoComprador: datos.correoComprador,
        cantidad: datos.cantidad,
        precioUnitarioCentavos: evento.precioCentavos,
        totalCentavos,
        estado: EstadoOrden.Pendiente,
        expiraEn: new Date(Date.now() + this.minutosExpiracion * 60_000),
        fallasCorreoSimuladas: 0,
      });
      const nueva = await manager.save(orden);
      pasos = await this.bitacora.anotar(manager, nueva.id, [
        { tipo: TipoPaso.OrdenApartada },
      ]);
      return nueva;
    });
    this.bitacora.publicar(pasos);
    return guardada;
  }

  /** Define cuántos intentos del correo de esta orden fallarán a propósito. */
  async simularFallasCorreo(
    id: string,
    cantidad: number,
  ): Promise<{ cantidad: number }> {
    const vigente = { id, estado: EstadoOrden.Pendiente };
    // La condición va en la consulta por si se paga o vence al mismo tiempo.
    const { affected } = await this.ordenesRepositorio.update(
      [
        { ...vigente, expiraEn: MoreThan(new Date()) },
        // Las órdenes anteriores a la expiración nunca vencen.
        { ...vigente, expiraEn: IsNull() },
      ],
      { fallasCorreoSimuladas: cantidad },
    );
    if (affected !== 1) {
      const { estado } = await this.buscarPorId(id);
      throw new ConflictException(
        estado === EstadoOrden.Pendiente
          ? 'La orden ya venció'
          : `La orden no está pendiente: está ${estado}`,
      );
    }
    return { cantidad };
  }

  async buscarPorId(id: string): Promise<Orden> {
    const orden = await this.ordenesRepositorio.findOneBy({ id });
    if (!orden) {
      throw new NotFoundException(`No existe una orden con id ${id}`);
    }
    return orden;
  }
}
