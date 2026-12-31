import { getMetadataArgsStorage } from 'typeorm';
import {
    RemediationAction,
    RemediationAttempt,
    RemediationStatus,
} from './remediation-attempt.entity';
import { CreateRemediationAttempts1797300000000 } from '../../database/migrations/1797300000000-CreateRemediationAttempts';
import { AddRemediationOwnershipFields1797400000000 } from '../../database/migrations/1797400000000-AddRemediationOwnershipFields';
import dataSource from '../../database/data-source';

describe('RemediationAttempt Entity & Migration', () => {
    it('defines expected RemediationStatus values', () => {
        expect(Object.values(RemediationStatus)).toEqual([
            'pending',
            'running',
            'verification_pending',
            'succeeded',
            'failed',
            'skipped',
        ]);
    });

    it('defines expected RemediationAction values', () => {
        expect(Object.values(RemediationAction)).toEqual(['deployment_restart']);
    });

    it('registers remediation_attempts table and expected columns', () => {
        const storage = getMetadataArgsStorage();
        const table = storage.tables.find((t) => t.target === RemediationAttempt);
        expect(table?.name).toBe('remediation_attempts');

        const cols = storage.columns
            .filter((c) => c.target === RemediationAttempt)
            .map((c) => c.propertyName);
        expect(cols).toEqual(
            expect.arrayContaining([
                'id',
                'incidentId',
                'targetService',
                'action',
                'status',
                'attemptNumber',
                'idempotencyKey',
                'failureReason',
                'createdAt',
                'updatedAt',
                'startedAt',
                'completedAt',
                'restartRequestedAt',
                'verificationDeadlineAt',
                'claimTokenHash',
                'leaseExpiresAt',
                'failureCode',
            ]),
        );

        const claimCol = storage.columns.find(
            (c) => c.target === RemediationAttempt && c.propertyName === 'claimTokenHash',
        );
        expect(claimCol?.options.select).toBe(false);
        expect(claimCol?.options.length).toBe(64);
        expect(claimCol?.options.nullable).toBe(true);

        const hashCheck = storage.checks.find(
            (c) => c.target === RemediationAttempt && c.name === 'chk_remediation_attempts_claim_token_hash_format',
        );
        expect(hashCheck).toBeDefined();

        expect(dataSource.options.entities).toContain(RemediationAttempt);
    });

    it('executes up and down migration queries in expected order', async () => {
        const queries: string[] = [];
        const runner = {
            query: jest.fn(async (sql: string) => {
                queries.push(sql);
            }),
        } as any;

        const migration = new CreateRemediationAttempts1797300000000();
        await migration.up(runner);
        expect(queries.some((q) => q.includes('CREATE TABLE "remediation_attempts"'))).toBe(true);
        expect(queries.some((q) => q.includes('uq_remediation_attempts_active_target'))).toBe(true);

        queries.length = 0;
        await migration.down(runner);
        expect(queries.some((q) => q.includes('DROP TABLE IF EXISTS "remediation_attempts"'))).toBe(true);

        queries.length = 0;
        const addMig = new AddRemediationOwnershipFields1797400000000();
        await addMig.up(runner);
        expect(queries[0]).toContain('ADD COLUMN "claim_token_hash" character varying(64)');
        expect(queries[0]).toContain('ADD COLUMN "lease_expires_at" TIMESTAMP WITH TIME ZONE');
        expect(queries[0]).toContain('ADD COLUMN "failure_code" character varying(64)');

        expect(queries[0]).toContain('chk_remediation_attempts_claim_token_hash_format');

        queries.length = 0;
        await addMig.down(runner);
        expect(queries[0]).toContain('DROP CONSTRAINT IF EXISTS "chk_remediation_attempts_claim_token_hash_format"');
        expect(queries[0]).toContain('DROP COLUMN IF EXISTS "claim_token_hash"');
    });
});
