import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OutboxEvent } from './entities/outbox-event.entity';
import { OutboxWorker } from './outbox.worker';
import { IncidentClientModule } from '../incident-client/incident-client.module';
import { MetricsModule } from '../metrics/metrics.module';

@Module({
    imports: [
        HttpModule,
        TypeOrmModule.forFeature([OutboxEvent]),
        IncidentClientModule,
        MetricsModule,
    ],
    providers: [OutboxWorker],
    exports: [TypeOrmModule],
})
export class OutboxModule { }