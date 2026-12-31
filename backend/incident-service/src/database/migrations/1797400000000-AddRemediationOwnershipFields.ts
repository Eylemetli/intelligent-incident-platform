import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRemediationOwnershipFields1797400000000
    implements MigrationInterface {
    name = 'AddRemediationOwnershipFields1797400000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "remediation_attempts"
            ADD COLUMN "claim_token_hash" character varying(64),
            ADD COLUMN "lease_expires_at" TIMESTAMP WITH TIME ZONE,
            ADD COLUMN "failure_code" character varying(64),
            ADD CONSTRAINT "chk_remediation_attempts_claim_token_hash_format"
                CHECK ("claim_token_hash" IS NULL OR "claim_token_hash" ~ '^[0-9a-f]{64}$')
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "remediation_attempts"
            DROP CONSTRAINT IF EXISTS "chk_remediation_attempts_claim_token_hash_format",
            DROP COLUMN IF EXISTS "failure_code",
            DROP COLUMN IF EXISTS "lease_expires_at",
            DROP COLUMN IF EXISTS "claim_token_hash"
        `);
    }
}
