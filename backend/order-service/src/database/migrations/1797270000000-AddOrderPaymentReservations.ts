import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOrderPaymentReservations1797270000000
  implements MigrationInterface
{
  name = 'AddOrderPaymentReservations1797270000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."order_payment_reservations_state_enum" AS ENUM('reserved', 'paid', 'released')`,
    );

    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "UQ_orders_id_user_id" UNIQUE ("id", "user_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "order_payment_reservations" (
        "payment_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "state" "public"."order_payment_reservations_state_enum" NOT NULL DEFAULT 'reserved',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_payment_reservations_payment_id" PRIMARY KEY ("payment_id"),
        CONSTRAINT "UQ_order_payment_reservations_identity" UNIQUE ("payment_id", "order_id", "user_id"),
        CONSTRAINT "FK_order_payment_reservations_order_user" FOREIGN KEY ("order_id", "user_id") REFERENCES "orders"("id", "user_id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_order_payment_reservations_order_id" ON "order_payment_reservations" ("order_id")`,
    );

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_order_payment_reservations_one_reserved_per_order" ON "order_payment_reservations" ("order_id") WHERE "state" = 'reserved'`,
    );

    await queryRunner.query(
      `ALTER TABLE "orders" ADD "payment_reservation_id" uuid`,
    );

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_orders_payment_reservation_id" ON "orders" ("payment_reservation_id") WHERE "payment_reservation_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_active_reservation_owner" FOREIGN KEY ("payment_reservation_id", "id", "user_id") REFERENCES "order_payment_reservations"("payment_id", "order_id", "user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_active_reservation_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_orders_payment_reservation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "payment_reservation_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_order_payment_reservations_one_reserved_per_order"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_order_payment_reservations_order_id"`,
    );
    await queryRunner.query(`DROP TABLE "order_payment_reservations"`);
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "UQ_orders_id_user_id"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."order_payment_reservations_state_enum"`,
    );
  }
}
