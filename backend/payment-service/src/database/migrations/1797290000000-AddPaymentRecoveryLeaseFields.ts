import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentRecoveryLeaseFields1797290000000
  implements MigrationInterface
{
  name = 'AddPaymentRecoveryLeaseFields1797290000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "recovery_attempts" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "recovery_next_attempt_at" TIMESTAMPTZ`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "recovery_locked_at" TIMESTAMPTZ`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "recovery_locked_by" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "recovery_last_error" character varying(500)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "recovery_last_error"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "recovery_locked_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "recovery_locked_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "recovery_next_attempt_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "recovery_attempts"`,
    );
  }
}
