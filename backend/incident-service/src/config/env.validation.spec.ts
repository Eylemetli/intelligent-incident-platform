import { envValidationSchema } from './env.validation';

describe('Incident Environment Validation', () => {
    const validEnv = {
        PORT: '3004',
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        DB_USERNAME: 'test_user',
        DB_PASSWORD: 'test_password',
        DB_DATABASE: 'test_db',
        JWT_SECRET: 'a'.repeat(32),
        INTERNAL_SERVICE_KEY: 'b'.repeat(32),
    };

    it('geçerli yapılandırmayı kabul etmeli', () => {
        const { error, value } = envValidationSchema.validate(validEnv);

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3004);
    });

    it.each([
        'DB_HOST',
        'DB_PORT',
        'DB_USERNAME',
        'DB_PASSWORD',
        'DB_DATABASE',
        'JWT_SECRET',
        'INTERNAL_SERVICE_KEY',
    ])('%s eksikse hata vermeli', (field) => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            [field]: undefined,
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual([field]);
    });

    it.each(['JWT_SECRET', 'INTERNAL_SERVICE_KEY'])(
        '%s kısa anahtarı reddetmeli',
        (field) => {
            const { error } = envValidationSchema.validate({
                ...validEnv,
                [field]: 'short',
            });

            expect(error).toBeDefined();
            expect(error?.details[0].path).toEqual([field]);
        },
    );

    it.each(['abc', '0', '-1', '65536', '3004.5'])(
        'geçersiz portu reddetmeli: %s',
        (port) => {
            const { error } = envValidationSchema.validate({
                ...validEnv,
                PORT: port,
            });

            expect(error).toBeDefined();
            expect(error?.details[0].path).toEqual(['PORT']);
        },
    );

    it('varsayılan portu kullanmalı', () => {
        const { error, value } = envValidationSchema.validate({
            ...validEnv,
            PORT: undefined,
        });

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3004);
    });

    it('diğer sistem değişkenlerine izin vermeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            CUSTOM_VARIABLE: 'test',
        });

        expect(error).toBeUndefined();
    });

    it('birden fazla hatayı birlikte döndürmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            JWT_SECRET: 'short',
            INTERNAL_SERVICE_KEY: undefined,
        });

        expect(error?.details.map((detail) => detail.path[0]))
            .toEqual(
                expect.arrayContaining([
                    'JWT_SECRET',
                    'INTERNAL_SERVICE_KEY',
                ]),
            );
    });

    it.each([
        ['missing', undefined],
        ['empty', ''],
        ['shorter than 32 chars', 'short'],
        ['malformed', ' bad\nkey '],
        ['identical to INTERNAL_SERVICE_KEY', validEnv.INTERNAL_SERVICE_KEY],
    ])(
        'allows incident-service startup when REMEDIATION_SERVICE_KEY is %s',
        (_label, val) => {
            const candidate: Record<string, unknown> = { ...validEnv };
            if (val !== undefined) {
                candidate.REMEDIATION_SERVICE_KEY = val;
            }
            const { error } = envValidationSchema.validate(candidate);
            expect(error).toBeUndefined();
        },
    );
});