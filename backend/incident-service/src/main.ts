import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as bodyParser from 'body-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import {
  createRemediationHttpMiddleware,
  isRemediationPath,
  REMEDIATION_ROUTE_PREFIX,
} from './incidents/middleware/remediation-http.middleware';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  // Servis sonlandırıldığında shutdown hook'larını çalıştır.
  app.enableShutdownHooks();
  // HTTP güvenlik başlıklarını etkinleştir.
  app.use(helmet());
  // Ensure Cache-Control: no-store on all remediation routes including CORS preflight.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isRemediationPath(req.path)) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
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

  // Register remediation-scoped parser and headers before default body parsing.
  app.use(REMEDIATION_ROUTE_PREFIX, createRemediationHttpMiddleware());
  const defaultJsonParser = bodyParser.json();
  const defaultUrlencodedParser = bodyParser.urlencoded({ extended: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isRemediationPath(req.path)) {
      next();
      return;
    }
    defaultJsonParser(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      defaultUrlencodedParser(req, res, next);
    });
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // HTTP hatalarını merkezi olarak yönet.
  app.useGlobalFilters(new GlobalExceptionFilter());

  await app.listen(process.env.PORT ?? 3004);
}

void bootstrap();