import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MetricsService } from './metrics.service';

@Controller('metrics')
export class MetricsController {
    constructor(
        private readonly metricsService: MetricsService,
    ) { }

    @Get()
    async getMetrics(
        @Res({ passthrough: true }) response: Response,
    ): Promise<string> {
        // Prometheus'un okuyabileceği response formatını ayarla.
        response.setHeader(
            'Content-Type',
            this.metricsService.getContentType(),
        );

        return this.metricsService.getMetrics();
    }
}