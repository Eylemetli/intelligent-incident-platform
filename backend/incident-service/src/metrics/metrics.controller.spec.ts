import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

describe('MetricsController', () => {
  let controller: MetricsController;

  const metricsService = {
    getMetrics: jest.fn(),
    getContentType: jest.fn(),
  };

  const response = {
    setHeader: jest.fn(),
  };

  const contentType =
    'text/plain; version=0.0.4; charset=utf-8';

  // incident Service için örnek metrik çıktısı.
  const metricsOutput =
    'http_requests_total{method="GET",route="/health/live",status_code="200",service="incident-service"} 1\n';

  beforeEach(async () => {
    jest.resetAllMocks();

    metricsService.getMetrics.mockResolvedValue(
      metricsOutput,
    );

    metricsService.getContentType.mockReturnValue(
      contentType,
    );

    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [MetricsController],
        providers: [
          {
            provide: MetricsService,
            useValue: metricsService,
          },
        ],
      }).compile();

    controller =
      module.get<MetricsController>(MetricsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return metrics output', async () => {
    const result = await controller.getMetrics(
      response as unknown as Response,
    );

    expect(result).toBe(metricsOutput);
  });

  it('should set correct content type header', async () => {
    await controller.getMetrics(
      response as unknown as Response,
    );

    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      contentType,
    );
  });

  it('should call metrics service methods', async () => {
    await controller.getMetrics(
      response as unknown as Response,
    );

    expect(
      metricsService.getContentType,
    ).toHaveBeenCalledTimes(1);

    expect(
      metricsService.getMetrics,
    ).toHaveBeenCalledTimes(1);
  });

  it('should propagate metrics service errors', async () => {
    const error = new Error('Metrics collection failed');

    metricsService.getMetrics.mockRejectedValueOnce(error);

    await expect(
      controller.getMetrics(
        response as unknown as Response,
      ),
    ).rejects.toBe(error);
  });
});