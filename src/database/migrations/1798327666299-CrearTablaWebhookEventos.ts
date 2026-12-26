import { MigrationInterface, QueryRunner } from "typeorm";

export class CrearTablaWebhookEventos1798327666299 implements MigrationInterface {
    name = 'CrearTablaWebhookEventos1798327666299'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`webhook_eventos\` (\`id\` varchar(255) NOT NULL, \`tipo\` varchar(100) NOT NULL, \`orden_id\` varchar(36) NULL, \`resultado\` enum ('procesado', 'rechazado') NOT NULL, \`detalle\` varchar(255) NULL, \`recibido_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE \`webhook_eventos\``);
    }

}
