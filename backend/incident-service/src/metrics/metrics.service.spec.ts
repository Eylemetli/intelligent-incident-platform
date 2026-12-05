import { Test, TestingModule } from '@nestjs/testing';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let service: MetricsService;

  beforeEach(async () => {
    // Her test için yeni bir MetricsService oluştur.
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
    service.incrementHttpRequests('GET', '/health/live', 200);

    const metrics = await service.getMetrics();

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/health/live",status_code="200",service="incident-service"} 1',
    );
  });

  it('should accumulate HTTP requests', async () => {
    service.incrementHttpRequests('GET', '/health/live', 200);
    service.incrementHttpRequests('GET', '/health/live', 200);

    const metrics = await service.getMetrics();

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/health/live",status_code="200",service="incident-service"} 2',
    );
  });

  it('should track different status codes separately', async () => {
    // Başarılı ve yetkisiz incident isteklerini ayrı ölç.
    service.incrementHttpRequests('GET', '/incidents', 200);
    service.incrementHttpRequests('GET', '/incidents', 401);

    const metrics = await service.getMetrics();

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/incidents",status_code="200",service="incident-service"} 1',
    );

    expect(metrics).toContain(
      'http_requests_total{method="GET",route="/incidents",status_code="401",service="incident-service"} 1',
    );
  });

  it('should observe HTTP request duration', async () => {
    service.observeHttpDuration(
      'GET', '/health/live', 200, 0.25,
    );

    const metrics = await service.getMetrics();

    // Histogram ölçüm sayısını ve toplam süreyi doğrula.
    expect(metrics).toMatch(
      /http_request_duration_seconds_count\{[^}]*\} 1\n/,
    );

    expect(metrics).toMatch(
      /http_request_duration_seconds_sum\{[^}]*\} 0\.25\n/,
    );
  });

  it('should accumulate HTTP request durations', async () => {
    service.observeHttpDuration(
      'GET', '/health/live', 200, 0.25,
    );

    service.observeHttpDuration(
      'GET', '/health/live', 200, 0.5,
    );

    const metrics = await service.getMetrics();

    expect(metrics).toMatch(
      /http_request_duration_seconds_count\{[^}]*\} 2\n/,
    );

    expect(metrics).toMatch(
      /http_request_duration_seconds_sum\{[^}]*\} 0\.75\n/,
    );
  });

  it('should expose default process metrics', async () => {
    const metrics = await service.getMetrics();

    // CPU ve bellek metriklerinin üretildiğini doğrula.
    expect(metrics).toContain('process_cpu_user_seconds_total');
    expect(metrics).toContain('process_resident_memory_bytes');
    expect(metrics).toContain('nodejs_heap_size_used_bytes');
    expect(metrics).toContain('service="incident-service"');
  });

  it('should return metrics content type', () => {
    expect(service.getContentType()).toContain('text/plain');
  });
});