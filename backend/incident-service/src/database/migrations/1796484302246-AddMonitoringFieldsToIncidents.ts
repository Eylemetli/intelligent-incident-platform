import { MigrationInterface, QueryRunner } from "typeorm";

export class AddMonitoringFieldsToIncidents1796484302246 implements MigrationInterface {
    name = 'AddMonitoringFieldsToIncidents1796484302246'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."incidents_source_enum" AS ENUM('manual', 'application', 'monitoring')`);
        await queryRunner.query(`ALTER TABLE "incidents" ADD "source" "public"."incidents_source_enum" NOT NULL DEFAULT 'manual'`);
        await queryRunner.query(`ALTER TABLE "incidents" ADD "alert_name" character varying(100)`);
        await queryRunner.query(`ALTER TABLE "incidents" ADD "alert_fingerprint" character varying(128)`);
        await queryRunner.query(`ALTER TABLE "incidents" ADD "alert_starts_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_incidents_alert_occurrence" ON "incidents"  ("alert_fingerprint", "alert_starts_at") WHERE "alert_fingerprint" IS NOT NULL AND "alert_starts_at" IS NOT NULL`);
        // Outbox kaynakli eski incident kayitlarini siniflandir.
        await queryRunner.query(`
            UPDATE "incidents"
            SET "source" = 'application'
            WHERE "event_id" IS NOT NULL
`       );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."uq_incidents_alert_occurrence"`);
        await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN "alert_starts_at"`);
        await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN "alert_fingerprint"`);
        await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN "alert_name"`);
        await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN "source"`);
        await queryRunner.query(`DROP TYPE "public"."incidents_source_enum"`);
    }

}
