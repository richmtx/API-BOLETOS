import { MigrationInterface, QueryRunner } from "typeorm";

export class CrearTablaBoletos1798424485565 implements MigrationInterface {
    name = 'CrearTablaBoletos1798424485565'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`boletos\` (\`id\` varchar(36) NOT NULL, \`orden_id\` varchar(36) NOT NULL, \`codigo\` varchar(20) NOT NULL, \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_ead0970fe0ae50c19bceec66ec\` (\`codigo\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD \`correo_enviado_en\` datetime NULL`);
        await queryRunner.query(`ALTER TABLE \`boletos\` ADD CONSTRAINT \`FK_765bb98619e15190f3ab6a2ac29\` FOREIGN KEY (\`orden_id\`) REFERENCES \`ordenes\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`boletos\` DROP FOREIGN KEY \`FK_765bb98619e15190f3ab6a2ac29\``);
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP COLUMN \`correo_enviado_en\``);
        await queryRunner.query(`DROP INDEX \`IDX_ead0970fe0ae50c19bceec66ec\` ON \`boletos\``);
        await queryRunner.query(`DROP TABLE \`boletos\``);
    }

}
