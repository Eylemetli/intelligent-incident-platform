import { envValidationSchema } from './env.validation';

describe('Auth Environment Validation', () => {
    // Geçerli örnek test yapılandırması
    const validEnv = {
        PORT: '3001',
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        DB_USERNAME: 'test_user',
        DB_PASSWORD: 'test_password',
        DB_DATABASE: 'test_db',
        JWT_SECRET: 'a'.repeat(32),
        JWT_EXPIRES_IN_SECONDS: '900',
    };

    it('geçerli yapılandırmayı kabul etmeli', () => {
        const { error, value } = envValidationSchema.validate(validEnv);

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3001);
        expect(value.JWT_EXPIRES_IN_SECONDS).toBe(900);
    });

    it('veritabanı şifresi eksikse hata vermeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            DB_PASSWORD: undefined,
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual(['DB_PASSWORD']);
    });

    it.each(['abc', '0', '-1', '65536', '3001.5'])(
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

    it('geçersiz veritabanı portunu reddetmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            DB_PORT: 'abc',
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual(['DB_PORT']);
    });

    it('kısa JWT anahtarını reddetmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            JWT_SECRET: 'short',
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual(['JWT_SECRET']);
    });

    it('geçersiz token süresini reddetmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            JWT_EXPIRES_IN_SECONDS: '0',
        });

        expect(error).toBeDefined();
        expect(error?.details[0].path).toEqual([
            'JWT_EXPIRES_IN_SECONDS',
        ]);
    });

    it('port belirtilmezse varsayılan portu kullanmalı', () => {
        const { error, value } = envValidationSchema.validate({
            ...validEnv,
            PORT: undefined,
        });

        expect(error).toBeUndefined();
        expect(value.PORT).toBe(3001);
    });

    it('diğer sistem değişkenlerine izin vermeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            CUSTOM_VARIABLE: 'test',
        });

        expect(error).toBeUndefined();
    });

    it('birden fazla doğrulama hatasını birlikte döndürmeli', () => {
        const { error } = envValidationSchema.validate({
            ...validEnv,
            DB_PASSWORD: undefined,
            JWT_SECRET: 'short',
        });

        const invalidFields = error?.details.map(
            (detail) => detail.path[0],
        );

        expect(invalidFields).toEqual(
            expect.arrayContaining(['DB_PASSWORD', 'JWT_SECRET']),
        );
    });
});