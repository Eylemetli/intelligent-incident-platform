import { Injectable } from '@nestjs/common';
import {
    Registry,
    Counter,
    Histogram,
    Gauge,
    collectDefaultMetrics,
} from 'prom-client';

@Injectable()
export class MetricsService {
    private readonly registry: Registry;

    private readonly httpRequestsTotal: Counter<string>;
    private readonly httpRequestDuration: Histogram<string>;

    private readonly paymentsCreatedTotal: Counter<string>;
    private readonly paymentsProcessedTotal: Counter<string>;

    private readonly outboxEventsCreatedTotal: Counter<string>;
    private readonly outboxEventsSentTotal: Counter<string>;
    private readonly outboxEventsRetriedTotal: Counter<string>;
    private readonly outboxEventsRecoveredTotal: Counter<string>;

    private readonly outboxEventsPending: Gauge<string>;

    constructor() {
        this.registry = new Registry();

        this.registry.setDefaultLabels({
            service: 'payment-service',
        });
        collectDefaultMetrics({
            register: this.registry,
        });

        this.httpRequestsTotal = new Counter({
            name: 'http_requests_total',
            help: 'Total number of HTTP requests',
            labelNames: ['method', 'route', 'status_code'],
            registers: [this.registry],
        });

        this.httpRequestDuration = new Histogram({
            name: 'http_request_duration_seconds',
            help: 'Duration of HTTP requests in seconds',
            labelNames: ['method', 'route', 'status_code'],
            buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
            registers: [this.registry],
        });
        this.paymentsCreatedTotal = new Counter({
            name: 'payments_created_total',
            help: 'Total number of created payments',
            registers: [this.registry],
        });

        this.paymentsProcessedTotal = new Counter({
            name: 'payments_processed_total',
            help: 'Total number of processed payments',
            labelNames: ['status'],
            registers: [this.registry],
        });

        this.outboxEventsCreatedTotal = new Counter({
            name: 'outbox_events_created_total',
            help: 'Total number of created outbox events',
            registers: [this.registry],
        });

        this.outboxEventsSentTotal = new Counter({
            name: 'outbox_events_sent_total',
            help: 'Total number of successfully sent outbox events',
            registers: [this.registry],
        });

        this.outboxEventsRetriedTotal = new Counter({
            name: 'outbox_events_retried_total',
            help: 'Total number of scheduled outbox retries',
            registers: [this.registry],
        });

        this.outboxEventsRecoveredTotal = new Counter({
            name: 'outbox_events_recovered_total',
            help: 'Total number of recovered outbox events',
            registers: [this.registry],
        });

        this.outboxEventsPending = new Gauge({
            name: 'outbox_events_pending',
            help: 'Current number of pending outbox events',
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

    incrementPaymentsCreated(): void {
        this.paymentsCreatedTotal.inc();
    }

    incrementPaymentsProcessed(
        status: 'success' | 'failed',
    ): void {
        this.paymentsProcessedTotal.inc({
            status,
        });
    }

    incrementOutboxEventsCreated(): void {
        this.outboxEventsCreatedTotal.inc();
    }

    incrementOutboxEventsSent(): void {
        this.outboxEventsSentTotal.inc();
    }

    incrementOutboxEventsRetried(): void {
        this.outboxEventsRetriedTotal.inc();
    }

    incrementOutboxEventsRecovered(count: number): void {
        this.outboxEventsRecoveredTotal.inc(count);
    }

    setOutboxEventsPending(count: number): void {
        this.outboxEventsPending.set(count);
    }

    getMetrics(): Promise<string> {
        return this.registry.metrics();
    }

    getContentType(): string {
        return this.registry.contentType;
    }
}