import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Evento } from '../eventos/evento.entity.js';
import { CrearOrdenDto } from './dto/crear-orden.dto.js';
import { EstadoOrden, Orden } from './orden.entity.js';

@Injectable()
export class OrdenesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
  ) {}

  crear(datos: CrearOrdenDto): Promise<Orden> {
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
