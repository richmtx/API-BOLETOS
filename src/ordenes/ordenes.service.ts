import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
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

  private guardar(datos: CrearOrdenDto): Promise<Orden> {
    return this.dataSource.transaction(async (manager) => {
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
      });
      return manager.save(orden);
    });
  }

  async buscarPorId(id: string): Promise<Orden> {
    const orden = await this.ordenesRepositorio.findOneBy({ id });
    if (!orden) {
      throw new NotFoundException(`No existe una orden con id ${id}`);
    }
    return orden;
  }
}
