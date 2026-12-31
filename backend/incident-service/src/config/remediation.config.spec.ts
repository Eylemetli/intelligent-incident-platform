import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { parseRemediationConfig, remediationConfig } from './remediation.config';

describe('parseRemediationConfig', () => {
    it('uses safe defaults when all variables are missing', () => {
        const cfg = parseRemediationConfig({});
        expect(cfg).toEqual({
            enabled: false,
            cooldownSeconds: 900,
            maxAttemptsPerIncident: 1,
            evidenceMaxAgeSeconds: 60,
            claimLeaseSeconds: 60,
            warnings: [],
        });
    });

    it('keeps remediation disabled when REMEDIATION_ENABLED is "false"', () => {
        const cfg = parseRemediationConfig({ REMEDIATION_ENABLED: 'false' });
        expect(cfg.enabled).toBe(false);
        expect(cfg.warnings).toEqual([]);
    });

    it('enables remediation only when REMEDIATION_ENABLED is "true" and all values are valid', () => {
        const cfg = parseRemediationConfig({
            REMEDIATION_ENABLED: 'true',
            REMEDIATION_COOLDOWN_SECONDS: '300',
            REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT: '2',
            REMEDIATION_EVIDENCE_MAX_AGE_SECONDS: '30',
            REMEDIATION_CLAIM_LEASE_SECONDS: '90',
        });
        expect(cfg.enabled).toBe(true);
        expect(cfg.cooldownSeconds).toBe(300);
        expect(cfg.maxAttemptsPerIncident).toBe(2);
        expect(cfg.evidenceMaxAgeSeconds).toBe(30);
        expect(cfg.claimLeaseSeconds).toBe(90);
        expect(cfg.warnings).toEqual([]);
    });

    it.each(['yes', '1', 'TRUE_INVALID', ''])(
        'rejects invalid boolean "%s" and fails closed',
        (val) => {
            const cfg = parseRemediationConfig({ REMEDIATION_ENABLED: val });
            expect(cfg.enabled).toBe(false);
            expect(cfg.warnings.length).toBeGreaterThan(0);
        },
    );

    it.each(['-10', '90.5', 'abc', '59', '86401'])(
        'rejects invalid REMEDIATION_COOLDOWN_SECONDS "%s" and falls back to default 900',
        (val) => {
            const cfg = parseRemediationConfig({
                REMEDIATION_ENABLED: 'true',
                REMEDIATION_COOLDOWN_SECONDS: val,
            });
            expect(cfg.enabled).toBe(false);
            expect(cfg.cooldownSeconds).toBe(900);
            expect(cfg.warnings.length).toBeGreaterThan(0);
        },
    );

    it.each(['0', '-1', '6', '1.5'])(
        'rejects invalid REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT "%s" and fails closed',
        (val) => {
            const cfg = parseRemediationConfig({
                REMEDIATION_ENABLED: 'true',
                REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT: val,
            });
            expect(cfg.enabled).toBe(false);
            expect(cfg.maxAttemptsPerIncident).toBe(1);
        },
    );

    it.each(['0', '61', '10.2'])(
        'rejects invalid REMEDIATION_EVIDENCE_MAX_AGE_SECONDS "%s" and fails closed',
        (val) => {
            const cfg = parseRemediationConfig({
                REMEDIATION_ENABLED: 'true',
                REMEDIATION_EVIDENCE_MAX_AGE_SECONDS: val,
            });
            expect(cfg.enabled).toBe(false);
            expect(cfg.evidenceMaxAgeSeconds).toBe(60);
        },
    );

    it.each(['29', '301', '45.5'])(
        'rejects invalid REMEDIATION_CLAIM_LEASE_SECONDS "%s" and fails closed',
        (val) => {
            const cfg = parseRemediationConfig({
                REMEDIATION_ENABLED: 'true',
                REMEDIATION_CLAIM_LEASE_SECONDS: val,
            });
            expect(cfg.enabled).toBe(false);
            expect(cfg.claimLeaseSeconds).toBe(60);
        },
    );

    it('registers remediationConfig via NestJS ConfigModule and emits sanitized warnings', async () => {
        const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        const prev = process.env.REMEDIATION_ENABLED;
        process.env.REMEDIATION_ENABLED = 'invalid_bool';
        try {
            const mod = await Test.createTestingModule({
                imports: [ConfigModule.forRoot({ load: [remediationConfig], ignoreEnvFile: true })],
            }).compile();
            const injected = mod.get(remediationConfig.KEY);
            expect(injected.enabled).toBe(false);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('REMEDIATION_ENABLED is invalid'));
            await mod.close();
        } finally {
            warnSpy.mockRestore();
            if (prev === undefined) delete process.env.REMEDIATION_ENABLED;
            else process.env.REMEDIATION_ENABLED = prev;
        }
    });
});
