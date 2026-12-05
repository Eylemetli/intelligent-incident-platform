import { Injectable, NestMiddleware } from '@nestjs/common';
import type {
  Request,
  Response,
  NextFunction,
} from 'express';
import { MetricsService } from './metrics.service';

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(
    private readonly metricsService: MetricsService,
  ) { }

  use(
    request: Request,
    response: Response,
    next: NextFunction,
  ): void {
    // Prometheus'un kendi isteklerini ölçüm dışında bırak.
    if (request.path === '/metrics') {
      next();
      return;
    }

    const startTime = process.hrtime.bigint();

    // Response tamamlandığında metrikleri güncelle.
    response.once('finish', () => {
      const durationSeconds =
        Number(process.hrtime.bigint() - startTime) / 1e9;

      const method = request.method;

      // Dinamik URL yerine route şablonunu kullan.
      const route =
        typeof request.route?.path === 'string'
          ? request.route.path
          : 'unknown';

      const statusCode = response.statusCode;

      this.metricsService.incrementHttpRequests(
        method,
        route,
        statusCode,
      );

      this.metricsService.observeHttpDuration(
        method,
        route,
        statusCode,
        durationSeconds,
      );
    });

    next();
  }
}