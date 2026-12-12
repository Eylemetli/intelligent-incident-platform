import { envValidationSchema } from './env.validation';

describe('Payment Environment Validation', () => {
    const validEnv = {
        PORT: '3003',
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        DB_USERNAME: 'test_user',
        DB_PASSWORD: 'test_password',
        DB_DATABASE: 'test_db',
        JWT_SECRET: 'a'.repeat(32),
        ORDER_SERVICE_URL: 'http://localhost:3002',
        INCIDENT_SERVICE_URL: 'http://localhost:3004',
        INTERNAL_SERVICE_KEY: 'b'.repeat(32),
    };

    it('geçerli yapılandırmayı kabul etmeli', () => {
        const { error, value } = envValidationSchema.validate(validEnv);

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3003);
    });

    it.each([
        'DB_HOST',
        'DB_PORT',
        'DB_USERNAME',
        'DB_PASSWORD',
        'DB_DATABASE',
        'JWT_SECRET',
        'ORDER_SERVICE_URL',
        'INCIDENT_SERVICE_URL',
        'INTERNAL_SERVICE_KEY',
    ])('%s eksikse hata vermeli', (field) => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            [field]: undefined,
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual([field]);
    });

    // Geçersiz servis adreslerini engelle
    it.each([
        ['ORDER_SERVICE_URL', 'invalid-url'],
        ['ORDER_SERVICE_URL', 'ftp://localhost:3002'],
        ['INCIDENT_SERVICE_URL', 'invalid-url'],
        ['INCIDENT_SERVICE_URL', 'ftp://localhost:3004'],
    ])('%s geçersiz adresi reddetmeli: %s', (field, url) => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            [field]: url,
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

    it('geçersiz portu reddetmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            PORT: '65536',
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual(['PORT']);
    });

    it('varsayılan portu kullanmalı', () => {
        const { error, value } = envValidationSchema.validate({
            ...validEnv,
            PORT: undefined,
        });

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3003);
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
            ORDER_SERVICE_URL: 'invalid',
            INTERNAL_SERVICE_KEY: 'short',
        });

        expect(error?.details.map((detail) => detail.path[0]))
            .toEqual(
                expect.arrayContaining([
                    'ORDER_SERVICE_URL',
                    'INTERNAL_SERVICE_KEY',
                ]),
            );
    });
});