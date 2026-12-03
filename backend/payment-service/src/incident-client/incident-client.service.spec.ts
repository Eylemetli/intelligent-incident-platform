
import { Test, TestingModule } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosError, AxiosHeaders } from 'axios';
import { of, throwError } from 'rxjs';

import {
    IncidentClientService,
    CreateIncidentPayload,
} from './incident-client.service';

describe('IncidentClientService', () => {
    let service: IncidentClientService;

    const serviceKey = 'test-internal-service-key';
    const baseUrl = 'http://localhost:3004';

    const payload: CreateIncidentPayload = {
        eventId: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Ödeme işlemi başarısız',
        description: 'Test ödeme hatası',
        sourceService: 'payment-service',
        severity: 'high',
        errorCode: 'PAYMENT_FAILED',
    };

    const httpService = {
        post: jest.fn(),
    };

    const configService = {
        getOrThrow: jest.fn(),
    };

    beforeEach(async () => {
        jest.resetAllMocks();

        configService.getOrThrow.mockImplementation(
            (key: string) => {
                if (key === 'INCIDENT_SERVICE_URL') {
                    return baseUrl;
                }

                if (key === 'INTERNAL_SERVICE_KEY') {
                    return serviceKey;
                }

                throw new Error(`Unknown config: ${key}`);
            },
        );

        const module: TestingModule =
            await Test.createTestingModule({
                providers: [
                    IncidentClientService,
                    {
                        provide: HttpService,
                        useValue: httpService,
                    },
                    {
                        provide: ConfigService,
                        useValue: configService,
                    },
                ],
            }).compile();

        service = module.get<IncidentClientService>(
            IncidentClientService,
        );
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('IncidentClientService tanımlanmalı', () => {
        expect(service).toBeDefined();
    });

    it('başarılı Incident Service isteğini loglamalı', async () => {
        const logSpy = jest
            .spyOn(Logger.prototype, 'log')
            .mockImplementation(() => { });

        httpService.post.mockReturnValue(
            of({
                data: {},
                status: 201,
                statusText: 'Created',
                headers: {},
                config: {},
            }),
        );

        await service.createIncident(payload);

        expect(httpService.post).toHaveBeenCalledWith(
            `${baseUrl}/incidents/internal`,
            payload,
            {
                headers: {
                    'X-Service-Key': serviceKey,
                },
                timeout: 5000,
            },
        );

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                targetService: 'incident-service',
                operation: 'createIncident',
                eventId: payload.eventId,
                event: 'request_started',
            }),
        );

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                targetService: 'incident-service',
                operation: 'createIncident',
                eventId: payload.eventId,
                event: 'request_completed',
                statusCode: 201,
                durationMs: expect.any(Number),
            }),
        );
    });

    it('başarısız Incident Service isteğini loglamalı', async () => {
        const errorSpy = jest
            .spyOn(Logger.prototype, 'error')
            .mockImplementation(() => { });

        const error = new AxiosError(
            'Connection refused',
            'ECONNREFUSED',
        );

        httpService.post.mockReturnValue(
            throwError(() => error),
        );

        await expect(
            service.createIncident(payload),
        ).rejects.toThrow();

        expect(errorSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                targetService: 'incident-service',
                operation: 'createIncident',
                eventId: payload.eventId,
                event: 'request_failed',
                upstreamStatusCode: null,
                errorCode: 'ECONNREFUSED',
                durationMs: expect.any(Number),
            }),
        );
    });

    it('oluşan hatayı Worker için tekrar fırlatmalı', async () => {
        const error = new AxiosError(
            'timeout of 5000ms exceeded',
            'ECONNABORTED',
        );

        httpService.post.mockReturnValue(
            throwError(() => error),
        );

        await expect(
            service.createIncident(payload),
        ).rejects.toBe(error);
    });

    it('INTERNAL_SERVICE_KEY bilgisini loglamamalı', async () => {
        const logSpy = jest
            .spyOn(Logger.prototype, 'log')
            .mockImplementation(() => { });

        const errorSpy = jest
            .spyOn(Logger.prototype, 'error')
            .mockImplementation(() => { });

        const warnSpy = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation(() => { });

        // Başarılı istek
        httpService.post.mockReturnValue(
            of({
                data: {},
                status: 201,
                statusText: 'Created',
                headers: {},
                config: {},
            }),
        );

        await service.createIncident(payload);

        // Başarısız istek
        const error = new AxiosError(
            'Connection refused',
            'ECONNREFUSED',
            {
                headers: new AxiosHeaders({
                    'X-Service-Key': serviceKey,
                }),
            },
        );

        httpService.post.mockReturnValue(
            throwError(() => error),
        );

        await expect(
            service.createIncident(payload),
        ).rejects.toThrow();

        const allLogs = JSON.stringify([
            ...logSpy.mock.calls,
            ...errorSpy.mock.calls,
            ...warnSpy.mock.calls,
        ]);

        expect(logSpy).toHaveBeenCalled();
        expect(errorSpy).toHaveBeenCalled();

        expect(allLogs).not.toContain(serviceKey);
        expect(allLogs).not.toContain('X-Service-Key');
    });
});
