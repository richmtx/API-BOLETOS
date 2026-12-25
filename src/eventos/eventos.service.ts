import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CrearEventoDto } from './dto/crear-evento.dto.js';
import { Evento } from './evento.entity.js';

@Injectable()
export class EventosService {
  constructor(
    @InjectRepository(Evento)
    private readonly eventosRepositorio: Repository<Evento>,
  ) {}

  crear(datos: CrearEventoDto): Promise<Evento> {
    const evento = this.eventosRepositorio.create({
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      lugar: datos.lugar,
      fecha: new Date(datos.fecha),
      precioCentavos: datos.precioCentavos,
      boletosDisponibles: datos.boletosDisponibles,
    });
    return this.eventosRepositorio.save(evento);
  }

  listar(): Promise<Evento[]> {
    return this.eventosRepositorio.find({ order: { fecha: 'ASC' } });
  }

  async buscarPorId(id: number): Promise<Evento> {
    const evento = await this.eventosRepositorio.findOneBy({ id });
    if (!evento) {
      throw new NotFoundException(`No existe un evento con id ${id}`);
    }
    return evento;
  }
}
