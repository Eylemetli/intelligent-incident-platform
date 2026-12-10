import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateNotificationDeliveries1796584055479 implements MigrationInterface {
    name = 'CreateNotificationDeliveries1796584055479'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."notification_deliveries_event_type_enum" AS ENUM('opened', 'resolved')`);
        await queryRunner.query(`CREATE TYPE "public"."notification_deliveries_channel_enum" AS ENUM('email', 'telegram')`);
        await queryRunner.query(`CREATE TYPE "public"."notification_deliveries_status_enum" AS ENUM('pending', 'processing', 'sent', 'failed')`);
        await queryRunner.query(`CREATE TABLE "notification_deliveries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "incident_id" uuid NOT NULL, "event_type" "public"."notification_deliveries_event_type_enum" NOT NULL, "channel" "public"."notification_deliveries_channel_enum" NOT NULL, "status" "public"."notification_deliveries_status_enum" NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT '0', "last_error" text, "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "locked_at" TIMESTAMP WITH TIME ZONE, "locked_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "sent_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_81daeff81f237bd384f7cfc4a4c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "idx_notification_status_next_attempt" ON "notification_deliveries"  ("status", "next_attempt_at") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_notification_incident_event_channel" ON "notification_deliveries"  ("incident_id", "event_type", "channel") `);
        await queryRunner.query(`ALTER TABLE "notification_deliveries" ADD CONSTRAINT "FK_3f76a154e73e8ab45a351bd971e" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "notification_deliveries" DROP CONSTRAINT "FK_3f76a154e73e8ab45a351bd971e"`);
        await queryRunner.query(`DROP INDEX "public"."uq_notification_incident_event_channel"`);
        await queryRunner.query(`DROP INDEX "public"."idx_notification_status_next_attempt"`);
        await queryRunner.query(`DROP TABLE "notification_deliveries"`);
        await queryRunner.query(`DROP TYPE "public"."notification_deliveries_status_enum"`);
        await queryRunner.query(`DROP TYPE "public"."notification_deliveries_channel_enum"`);
        await queryRunner.query(`DROP TYPE "public"."notification_deliveries_event_type_enum"`);
    }

}
