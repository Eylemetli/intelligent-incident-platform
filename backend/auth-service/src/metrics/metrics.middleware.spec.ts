import { Test, TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { EventEmitter } from 'events';
import { MetricsMiddleware } from './metrics.middleware';
import { MetricsService } from './metrics.service';

describe('MetricsMiddleware', () => {
  let middleware: MetricsMiddleware;
  let request: Request;
  let response: Response;
  let responseEmitter: EventEmitter;

  const next = jest.fn();

  const metricsService = {
    incrementHttpRequests: jest.fn(),
    observeHttpDuration: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          MetricsMiddleware,
          {
            provide: MetricsService,
            useValue: metricsService,
          },
        ],
      }).compile();

    middleware =
      module.get<MetricsMiddleware>(MetricsMiddleware);

    request = {
      method: 'GET',
      path: '/health/live',
      route: {
        path: '/health/live',
      },
    } as unknown as Request;

    responseEmitter = new EventEmitter();

    response = Object.assign(responseEmitter, {
      statusCode: 200,
    }) as unknown as Response;
  });

  it('should be defined', () => {
    expect(middleware).toBeDefined();
  });

  it('should call next function', () => {
    middleware.use(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('should increment HTTP request counter', () => {
    middleware.use(request, response, next);

    responseEmitter.emit('finish');

    expect(
      metricsService.incrementHttpRequests,
    ).toHaveBeenCalledWith(
      'GET',
      '/health/live',
      200,
    );
  });

  it('should observe HTTP request duration', () => {
    middleware.use(request, response, next);

    responseEmitter.emit('finish');

    expect(
      metricsService.observeHttpDuration,
    ).toHaveBeenCalledWith(
      'GET',
      '/health/live',
      200,
      expect.any(Number),
    );

    const duration =
      metricsService.observeHttpDuration.mock.calls[0][3];

    expect(duration).toBeGreaterThanOrEqual(0);
  });

  it('should track unauthorized requests', () => {
    request.method = 'POST';

    request.route = {
      path: '/auth/login',
    };

    middleware.use(request, response, next);

    response.statusCode = 401;

    responseEmitter.emit('finish');

    // Başarısız login isteğinin ölçüldüğünü doğrula.
    expect(
      metricsService.incrementHttpRequests,
    ).toHaveBeenCalledWith(
      'POST',
      '/auth/login',
      401,
    );
  });

  it('should use unknown label when route is missing', () => {
    request.route = undefined;
    response.statusCode = 404;

    middleware.use(request, response, next);

    responseEmitter.emit('finish');

    expect(
      metricsService.incrementHttpRequests,
    ).toHaveBeenCalledWith(
      'GET',
      'unknown',
      404,
    );
  });

  it('should exclude metrics endpoint from tracking', () => {
    request = {
      method: 'GET',
      path: '/metrics',
      route: {
        path: '/metrics',
      },
    } as unknown as Request;

    middleware.use(request, response, next);

    responseEmitter.emit('finish');

    expect(next).toHaveBeenCalledTimes(1);

    expect(
      metricsService.incrementHttpRequests,
    ).not.toHaveBeenCalled();

    expect(
      metricsService.observeHttpDuration,
    ).not.toHaveBeenCalled();
  });

  it('should not record metrics before response finishes', () => {
    middleware.use(request, response, next);

    expect(
      metricsService.incrementHttpRequests,
    ).not.toHaveBeenCalled();

    expect(
      metricsService.observeHttpDuration,
    ).not.toHaveBeenCalled();
  });

  it('should record metrics only once', () => {
    middleware.use(request, response, next);

    responseEmitter.emit('finish');
    responseEmitter.emit('finish');

    expect(
      metricsService.incrementHttpRequests,
    ).toHaveBeenCalledTimes(1);

    expect(
      metricsService.observeHttpDuration,
    ).toHaveBeenCalledTimes(1);
  });
});