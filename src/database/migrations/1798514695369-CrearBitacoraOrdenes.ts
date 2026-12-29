import { MigrationInterface, QueryRunner } from "typeorm";

export class CrearBitacoraOrdenes1798514695369 implements MigrationInterface {
    name = 'CrearBitacoraOrdenes1798514695369'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`bitacora_ordenes\` (\`id\` int NOT NULL AUTO_INCREMENT, \`orden_id\` varchar(36) NOT NULL, \`tipo\` enum ('orden_apartada', 'sesion_pago_creada', 'aviso_recibido', 'pago_confirmado', 'boletos_generados', 'correo_encolado', 'correo_fallido', 'correo_enviado', 'orden_expirada') NOT NULL, \`intento\` int UNSIGNED NULL, \`intentos_totales\` int UNSIGNED NULL, \`proximo_intento_en\` datetime(3) NULL, \`codigo_error\` varchar(60) NULL, \`simulado\` tinyint NOT NULL, \`creado_en\` datetime(3) NOT NULL, INDEX \`IDX_1d18cf9af9e5d5d63d69f61810\` (\`orden_id\`, \`id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD \`fallas_correo_simuladas\` tinyint UNSIGNED NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE \`bitacora_ordenes\` ADD CONSTRAINT \`FK_b30b6864e84da2e55821c297bed\` FOREIGN KEY (\`orden_id\`) REFERENCES \`ordenes\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`bitacora_ordenes\` DROP FOREIGN KEY \`FK_b30b6864e84da2e55821c297bed\``);
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP COLUMN \`fallas_correo_simuladas\``);
        await queryRunner.query(`DROP INDEX \`IDX_1d18cf9af9e5d5d63d69f61810\` ON \`bitacora_ordenes\``);
        await queryRunner.query(`DROP TABLE \`bitacora_ordenes\``);
    }

}
