import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export enum ResultadoWebhook {
  Procesado = 'procesado',
  Rechazado = 'rechazado',
}

@Entity('webhook_eventos')
export class WebhookEvento {
  // Es el id del evento de Stripe (evt_...).
  @PrimaryColumn({ type: 'varchar', length: 255 })
  id: string;

  @Column({ type: 'varchar', length: 100 })
  tipo: string;

  @Column({ name: 'orden_id', type: 'varchar', length: 36, nullable: true })
  ordenId: string | null;

  @Column({ type: 'enum', enum: ResultadoWebhook })
  resultado: ResultadoWebhook;

  @Column({ type: 'varchar', length: 255, nullable: true })
  detalle: string | null;

  @CreateDateColumn({ name: 'recibido_en' })
  recibidoEn: Date;
}
