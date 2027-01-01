import { existsSync } from 'node:fs';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
    HealthCheck,
    HealthCheckService,
    TypeOrmHealthIndicator,
} from '@nestjs/terminus';

const DEFAULT_FAILURE_MARKER = '/tmp/incidentops-controlled-failure';

@Controller('health')
export class HealthController {
    constructor(
        private readonly health: HealthCheckService,
        private readonly db: TypeOrmHealthIndicator,
    ) { }

    private isControlledFailureActive(): boolean {
        const markerPath =
            process.env.CONTROLLED_FAILURE_MARKER_PATH ?? DEFAULT_FAILURE_MARKER;
        return existsSync(markerPath);
    }

    @Get('live')
    liveness() {
        return {
            status: 'ok',
            service: 'order-service',
            timestamp: new Date().toISOString(),
        };
    }

    @Get('ready')
    @HealthCheck()
    readiness() {
        if (this.isControlledFailureActive()) {
            throw new ServiceUnavailableException('Controlled failure marker present');
        }
        return this.health.check([
            () => this.db.pingCheck('database', {
                timeout: 2000,
            }),
        ]);
    }

    @Get()
    @HealthCheck()
    check() {
        return this.readiness();
    }
}
