import { Injectable } from '@nestjs/common';
import {
    Registry,
    Counter,
    Histogram,
    collectDefaultMetrics,
} from 'prom-client';

@Injectable()
export class MetricsService {
    private readonly registry: Registry;
    private readonly httpRequestsTotal: Counter<string>;
    private readonly httpRequestDuration: Histogram<string>;

    constructor() {
        this.registry = new Registry();

        // Metriklerin hangi servise ait olduğunu belirtir.
        this.registry.setDefaultLabels({
            service: 'incident-service',
        });

        // CPU, bellek ve Node.js process metriklerini toplar.
        collectDefaultMetrics({
            register: this.registry,
        });

        // HTTP isteklerinin toplam sayısını ölçer.
        this.httpRequestsTotal = new Counter({
            name: 'http_requests_total',
            help: 'Total number of HTTP requests',
            labelNames: ['method', 'route', 'status_code'],
            registers: [this.registry],
        });

        // HTTP isteklerinin tamamlanma süresini ölçer.
        this.httpRequestDuration = new Histogram({
            name: 'http_request_duration_seconds',
            help: 'Duration of HTTP requests in seconds',
            labelNames: ['method', 'route', 'status_code'],
            buckets: [
                0.005, 0.01, 0.025, 0.05, 0.1,
                0.25, 0.5, 1, 2.5, 5, 10,
            ],
            registers: [this.registry],
        });
    }

    incrementHttpRequests(
        method: string,
        route: string,
        statusCode: number,
    ): void {
        this.httpRequestsTotal.inc({
            method,
            route,
            status_code: String(statusCode),
        });
    }

    observeHttpDuration(
        method: string,
        route: string,
        statusCode: number,
        durationSeconds: number,
    ): void {
        this.httpRequestDuration.observe(
            {
                method,
                route,
                status_code: String(statusCode),
            },
            durationSeconds,
        );
    }

    // Prometheus formatında metrik çıktısı üretir.
    getMetrics(): Promise<string> {
        return this.registry.metrics();
    }

    getContentType(): string {
        return this.registry.contentType;
    }
}