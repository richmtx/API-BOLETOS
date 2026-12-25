import {
    Column,
    CreateDateColumn,
    Entity,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';

@Entity('eventos')
export class Evento {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ type: 'varchar', length: 150 })
    nombre: string;

    @Column({ type: 'text' })
    descripcion: string;

    @Column({ type: 'varchar', length: 200 })
    lugar: string;

    @Column({ type: 'datetime' })
    fecha: Date;

    @Column({ name: 'precio_centavos', type: 'int', unsigned: true })
    precioCentavos: number;

    @Column({ name: 'boletos_disponibles', type: 'int', unsigned: true })
    boletosDisponibles: number;

    @CreateDateColumn({ name: 'creado_en' })
    creadoEn: Date;

    @UpdateDateColumn({ name: 'actualizado_en' })
    actualizadoEn: Date;
}