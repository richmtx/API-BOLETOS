import { MigrationInterface, QueryRunner } from "typeorm";

export class CrearTablaEventos1798238753462 implements MigrationInterface {
    name = 'CrearTablaEventos1798238753462'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`eventos\` (\`id\` int NOT NULL AUTO_INCREMENT, \`nombre\` varchar(150) NOT NULL, \`descripcion\` text NOT NULL, \`lugar\` varchar(200) NOT NULL, \`fecha\` datetime NOT NULL, \`precio_centavos\` int UNSIGNED NOT NULL, \`boletos_disponibles\` int UNSIGNED NOT NULL, \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`actualizado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE \`eventos\``);
    }

}
