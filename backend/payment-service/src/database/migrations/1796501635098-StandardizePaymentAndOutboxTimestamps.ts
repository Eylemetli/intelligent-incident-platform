import { MigrationInterface, QueryRunner } from 'typeorm';

export class StandardizePaymentAndOutboxTimestamps1796501635098
    implements MigrationInterface {
    name = 'StandardizePaymentAndOutboxTimestamps1796501635098';

    public async up(queryRunner: QueryRunner): Promise<void> {
        // PostgreSQL DEFAULT now() / CURRENT_TIMESTAMP tarafından Etc/UTC ile yazılan alanlar.
        await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "created_at"
            TYPE timestamptz
            USING "created_at" AT TIME ZONE 'UTC'
        `);

        await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "updated_at"
            TYPE timestamptz
            USING "updated_at" AT TIME ZONE 'UTC'
        `);

        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "created_at"
            TYPE timestamptz
            USING "created_at" AT TIME ZONE 'UTC'
        `);

        // Node.js (Europe/Istanbul) tarafından JS Date ile yazılan alanlar.
        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "sent_at"
            TYPE timestamptz
            USING "sent_at" AT TIME ZONE 'Europe/Istanbul'
        `);

        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "locked_at"
            TYPE timestamptz
            USING "locked_at" AT TIME ZONE 'Europe/Istanbul'
        `);

        // İlk iki tarihi geçmiş kayıt (2026-11-06) 2026-11-07'de PostgreSQL UTC (mikrosaniye hassasiyetli)
        // tarafından güncellenmiştir; sonraki kayıtlar ise Node.js (Europe/Istanbul, ms hassasiyetli) kaynaklıdır.
        await queryRunner.query(`
    ALTER TABLE "outbox_events"
    ALTER COLUMN "next_attempt_at"
    TYPE timestamptz
    USING CASE
        WHEN "id" IN (
            'ad710df2-2676-4bf0-93b3-e7829cf7ac84',
            '063dc2d3-92fa-4100-8520-36ff73ffe26e'
        )
            THEN "next_attempt_at" AT TIME ZONE 'UTC'
        ELSE "next_attempt_at" AT TIME ZONE 'Europe/Istanbul'
    END
`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Not: Karışık zaman kaynaklarından (PostgreSQL UTC + Node.js Europe/Istanbul) gelen veriler
        // timestamptz üzerinde tekilleştiği için, özellikle migration sonrası yeni kayıtlar eklendiyse
        // timestamp without time zone tipine kayıpsız geri dönüş garanti edilemez.
        await queryRunner.query(`
    ALTER TABLE "outbox_events"
    ALTER COLUMN "next_attempt_at"
    TYPE timestamp
    USING CASE
        WHEN "id" IN (
            'ad710df2-2676-4bf0-93b3-e7829cf7ac84',
            '063dc2d3-92fa-4100-8520-36ff73ffe26e'
        )
            THEN "next_attempt_at" AT TIME ZONE 'UTC'
        ELSE "next_attempt_at" AT TIME ZONE 'Europe/Istanbul'
    END
`);

        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "locked_at"
            TYPE timestamp
            USING "locked_at" AT TIME ZONE 'Europe/Istanbul'
        `);

        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "sent_at"
            TYPE timestamp
            USING "sent_at" AT TIME ZONE 'Europe/Istanbul'
        `);

        await queryRunner.query(`
            ALTER TABLE "outbox_events"
            ALTER COLUMN "created_at"
            TYPE timestamp
            USING "created_at" AT TIME ZONE 'UTC'
        `);

        await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "updated_at"
            TYPE timestamp
            USING "updated_at" AT TIME ZONE 'UTC'
        `);

        await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "created_at"
            TYPE timestamp
            USING "created_at" AT TIME ZONE 'UTC'
        `);
    }
}

