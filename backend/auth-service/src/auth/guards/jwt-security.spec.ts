import {
    ExecutionContext,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import type {
    AuthenticatedRequest,
} from '../interfaces/authenticated-request.interface';

describe('JWT Security', () => {
    let guard: JwtAuthGuard;
    let jwtService: JwtService;

    const secret = 'jwt-security-test-secret-only-123456789';

    const validPayload = {
        sub: '550e8400-e29b-41d4-a716-446655440000',
        email: 'test@example.com',
        role: 'developer',
    };

    const createContext = (authorization: string) => {
        const request = {
            headers: { authorization },
        } as unknown as AuthenticatedRequest;

        const context = {
            switchToHttp: () => ({
                getRequest: () => request,
            }),
        } as unknown as ExecutionContext;

        return { context, request };
    };

    beforeEach(() => {
        jwtService = new JwtService({
            secret,
            signOptions: {
                algorithm: 'HS256',
                expiresIn: 900,
            },
        });

        guard = new JwtAuthGuard(jwtService);
    });

    // Sistemde tanımlı bütün roller kabul edilmeli.
    it.each(['admin', 'developer', 'manager'])(
        '%s rolüne sahip geçerli token kabul edilmeli',
        async (role) => {
            const token = await jwtService.signAsync({
                ...validPayload,
                role,
            });

            const { context, request } = createContext(
                `Bearer ${token}`,
            );

            await expect(
                guard.canActivate(context),
            ).resolves.toBe(true);

            expect(request.user?.role).toBe(role);
        },
    );

    // Tanımlanmamış roller reddedilmeli.
    it.each(['superadmin', 'guest', 'ADMIN', ''])(
        'geçersiz rol reddedilmeli: %s',
        async (role) => {
            const token = await jwtService.signAsync({
                ...validPayload,
                role,
            });

            const { context, request } = createContext(
                `Bearer ${token}`,
            );

            await expect(
                guard.canActivate(context),
            ).rejects.toThrow(UnauthorizedException);

            expect(request.user).toBeUndefined();
        },
    );

    // Eksik, boş veya yanlış tipteki payload alanları.
    it.each([
        { sub: undefined },
        { sub: 123 },
        { sub: '' },
        { sub: '   ' },
        { email: undefined },
        { email: 123 },
        { email: '' },
        { email: '   ' },
        { role: undefined },
        { role: 123 },
    ])(
        'geçersiz payload reddedilmeli: %j',
        async (invalidFields) => {
            const token = await jwtService.signAsync({
                ...validPayload,
                ...invalidFields,
            });

            const { context, request } = createContext(
                `Bearer ${token}`,
            );

            await expect(
                guard.canActivate(context),
            ).rejects.toThrow(UnauthorizedException);

            expect(request.user).toBeUndefined();
        },
    );

    it('exp alanı bulunmayan token reddedilmeli', async () => {
        const jwtWithoutExpiry = new JwtService({
            secret,
            signOptions: {
                algorithm: 'HS256',
            },
        });

        const token = await jwtWithoutExpiry.signAsync(
            validPayload,
        );

        const { context } = createContext(`Bearer ${token}`);

        await expect(
            guard.canActivate(context),
        ).rejects.toThrow(UnauthorizedException);
    });

    // HS256 dışındaki algoritmalar kabul edilmemeli.
    it.each(['HS384', 'HS512'] as const)(
        '%s algoritmasıyla imzalanan token reddedilmeli',
        async (algorithm) => {
            const token = await jwtService.signAsync(
                validPayload,
                { algorithm },
            );

            const { context } = createContext(
                `Bearer ${token}`,
            );

            await expect(
                guard.canActivate(context),
            ).rejects.toThrow(UnauthorizedException);
        },
    );

    it('fazladan Authorization değeri reddedilmeli', async () => {
        const token = await jwtService.signAsync(validPayload);

        const { context } = createContext(
            `Bearer ${token} extra-value`,
        );

        await expect(
            guard.canActivate(context),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('imzalandıktan sonra değiştirilen token reddedilmeli', async () => {
        const token = await jwtService.signAsync(validPayload);

        const [header, payload, signature] = token.split('.');

        const decodedPayload = JSON.parse(
            Buffer.from(payload, 'base64url').toString('utf8'),
        );

        // Token içindeki rolü değiştir, mevcut imzayı koru.
        decodedPayload.role = 'admin';

        const modifiedPayload = Buffer.from(
            JSON.stringify(decodedPayload),
        ).toString('base64url');

        const modifiedToken =
            `${header}.${modifiedPayload}.${signature}`;

        const { context, request } = createContext(
            `Bearer ${modifiedToken}`,
        );

        await expect(
            guard.canActivate(context),
        ).rejects.toThrow(UnauthorizedException);

        expect(request.user).toBeUndefined();
    });
});