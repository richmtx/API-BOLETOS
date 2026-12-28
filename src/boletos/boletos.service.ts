import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EstadoOrden, Orden } from '../ordenes/orden.entity.js';
import { Boleto } from './boleto.entity.js';
import { BoletoNumerado, listarBoletos } from './listar-boletos.js';

@Injectable()
export class BoletosService {
  constructor(
    @InjectRepository(Orden)
    private readonly ordenesRepositorio: Repository<Orden>,
    @InjectRepository(Boleto)
    private readonly boletosRepositorio: Repository<Boleto>,
  ) {}

  /** Las órdenes pagadas antes de que existieran los boletos dan una lista vacía. */
  async listar(ordenId: string): Promise<BoletoNumerado[]> {
    const orden = await this.ordenesRepositorio.findOneBy({ id: ordenId });
    if (!orden) {
      throw new NotFoundException(`No existe una orden con id ${ordenId}`);
    }
    if (orden.estado !== EstadoOrden.Pagada) {
      throw new ConflictException(
        `La orden no está pagada: está ${orden.estado}`,
      );
    }
    return listarBoletos(this.boletosRepositorio, ordenId);
  }
}
