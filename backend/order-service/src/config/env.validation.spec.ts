import { envValidationSchema } from './env.validation';

describe('Order Environment Validation', () => {
    const validEnv = {
        PORT: '3002',
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        DB_USERNAME: 'test_user',
        DB_PASSWORD: 'test_password',
        DB_DATABASE: 'test_db',
        JWT_SECRET: 'a'.repeat(32),
        INTERNAL_SERVICE_KEY: 'b'.repeat(16),
    };

    it('geçerli yapılandırmayı kabul etmeli', () => {
        const { error, value } = envValidationSchema.validate(validEnv);

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3002);
    });

    // Zorunlu değişkenleri ayrı ayrı kontrol et
    it.each([
        'DB_HOST',
        'DB_PORT',
        'DB_USERNAME',
        'DB_PASSWORD',
        'DB_DATABASE',
        'JWT_SECRET',
    ])('%s eksikse hata vermeli', (field) => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            [field]: undefined,
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual([field]);
    });

    it.each(['abc', '0', '-1', '65536', '3002.5'])(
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

    it('kısa JWT anahtarını reddetmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            JWT_SECRET: 'short',
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual(['JWT_SECRET']);
    });

    it('varsayılan portu kullanmalı', () => {
        const { error, value } = envValidationSchema.validate({
            ...validEnv,
            PORT: undefined,
        });

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3002);
    });

    it('diğer sistem değişkenlerine izin vermeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            CUSTOM_VARIABLE: 'test',
        });

        expect(error).toBeUndefined();
    });
});