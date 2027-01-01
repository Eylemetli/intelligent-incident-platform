import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RemediationInternalGuard } from './remediation-internal.guard';

describe('RemediationInternalGuard', () => {
    const validKey = 'r'.repeat(32);
    const internalKey = 'i'.repeat(32);
    const jwtSecret = 'j'.repeat(32);

    const makeGuard = (env: Record<string, string | undefined> = {}) => {
        const config = {
            get: jest.fn((key: string) =>
                key in env
                    ? env[key]
                    : key === 'REMEDIATION_SERVICE_KEY'
                      ? validKey
                      : key === 'INTERNAL_SERVICE_KEY'
                        ? internalKey
                        : key === 'JWT_SECRET'
                          ? jwtSecret
                          : undefined,
            ),
        } as unknown as ConfigService;
        return new RemediationInternalGuard(config);
    };

    const makeCtx = (
        headers: Record<string, unknown> = { 'x-remediation-service-key': validKey },
        rawHeaders: string[] = ['X-Remediation-Service-Key', validKey],
    ) =>
        ({
            switchToHttp: () => ({
                getRequest: () => ({ headers, rawHeaders }),
            }),
        }) as any;

    it('1. allows correct dedicated service key', () => {
        expect(makeGuard().canActivate(makeCtx())).toBe(true);
    });

    it('2. rejects missing request header', () => {
        expect(() => makeGuard().canActivate(makeCtx({}, []))).toThrow(UnauthorizedException);
    });

    it('3. rejects empty request header', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': '' }))).toThrow(UnauthorizedException);
    });

    it('4. rejects whitespace-only request header', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': '   ' }))).toThrow(UnauthorizedException);
    });

    it('5. rejects incorrect key with matching byte length', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': 'x'.repeat(32) }))).toThrow(UnauthorizedException);
    });

    it('6. rejects incorrect key with different byte length', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': 'short' }))).toThrow(UnauthorizedException);
    });

    it('7. rejects array-valued header', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': [validKey] }))).toThrow(UnauthorizedException);
    });

    it('8. rejects comma-joined header', () => {
        expect(() => makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': `${validKey},${validKey}` }))).toThrow(UnauthorizedException);
    });

    it('9. rejects duplicate raw authentication headers', () => {
        expect(() =>
            makeGuard().canActivate(
                makeCtx(
                    { 'x-remediation-service-key': validKey },
                    ['X-Remediation-Service-Key', validKey, 'x-remediation-service-key', validKey],
                ),
            ),
        ).toThrow(UnauthorizedException);
    });

    it('10. rejects missing configured remediation key', () => {
        expect(() => makeGuard({ REMEDIATION_SERVICE_KEY: undefined }).canActivate(makeCtx())).toThrow(UnauthorizedException);
    });

    it('11. rejects empty configured remediation key', () => {
        expect(() => makeGuard({ REMEDIATION_SERVICE_KEY: '' }).canActivate(makeCtx())).toThrow(UnauthorizedException);
    });

    it('12. rejects configured key shorter than 32 characters', () => {
        const short = 'a'.repeat(31);
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: short }).canActivate(makeCtx({ 'x-remediation-service-key': short })),
        ).toThrow(UnauthorizedException);
    });

    it('13. rejects malformed configured key (control chars or whitespace)', () => {
        const bad = ` ${'a'.repeat(32)}`;
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: bad }).canActivate(makeCtx({ 'x-remediation-service-key': bad })),
        ).toThrow(UnauthorizedException);
    });

    it('14. rejects INTERNAL_SERVICE_KEY on remediation header', () => {
        expect(() =>
            makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': internalKey, 'x-service-key': internalKey })),
        ).toThrow(UnauthorizedException);
    });

    it('15. rejects identical remediation and internal service keys', () => {
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: internalKey }).canActivate(makeCtx({ 'x-remediation-service-key': internalKey })),
        ).toThrow(UnauthorizedException);
    });

    it('16. rejects identical remediation and JWT signing secrets', () => {
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: jwtSecret }).canActivate(makeCtx({ 'x-remediation-service-key': jwtSecret })),
        ).toThrow(UnauthorizedException);
    });

    it('17. rejects JWT bearer authentication alone', () => {
        expect(() => makeGuard().canActivate(makeCtx({ authorization: 'Bearer some.jwt.token' }, []))).toThrow(UnauthorizedException);
    });

    it('18. allows authentication even when REMEDIATION_ENABLED is false', () => {
        expect(makeGuard({ REMEDIATION_ENABLED: 'false' }).canActivate(makeCtx())).toBe(true);
    });

    it('19. does not expose secret values in error messages', () => {
        try {
            makeGuard().canActivate(makeCtx({ 'x-remediation-service-key': 'wrong-secret-value' }));
            throw new Error('Expected UnauthorizedException');
        } catch (err: any) {
            expect(err).toBeInstanceOf(UnauthorizedException);
            expect(err.message).not.toContain(validKey);
            expect(err.message).not.toContain('wrong-secret-value');
        }
    });

    it('20. rejects configured key containing control characters', () => {
        const ctrl = `${'a'.repeat(31)}\n`;
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: ctrl }).canActivate(makeCtx({ 'x-remediation-service-key': ctrl })),
        ).toThrow(UnauthorizedException);
    });

    it('21. rejects configured key containing commas', () => {
        const comma = `${'a'.repeat(16)},${'b'.repeat(16)}`;
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: comma }).canActivate(makeCtx({ 'x-remediation-service-key': comma })),
        ).toThrow(UnauthorizedException);
    });

    it('22. rejects configured key containing only whitespace', () => {
        const ws = ' '.repeat(32);
        expect(() =>
            makeGuard({ REMEDIATION_SERVICE_KEY: ws }).canActivate(makeCtx({ 'x-remediation-service-key': ws })),
        ).toThrow(UnauthorizedException);
    });

    it('23. rejects valid-length malformed configured key even with well-formed request header', () => {
        const bad = ` ${'a'.repeat(32)}`;
        expect(() => makeGuard({ REMEDIATION_SERVICE_KEY: bad }).canActivate(makeCtx())).toThrow(UnauthorizedException);
    });

    it('24. rejects INTERNAL_SERVICE_KEY supplied only through X-Service-Key', () => {
        expect(() =>
            makeGuard().canActivate(makeCtx({ 'x-service-key': internalKey }, ['X-Service-Key', internalKey])),
        ).toThrow(UnauthorizedException);
    });
});
