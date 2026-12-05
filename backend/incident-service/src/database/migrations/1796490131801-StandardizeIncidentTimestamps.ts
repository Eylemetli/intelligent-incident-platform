import { MigrationInterface, QueryRunner } from "typeorm";

export class StandardizeIncidentTimestamps1796490131801 implements MigrationInterface {
    name = 'StandardizeIncidentTimestamps1796490131801'

    public async up(queryRunner: QueryRunner): Promise<void> {

        // UTC olarak saklanan tarihleri donustur.
        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "created_at"
        TYPE timestamptz
        USING "created_at" AT TIME ZONE 'UTC'
    `);

        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "updated_at"
        TYPE timestamptz
        USING "updated_at" AT TIME ZONE 'UTC'
    `);

        // Turkiye saatiyle saklanan cozum tarihlerini donustur.
        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "resolved_at"
        TYPE timestamptz
        USING "resolved_at" AT TIME ZONE 'Europe/Istanbul'
    `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {

        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "created_at"
        TYPE timestamp
        USING "created_at" AT TIME ZONE 'UTC'
    `);

        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "updated_at"
        TYPE timestamp
        USING "updated_at" AT TIME ZONE 'UTC'
    `);

        await queryRunner.query(`
        ALTER TABLE "incidents"
        ALTER COLUMN "resolved_at"
        TYPE timestamp
        USING "resolved_at" AT TIME ZONE 'Europe/Istanbul'
    `);
    }

}
