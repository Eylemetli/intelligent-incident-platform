
import 'dotenv/config';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { Order } from '../orders/entities/order.entity';

export default new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    entities: [Order],
    migrations: [
        join(
            __dirname,
            'migrations',
            __filename.endsWith('.ts') ? '*.ts' : '*.js',
        ),
    ],
    synchronize: false,
});
