import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRemediationAttempts1797300000000
    implements MigrationInterface {
    name = 'CreateRemediationAttempts1797300000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TYPE "remediation_action_enum" AS ENUM ('deployment_restart')
        `);

        await queryRunner.query(`
            CREATE TYPE "remediation_status_enum" AS ENUM (
                'pending',
                'running',
                'verification_pending',
                'succeeded',
                'failed',
                'skipped'
            )
        `);

        await queryRunner.query(`
            CREATE TABLE "remediation_attempts" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "incident_id" uuid NOT NULL,
                "target_service" character varying(100) NOT NULL,
                "action" "remediation_action_enum" NOT NULL DEFAULT 'deployment_restart',
                "status" "remediation_status_enum" NOT NULL DEFAULT 'pending',
                "attempt_number" integer NOT NULL,
                "idempotency_key" character varying(200) NOT NULL,
                "failure_reason" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "started_at" TIMESTAMP WITH TIME ZONE,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                "restart_requested_at" TIMESTAMP WITH TIME ZONE,
                "verification_deadline_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "pk_remediation_attempts" PRIMARY KEY ("id"),
                CONSTRAINT "chk_remediation_attempts_attempt_positive" CHECK ("attempt_number" > 0),
                CONSTRAINT "fk_remediation_attempts_incident_id" FOREIGN KEY ("incident_id")
                    REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
            )
        `);

        await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_remediation_attempts_idempotency_key"
            ON "remediation_attempts" ("idempotency_key")
        `);

        await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_remediation_attempts_incident_attempt"
            ON "remediation_attempts" ("incident_id", "attempt_number")
        `);

        await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_remediation_attempts_active_target"
            ON "remediation_attempts" ("target_service")
            WHERE "status" IN ('pending', 'running', 'verification_pending')
        `);

        await queryRunner.query(`
            CREATE INDEX "idx_remediation_attempts_incident_created"
            ON "remediation_attempts" ("incident_id", "created_at")
        `);

        await queryRunner.query(`
            CREATE INDEX "idx_remediation_attempts_target_created"
            ON "remediation_attempts" ("target_service", "created_at")
        `);

        await queryRunner.query(`
            CREATE INDEX "idx_remediation_attempts_status_created"
            ON "remediation_attempts" ("status", "created_at")
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_remediation_attempts_status_created"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_remediation_attempts_target_created"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_remediation_attempts_incident_created"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "uq_remediation_attempts_active_target"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "uq_remediation_attempts_incident_attempt"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "uq_remediation_attempts_idempotency_key"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "remediation_attempts"`);
        await queryRunner.query(`DROP TYPE IF EXISTS "remediation_status_enum"`);
        await queryRunner.query(`DROP TYPE IF EXISTS "remediation_action_enum"`);
    }
}
