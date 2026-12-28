import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Orden } from '../ordenes/orden.entity.js';

@Entity('boletos')
export class Boleto {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'orden_id', type: 'varchar', length: 36 })
  ordenId: string;

  @ManyToOne(() => Orden, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'orden_id' })
  orden: Orden;

  @Column({ type: 'varchar', length: 20, unique: true })
  codigo: string;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;
}
