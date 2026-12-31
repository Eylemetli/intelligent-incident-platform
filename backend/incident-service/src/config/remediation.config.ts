import { Logger } from '@nestjs/common';
import { registerAs } from '@nestjs/config';

export interface RemediationConfig {
    enabled: boolean;
    cooldownSeconds: number;
    maxAttemptsPerIncident: number;
    evidenceMaxAgeSeconds: number;
    claimLeaseSeconds: number;
    warnings: string[];
}

const DEFAULTS = {
    enabled: false,
    cooldownSeconds: 900,
    maxAttemptsPerIncident: 1,
    evidenceMaxAgeSeconds: 60,
    claimLeaseSeconds: 60,
} as const;

function parseStrictBoolean(
    raw: unknown,
    name: string,
    warnings: string[],
): { value: boolean; valid: boolean } {
    if (raw === undefined) {
        return { value: DEFAULTS.enabled, valid: true };
    }
    if (typeof raw === 'boolean') {
        return { value: raw, valid: true };
    }
    if (typeof raw === 'string') {
        const normalized = raw.trim().toLowerCase();
        if (normalized === 'true') {
            return { value: true, valid: true };
        }
        if (normalized === 'false') {
            return { value: false, valid: true };
        }
    }
    warnings.push(`${name} is invalid; remediation disabled (fail-closed).`);
    return { value: false, valid: false };
}

function parseBoundedInt(
    raw: unknown,
    name: string,
    defaultValue: number,
    min: number,
    max: number,
    warnings: string[],
): { value: number; valid: boolean } {
    if (raw === undefined) {
        return { value: defaultValue, valid: true };
    }
    const str = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
    if (!/^-?\d+$/.test(str)) {
        warnings.push(`${name} must be an integer between ${min} and ${max}; using default ${defaultValue}.`);
        return { value: defaultValue, valid: false };
    }
    const num = Number(str);
    if (!Number.isSafeInteger(num) || num < min || num > max) {
        warnings.push(`${name} must be between ${min} and ${max}; using default ${defaultValue}.`);
        return { value: defaultValue, valid: false };
    }
    return { value: num, valid: true };
}

export function parseRemediationConfig(
    env: Record<string, unknown> = process.env,
): RemediationConfig {
    const warnings: string[] = [];

    const enabledRes = parseStrictBoolean(env.REMEDIATION_ENABLED, 'REMEDIATION_ENABLED', warnings);
    const cooldownRes = parseBoundedInt(
        env.REMEDIATION_COOLDOWN_SECONDS,
        'REMEDIATION_COOLDOWN_SECONDS',
        DEFAULTS.cooldownSeconds,
        60,
        86400,
        warnings,
    );
    const maxAttemptsRes = parseBoundedInt(
        env.REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT,
        'REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT',
        DEFAULTS.maxAttemptsPerIncident,
        1,
        5,
        warnings,
    );
    const evidenceRes = parseBoundedInt(
        env.REMEDIATION_EVIDENCE_MAX_AGE_SECONDS,
        'REMEDIATION_EVIDENCE_MAX_AGE_SECONDS',
        DEFAULTS.evidenceMaxAgeSeconds,
        1,
        60,
        warnings,
    );
    const leaseRes = parseBoundedInt(
        env.REMEDIATION_CLAIM_LEASE_SECONDS,
        'REMEDIATION_CLAIM_LEASE_SECONDS',
        DEFAULTS.claimLeaseSeconds,
        30,
        300,
        warnings,
    );

    const allValid =
        enabledRes.valid &&
        cooldownRes.valid &&
        maxAttemptsRes.valid &&
        evidenceRes.valid &&
        leaseRes.valid;

    return {
        enabled: allValid ? enabledRes.value : false,
        cooldownSeconds: cooldownRes.value,
        maxAttemptsPerIncident: maxAttemptsRes.value,
        evidenceMaxAgeSeconds: evidenceRes.value,
        claimLeaseSeconds: leaseRes.value,
        warnings,
    };
}

export const remediationConfig = registerAs('remediation', (): RemediationConfig => {
    const cfg = parseRemediationConfig(process.env);
    if (cfg.warnings.length > 0) {
        const logger = new Logger('RemediationConfig');
        for (const warning of cfg.warnings) {
            logger.warn(warning);
        }
    }
    return cfg;
});
