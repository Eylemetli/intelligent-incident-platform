import { Controller, Get } from '@nestjs/common';
import {
    HealthCheck,
    HealthCheckService,
    TypeOrmHealthIndicator,
} from '@nestjs/terminus';

@Controller('health')
export class HealthController {
    constructor(
        private readonly health: HealthCheckService,
        private readonly db: TypeOrmHealthIndicator,
    ) { }

    @Get('live')
    liveness() {
        return {
            status: 'ok',
            service: 'incident-service',
            timestamp: new Date().toISOString(),
        };
    }

    @Get('ready')
    @HealthCheck()
    readiness() {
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