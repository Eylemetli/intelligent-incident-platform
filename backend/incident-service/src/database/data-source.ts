if (__filename.endsWith('.ts')) {
    require('dotenv/config');
}
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { Incident } from '../incidents/entities/incident.entity';
import { RemediationAttempt } from '../incidents/entities/remediation-attempt.entity';
import { NotificationDelivery } from '../notifications/entities/notification-delivery.entity';

export default new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    entities: [Incident, RemediationAttempt, NotificationDelivery],
    migrations: [
        join(
            __dirname,
            'migrations',
            __filename.endsWith('.ts') ? '*.ts' : '*.js',
        ),
    ],
    synchronize: false,
});