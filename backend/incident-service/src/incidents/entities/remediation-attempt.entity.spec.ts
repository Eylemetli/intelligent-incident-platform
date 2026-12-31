import { getMetadataArgsStorage } from 'typeorm';
import {
    RemediationAction,
    RemediationAttempt,
    RemediationStatus,
} from './remediation-attempt.entity';
import { CreateRemediationAttempts1797300000000 } from '../../database/migrations/1797300000000-CreateRemediationAttempts';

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
            ]),
        );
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
    });
});
