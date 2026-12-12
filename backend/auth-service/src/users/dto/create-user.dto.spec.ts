import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateUserDto } from './create-user.dto';

describe('CreateUserDto', () => {
    const validData = {
        name: 'Test User',
        email: 'test@example.com',
        password: 'StrongPassword123!',
    };

    it('geçerli kayıt bilgilerini kabul etmeli', async () => {
        const dto = plainToInstance(CreateUserDto, validData);

        expect(await validate(dto)).toHaveLength(0);
    });

    // Geçerli şifre uzunluğu sınırlarını doğrula.
    it.each([8, 128])(
        '%i karakterli şifreyi kabul etmeli',
        async (length) => {
            const dto = plainToInstance(CreateUserDto, {
                ...validData,
                password: 'a'.repeat(length),
            });

            expect(await validate(dto)).toHaveLength(0);
        },
    );

    // Geçersiz şifre uzunluklarını doğrula.
    it.each([0, 7, 129])(
        '%i karakterli şifreyi reddetmeli',
        async (length) => {
            const dto = plainToInstance(CreateUserDto, {
                ...validData,
                password: 'a'.repeat(length),
            });

            const errors = await validate(dto);

            expect(errors.some(
                (error) => error.property === 'password',
            )).toBe(true);
        },
    );

    it('geçersiz e-posta adresini reddetmeli', async () => {
        const dto = plainToInstance(CreateUserDto, {
            ...validData,
            email: 'invalid-email',
        });

        const errors = await validate(dto);

        expect(errors.some(
            (error) => error.property === 'email',
        )).toBe(true);
    });

    it('255 karakterden uzun e-postayı reddetmeli', async () => {
        const dto = plainToInstance(CreateUserDto, {
            ...validData,
            email: `${'a'.repeat(250)}@example.com`,
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'email',
        )?.constraints).toHaveProperty('maxLength');
    });

    it('string olmayan şifreyi reddetmeli', async () => {
        const dto = plainToInstance(CreateUserDto, {
            ...validData,
            password: 12345678,
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'password',
        )?.constraints).toHaveProperty('isString');
    });
});