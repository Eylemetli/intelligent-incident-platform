
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, ConsoleLogger } from '@nestjs/common';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: new ConsoleLogger({
      json: true,
    }),
  });
  // Servis sonlandırıldığında shutdown hook'larını çalıştır.
  app.enableShutdownHooks();
  // HTTP güvenlik başlıklarını etkinleştir.
  app.use(helmet());
  // Yalnızca izin verilen frontend adreslerinden erişim sağla.
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean),

    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    allowedHeaders: ['Content-Type', 'Authorization'],

    credentials: false,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = process.env.PORT ?? 3003;
  // HTTP hatalarını merkezi olarak yönet.
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(port);
}

bootstrap();
