import { Exclude } from 'class-transformer';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Evento } from '../eventos/evento.entity.js';

export enum EstadoOrden {
  Pendiente = 'pendiente',
  Pagada = 'pagada',
  Cancelada = 'cancelada',
}

@Entity('ordenes')
@Index(['estado', 'expiraEn'])
export class Orden {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'evento_id', type: 'int' })
  eventoId: number;

  @ManyToOne(() => Evento, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'evento_id' })
  evento: Evento;

  @Column({ name: 'nombre_comprador', type: 'varchar', length: 150 })
  nombreComprador: string;

  @Column({ name: 'correo_comprador', type: 'varchar', length: 254 })
  correoComprador: string;

  @Column({ type: 'int', unsigned: true })
  cantidad: number;

  @Column({ name: 'precio_unitario_centavos', type: 'int', unsigned: true })
  precioUnitarioCentavos: number;

  @Column({ name: 'total_centavos', type: 'int', unsigned: true })
  totalCentavos: number;

  @Column({
    type: 'enum',
    enum: EstadoOrden,
    default: EstadoOrden.Pendiente,
  })
  estado: EstadoOrden;

  @Exclude({ toPlainOnly: true })
  @Column({
    name: 'stripe_session_id',
    type: 'varchar',
    length: 255,
    nullable: true,
    unique: true,
  })
  stripeSessionId: string | null;

  @Exclude({ toPlainOnly: true })
  @Column({ name: 'correo_enviado_en', type: 'datetime', nullable: true })
  correoEnviadoEn: Date | null;

  // Null en las órdenes anteriores a esta columna: esas nunca se expiran.
  @Column({
    name: 'expira_en',
    type: 'datetime',
    precision: 3,
    nullable: true,
  })
  expiraEn: Date | null;

  // Cuántos intentos del correo fallan a propósito, para la demostración.
  @Column({
    name: 'fallas_correo_simuladas',
    type: 'tinyint',
    unsigned: true,
    default: 0,
  })
  fallasCorreoSimuladas: number;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;

  @UpdateDateColumn({ name: 'actualizado_en' })
  actualizadoEn: Date;
}
