import { MigrationInterface, QueryRunner } from "typeorm";

export class AgregarExpiraEnAOrdenes1798426002462 implements MigrationInterface {
    name = 'AgregarExpiraEnAOrdenes1798426002462'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`ordenes\` ADD \`expira_en\` datetime(3) NULL`);
        await queryRunner.query(`CREATE INDEX \`IDX_f55c44b15ccb80faadb2e48428\` ON \`ordenes\` (\`estado\`, \`expira_en\`)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX \`IDX_f55c44b15ccb80faadb2e48428\` ON \`ordenes\``);
        await queryRunner.query(`ALTER TABLE \`ordenes\` DROP COLUMN \`expira_en\``);
    }

}
