import { MigrationInterface, QueryRunner } from "typeorm";

export class AgregarStripeSessionIdAOrdenes1798326367380 implements MigrationInterface {
    name = 'AgregarStripeSessionIdAOrdenes1798326367380'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD \`stripe_session_id\` varchar(255) NULL`);
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD UNIQUE INDEX \`IDX_ca00fdee39cb69d988b68231c0\` (\`stripe_session_id\`)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP INDEX \`IDX_ca00fdee39cb69d988b68231c0\``);
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP COLUMN \`stripe_session_id\``);
    }

}
