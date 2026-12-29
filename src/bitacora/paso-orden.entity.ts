import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Orden } from '../ordenes/orden.entity.js';

export enum TipoPaso {
  OrdenApartada = 'orden_apartada',
  SesionPagoCreada = 'sesion_pago_creada',
  AvisoRecibido = 'aviso_recibido',
  PagoConfirmado = 'pago_confirmado',
  BoletosGenerados = 'boletos_generados',
  CorreoEncolado = 'correo_encolado',
  CorreoFallido = 'correo_fallido',
  CorreoEnviado = 'correo_enviado',
  OrdenExpirada = 'orden_expirada',
}

export const LARGO_CODIGO_ERROR = 60;

/** Sin nombres, correos, códigos de boleto ni ids de Stripe: esto es público. */
@Entity('bitacora_ordenes')
@Index(['ordenId', 'id'])
export class PasoOrden {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'orden_id', type: 'varchar', length: 36 })
  ordenId: string;

  @ManyToOne(() => Orden, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'orden_id' })
  orden: Orden;

  @Column({ type: 'enum', enum: TipoPaso })
  tipo: TipoPaso;

  @Column({ type: 'int', unsigned: true, nullable: true })
  intento: number | null;

  @Column({
    name: 'intentos_totales',
    type: 'int',
    unsigned: true,
    nullable: true,
  })
  intentosTotales: number | null;

  // Null si no es una falla o si ya no quedan intentos.
  @Column({
    name: 'proximo_intento_en',
    type: 'datetime',
    precision: 3,
    nullable: true,
  })
  proximoIntentoEn: Date | null;

  @Column({
    name: 'codigo_error',
    type: 'varchar',
    length: LARGO_CODIGO_ERROR,
    nullable: true,
  })
  codigoError: string | null;

  @Column({ type: 'boolean' })
  simulado: boolean;

  // La pone la API, para transmitir la misma hora que se guarda.
  @Column({ name: 'creado_en', type: 'datetime', precision: 3 })
  creadoEn: Date;
}
