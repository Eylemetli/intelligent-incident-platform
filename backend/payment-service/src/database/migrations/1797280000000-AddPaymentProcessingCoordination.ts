import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentProcessingCoordination1797280000000
  implements MigrationInterface
{
  name = 'AddPaymentProcessingCoordination1797280000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."payments_processing_state_enum" AS ENUM('none', 'reserving', 'reserved', 'completed', 'abandoned')`,
    );

    await queryRunner.query(
      `ALTER TABLE "payments" ADD "processing_state" "public"."payments_processing_state_enum" NOT NULL DEFAULT 'none'`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "processing_result" character varying(20)`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD "processing_failure_reason" character varying(500)`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_payments_processing_recovery" ON "payments" ("status", "processing_state")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_payments_processing_recovery"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "processing_failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "processing_result"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP COLUMN "processing_state"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."payments_processing_state_enum"`,
    );
  }
}
