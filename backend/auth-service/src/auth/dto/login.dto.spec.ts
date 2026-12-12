import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { LoginDto } from './login.dto';

describe('LoginDto', () => {
    const validData = {
        email: 'test@example.com',
        password: 'StrongPassword123!',
    };

    it('geçerli login bilgilerini kabul etmeli', async () => {
        const dto = plainToInstance(LoginDto, validData);

        expect(await validate(dto)).toHaveLength(0);
    });

    it('128 karakterli şifreyi kabul etmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            password: 'a'.repeat(128),
        });

        expect(await validate(dto)).toHaveLength(0);
    });

    it('129 karakterli şifreyi reddetmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            password: 'a'.repeat(129),
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'password',
        )?.constraints).toHaveProperty('maxLength');
    });

    it('boş şifreyi reddetmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            password: '',
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'password',
        )?.constraints).toHaveProperty('isNotEmpty');
    });

    it('string olmayan şifreyi reddetmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            password: 12345678,
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'password',
        )?.constraints).toHaveProperty('isString');
    });

    it('geçersiz e-postayı reddetmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            email: 'invalid-email',
        });

        const errors = await validate(dto);

        expect(errors.some(
            (error) => error.property === 'email',
        )).toBe(true);
    });

    it('255 karakterden uzun e-postayı reddetmeli', async () => {
        const dto = plainToInstance(LoginDto, {
            ...validData,
            email: `${'a'.repeat(250)}@example.com`,
        });

        const errors = await validate(dto);

        expect(errors.find(
            (error) => error.property === 'email',
        )?.constraints).toHaveProperty('maxLength');
    });
});