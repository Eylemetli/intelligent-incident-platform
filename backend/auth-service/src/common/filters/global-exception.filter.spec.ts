import {
    ArgumentsHost,
    BadRequestException,
    ServiceUnavailableException,
    Logger,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { GlobalExceptionFilter } from './global-exception.filter';

describe('GlobalExceptionFilter', () => {
    let filter: GlobalExceptionFilter;

    const response = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
    };

    const host = {
        switchToHttp: () => ({
            getResponse: () => response,
            getRequest: () => ({
                method: 'POST',
            }),
        }),
    } as unknown as ArgumentsHost;

    beforeEach(() => {
        jest.clearAllMocks();

        filter = new GlobalExceptionFilter();

        jest.spyOn(Logger.prototype, 'error')
            .mockImplementation(() => { });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('400 hata kodunu ve mesajını korumalı', () => {
        filter.catch(
            new BadRequestException('Geçersiz veri'),
            host,
        );

        expect(response.status).toHaveBeenCalledWith(400);

        expect(response.json).toHaveBeenCalledWith(
            expect.objectContaining({
                statusCode: 400,
                message: 'Geçersiz veri',
            }),
        );
    });

    it('beklenmeyen hatanın detaylarını gizlemeli', () => {
        filter.catch(new Error('secret-password'), host);

        expect(response.status).toHaveBeenCalledWith(500);

        expect(response.json).toHaveBeenCalledWith({
            statusCode: 500,
            message: 'Sunucu hatası oluştu',
        });
    });

    it('503 durum kodunu korumalı', () => {
        filter.catch(
            new ServiceUnavailableException('Internal detail'),
            host,
        );

        expect(response.status).toHaveBeenCalledWith(503);

        expect(response.json).toHaveBeenCalledWith({
            statusCode: 503,
            message: 'Sunucu hatası oluştu',
        });
    });

    it('SQL sorgusunu ve hassas parametreleri gizlemeli', () => {
        const error = new QueryFailedError(
            'INSERT INTO users VALUES ($1)',
            ['secret-password'],
            new Error('Database error'),
        );

        filter.catch(error, host);

        const output = JSON.stringify([
            ...response.json.mock.calls,
            ...jest.mocked(Logger.prototype.error).mock.calls,
        ]);

        expect(response.status).toHaveBeenCalledWith(500);
        expect(output).not.toContain('secret-password');
        expect(output).not.toContain('INSERT INTO');
    });
});