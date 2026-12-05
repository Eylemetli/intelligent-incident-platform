import { Test, TestingModule } from '@nestjs/testing';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let service: MetricsService;

  beforeEach(async () => {
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [MetricsService],
      }).compile();

    service = module.get<MetricsService>(MetricsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should increment HTTP request counter', async () => {
    service.incrementHttpRequests(
      'GET',
      '/health/live',
      200,
    );

    const metrics = await service.getMetrics();
    console.log(
      metrics
        .split('\n')
        .filter(
          (line) =>
            line.startsWith('http_request_duration_seconds_count') ||
            line.startsWith('http_request_duration_seconds_sum'),
        ),
    );

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/health/live",status_code="200",service="payment-service"} 1',
    );
  });

  it('should accumulate HTTP request counter', async () => {
    service.incrementHttpRequests(
      'GET',
      '/health/live',
      200,
    );

    service.incrementHttpRequests(
      'GET',
      '/health/live',
      200,
    );

    const metrics = await service.getMetrics();

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/health/live",status_code="200",service="payment-service"} 2',
    );
  });

  it('should track HTTP status codes separately', async () => {
    service.incrementHttpRequests(
      'POST',
      '/payments',
      201,
    );

    service.incrementHttpRequests(
      'POST',
      '/payments',
      401,
    );

    const metrics = await service.getMetrics();

    expect(metrics).toContain(
      'http_requests_total{method="POST",route="/payments",status_code="201",service="payment-service"} 1',
    );

    expect(metrics).toContain(
      'http_requests_total{method="POST",route="/payments",status_code="401",service="payment-service"} 1',
    );
  });

  it('should observe HTTP request duration', async () => {
    service.observeHttpDuration(
      'GET',
      '/health/live',
      200,
      0.25,
    );

    const metrics = await service.getMetrics();

    expect(metrics).toMatch(
      /http_request_duration_seconds_count\{[^}]*\} 1\n/,
    );

    expect(metrics).toMatch(
      /http_request_duration_seconds_sum\{[^}]*\} 0\.25\n/,
    );
  });

  it('should accumulate HTTP request durations', async () => {
    service.observeHttpDuration(
      'GET',
      '/health/live',
      200,
      0.25,
    );

    service.observeHttpDuration(
      'GET',
      '/health/live',
      200,
      0.5,
    );

    const metrics = await service.getMetrics();

    expect(metrics).toMatch(
      /http_request_duration_seconds_count\{[^}]*\} 2\n/,
    );

    expect(metrics).toMatch(
      /http_request_duration_seconds_sum\{[^}]*\} 0\.75\n/,
    );
  });

  describe('Payment metrics', () => {
    it('should increment created payments counter', async () => {
      service.incrementPaymentsCreated();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'payments_created_total{service="payment-service"} 1',
      );
    });

    it('should accumulate created payments counter', async () => {
      service.incrementPaymentsCreated();
      service.incrementPaymentsCreated();
      service.incrementPaymentsCreated();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'payments_created_total{service="payment-service"} 3',
      );
    });

    it('should increment successful payments counter', async () => {
      service.incrementPaymentsProcessed('success');

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'payments_processed_total{status="success",service="payment-service"} 1',
      );
    });

    it('should increment failed payments counter', async () => {
      service.incrementPaymentsProcessed('failed');

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'payments_processed_total{status="failed",service="payment-service"} 1',
      );
    });

    it('should track payment statuses separately', async () => {
      service.incrementPaymentsProcessed('success');
      service.incrementPaymentsProcessed('success');
      service.incrementPaymentsProcessed('failed');

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'payments_processed_total{status="success",service="payment-service"} 2',
      );

      expect(metrics).toContain(
        'payments_processed_total{status="failed",service="payment-service"} 1',
      );
    });
  });

  describe('Outbox metrics', () => {
    it('should increment created outbox events counter', async () => {
      service.incrementOutboxEventsCreated();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_created_total{service="payment-service"} 1',
      );
    });

    it('should accumulate created outbox events counter', async () => {
      service.incrementOutboxEventsCreated();
      service.incrementOutboxEventsCreated();
      service.incrementOutboxEventsCreated();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_created_total{service="payment-service"} 3',
      );
    });

    it('should increment sent outbox events counter', async () => {
      service.incrementOutboxEventsSent();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_sent_total{service="payment-service"} 1',
      );
    });

    it('should accumulate retried outbox events counter', async () => {
      service.incrementOutboxEventsRetried();
      service.incrementOutboxEventsRetried();

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_retried_total{service="payment-service"} 2',
      );
    });

    it('should increment recovered events by given count', async () => {
      service.incrementOutboxEventsRecovered(3);

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_recovered_total{service="payment-service"} 3',
      );
    });

    it('should accumulate recovered outbox events counter', async () => {
      service.incrementOutboxEventsRecovered(3);
      service.incrementOutboxEventsRecovered(2);

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_recovered_total{service="payment-service"} 5',
      );
    });

    it('should set pending outbox events gauge', async () => {
      service.setOutboxEventsPending(5);

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_pending{service="payment-service"} 5',
      );
    });

    it('should decrease pending outbox events gauge', async () => {
      service.setOutboxEventsPending(5);
      service.setOutboxEventsPending(2);

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_pending{service="payment-service"} 2',
      );
    });

    it('should reset pending outbox events gauge to zero', async () => {
      service.setOutboxEventsPending(5);
      service.setOutboxEventsPending(0);

      const metrics = await service.getMetrics();

      expect(metrics).toContain(
        'outbox_events_pending{service="payment-service"} 0',
      );
    });
  });
});