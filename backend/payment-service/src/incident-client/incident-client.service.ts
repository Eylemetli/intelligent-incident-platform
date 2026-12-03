import {
    Injectable,
    Logger,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import axios from 'axios';

export interface CreateIncidentPayload {
    eventId: string;
    title: string;
    description: string;
    sourceService: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    errorCode?: string;
}

@Injectable()
export class IncidentClientService {
    private readonly logger = new Logger(IncidentClientService.name);

    constructor(
        private readonly httpService: HttpService,
        private readonly configService: ConfigService,
    ) { }


    async createIncident(
        payload: CreateIncidentPayload,
    ): Promise<void> {
        const baseUrl =
            this.configService.getOrThrow<string>('INCIDENT_SERVICE_URL');

        const serviceKey =
            this.configService.getOrThrow<string>('INTERNAL_SERVICE_KEY');

        const startTime = Date.now();

        const logContext = {
            sourceService: 'payment-service',
            targetService: 'incident-service',
            operation: 'createIncident',
            eventId: payload.eventId,
        };

        this.logger.log({
            ...logContext,
            event: 'request_started',
        });

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    `${baseUrl}/incidents/internal`,
                    payload,
                    {
                        headers: {
                            'X-Service-Key': serviceKey,
                        },
                        timeout: 5000,
                    },
                ),
            );

            this.logger.log({
                ...logContext,
                event: 'request_completed',
                statusCode: response.status,
                durationMs: Date.now() - startTime,
            });

        } catch (error: unknown) {
            this.logger.error({
                ...logContext,
                event: 'request_failed',
                upstreamStatusCode: axios.isAxiosError(error)
                    ? error.response?.status ?? null
                    : null,
                errorCode: axios.isAxiosError(error)
                    ? error.code ?? 'UNKNOWN_ERROR'
                    : 'UNKNOWN_ERROR',
                durationMs: Date.now() - startTime,
            });

            throw error;
        }
    }

}