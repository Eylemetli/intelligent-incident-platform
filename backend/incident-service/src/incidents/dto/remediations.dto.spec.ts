import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
    assertEmptyClaimBody,
    AuthorizeRemediationDto,
    ClaimRemediationDto,
    ReportAcceptedDto,
    ReportAmbiguousDto,
    ReportFailedDto,
} from './remediations.dto';

describe('Remediation Request DTOs', () => {
    const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
    });

    const validUuid = '550e8400-e29b-41d4-a716-446655440001';
    const validToken = 'a'.repeat(64);

    describe('AuthorizeRemediationDto', () => {
        const validateAuth = (body: unknown) =>
            pipe.transform(body, { type: 'body', metatype: AuthorizeRemediationDto });

        it('accepts valid authorization request', async () => {
            const res = await validateAuth({
                incidentId: validUuid,
                targetService: 'order-service',
                action: 'deployment_restart',
                idempotencyKey: 'idem-key-1',
            });
            expect(res.targetService).toBe('order-service');
        });

        it('accepts valid idempotencyKey at 200-character boundary', async () => {
            const res = await validateAuth({
                incidentId: validUuid,
                targetService: 'order-service',
                action: 'deployment_restart',
                idempotencyKey: 'k'.repeat(200),
            });
            expect(res.idempotencyKey.length).toBe(200);
        });

        it.each([
            ['missing incidentId', { targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['invalid UUID', { incidentId: 'bad-uuid', targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['unsupported target', { incidentId: validUuid, targetService: 'unknown', action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['incident-service self-remediation', { incidentId: validUuid, targetService: 'incident-service', action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['unsupported action', { incidentId: validUuid, targetService: 'order-service', action: 'scale_up', idempotencyKey: 'k1' }],
            ['empty idempotencyKey', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: '' }],
            ['whitespace idempotencyKey', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: '   ' }],
            ['idempotencyKey > 200 chars', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k'.repeat(201) }],
            ['surrounding whitespace', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: ' k1 ' }],
            ['control chars', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1\n' }],
            ['caller-provided evidence', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1', evidence: {} }],
            ['caller-provided now', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1', now: '2027-01-01T00:00:00Z' }],
            ['missing idempotencyKey', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart' }],
            ['missing targetService', { incidentId: validUuid, action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['missing action', { incidentId: validUuid, targetService: 'order-service', idempotencyKey: 'k1' }],
            ['null incidentId', { incidentId: null, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1' }],
            ['numeric idempotencyKey', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 123 }],
            ['caller-provided attemptNumber', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1', attemptNumber: 1 }],
            ['caller-provided status', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1', status: 'pending' }],
            ['caller-provided claimTokenHash', { incidentId: validUuid, targetService: 'order-service', action: 'deployment_restart', idempotencyKey: 'k1', claimTokenHash: validToken }],
        ])('rejects %s', async (_label, payload) => {
            await expect(validateAuth(payload)).rejects.toThrow(BadRequestException);
        });
    });

    describe('ClaimRemediationDto & assertEmptyClaimBody', () => {
        it('accepts empty object and rejects unexpected properties or non-object bodies', async () => {
            await expect(
                pipe.transform({}, { type: 'body', metatype: ClaimRemediationDto }),
            ).resolves.toEqual({});
            expect(() => assertEmptyClaimBody({})).not.toThrow();
            expect(() => assertEmptyClaimBody(undefined)).not.toThrow();
            expect(() => assertEmptyClaimBody({ evidence: {} })).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody({ claimToken: validToken })).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody({ leaseExpiresAt: '2027-01-01T00:00:00Z' })).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody(null)).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody(123)).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody(true)).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody(['x'])).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody([])).toThrow(BadRequestException);
            expect(() => assertEmptyClaimBody('invalid')).toThrow(BadRequestException);
        });
    });

    describe('Outcome DTOs', () => {
        it('accepts valid accepted, failed, and ambiguous requests', async () => {
            await expect(
                pipe.transform({ claimToken: validToken }, { type: 'body', metatype: ReportAcceptedDto }),
            ).resolves.toEqual({ claimToken: validToken });

            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_FORBIDDEN' },
                    { type: 'body', metatype: ReportFailedDto },
                ),
            ).resolves.toEqual({ claimToken: validToken, failureCode: 'K8S_FORBIDDEN' });

            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_REQUEST_TIMEOUT' },
                    { type: 'body', metatype: ReportAmbiguousDto },
                ),
            ).resolves.toEqual({ claimToken: validToken, failureCode: 'K8S_REQUEST_TIMEOUT' });
        });

        it('rejects invalid claimToken formats without exposing token in error message', async () => {
            const secretish = 'BAD_SECRET_TOKEN_VALUE';
            try {
                await pipe.transform(
                    { claimToken: secretish },
                    { type: 'body', metatype: ReportAcceptedDto },
                );
                throw new Error('Expected BadRequestException');
            } catch (err: any) {
                expect(err).toBeInstanceOf(BadRequestException);
                const msg = JSON.stringify(err.getResponse());
                expect(msg).not.toContain(secretish);
            }
        });

        it('rejects cross-category failure codes and caller-provided failureReason', async () => {
            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_REQUEST_TIMEOUT' },
                    { type: 'body', metatype: ReportFailedDto },
                ),
            ).rejects.toThrow(BadRequestException);

            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_FORBIDDEN' },
                    { type: 'body', metatype: ReportAmbiguousDto },
                ),
            ).rejects.toThrow(BadRequestException);

            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_FORBIDDEN', failureReason: 'raw' },
                    { type: 'body', metatype: ReportFailedDto },
                ),
            ).rejects.toThrow(BadRequestException);

            await expect(
                pipe.transform(
                    { claimToken: validToken, failureCode: 'K8S_REQUEST_TIMEOUT', failureReason: 'raw' },
                    { type: 'body', metatype: ReportAmbiguousDto },
                ),
            ).rejects.toThrow(BadRequestException);
        });

        it.each([
            ['missing claimToken', {}],
            ['null claimToken', { claimToken: null }],
            ['numeric claimToken', { claimToken: 123 }],
            ['short claimToken', { claimToken: 'a'.repeat(63) }],
            ['long claimToken', { claimToken: 'a'.repeat(65) }],
            ['uppercase hex claimToken', { claimToken: 'A'.repeat(64) }],
            ['non-hex claimToken', { claimToken: 'z'.repeat(64) }],
            ['trailing newline claimToken', { claimToken: `${'a'.repeat(64)}\n` }],
        ])('rejects %s in ReportAcceptedDto', async (_label, payload) => {
            await expect(
                pipe.transform(payload, { type: 'body', metatype: ReportAcceptedDto }),
            ).rejects.toThrow(BadRequestException);
        });

        it('documents that global ValidationPipe includes unknown property names in error messages', async () => {
            const unknownProp = 'SENSITIVE_KEY_NAME';
            try {
                await pipe.transform(
                    { claimToken: validToken, [unknownProp]: 'x' },
                    { type: 'body', metatype: ReportAcceptedDto },
                );
                throw new Error('Expected BadRequestException');
            } catch (err: any) {
                expect(err).toBeInstanceOf(BadRequestException);
                expect(JSON.stringify(err.getResponse())).toContain(unknownProp);
            }
        });
    });
});
