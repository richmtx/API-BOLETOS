import { MigrationInterface, QueryRunner } from "typeorm";

export class CrearTablaOrdenes1798239990768 implements MigrationInterface {
    name = 'CrearTablaOrdenes1798239990768'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`ordenes\` (\`id\` varchar(36) NOT NULL, \`evento_id\` int NOT NULL, \`nombre_comprador\` varchar(150) NOT NULL, \`correo_comprador\` varchar(254) NOT NULL, \`cantidad\` int UNSIGNED NOT NULL, \`precio_unitario_centavos\` int UNSIGNED NOT NULL, \`total_centavos\` int UNSIGNED NOT NULL, \`estado\` enum ('pendiente', 'pagada', 'cancelada') NOT NULL DEFAULT 'pendiente', \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`actualizado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD CONSTRAINT \`FK_d52c81974caddb678176e12da92\` FOREIGN KEY (\`evento_id\`) REFERENCES \`eventos\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP FOREIGN KEY \`FK_d52c81974caddb678176e12da92\``);
        await queryRunner.query(`DROP TABLE \`ordenes\``);
    }

}
