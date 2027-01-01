import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as bodyParser from 'body-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import request from 'supertest';
import { RemediationInternalGuard } from '../auth/guards/remediation-internal.guard';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import {
  RemediationAction,
  RemediationStatus,
} from './entities/remediation-attempt.entity';
import {
  createRemediationHttpMiddleware,
  isRemediationPath,
  REMEDIATION_ROUTE_PREFIX,
} from './middleware/remediation-http.middleware';
import { RemediationEvidenceProvider } from './remediation-evidence.provider';
import { RemediationExecutionProvider } from './remediation-execution.provider';
import { RemediationsController } from './remediations.controller';
import { RemediationsService } from './remediations.service';
import type { SafeRemediationAttempt } from './remediations.types';

describe('RemediationsController (HTTP Integration)', () => {
  let app: NestExpressApplication;
  const validKey = 'r'.repeat(32);
  const internalKey = 'i'.repeat(32);
  const validId = '550e8400-e29b-41d4-a716-446655440001';
  const incidentId = '550e8400-e29b-41d4-a716-446655440002';

  const safeAttempt: SafeRemediationAttempt = {
    id: validId,
    incidentId,
    targetService: 'order-service',
    action: RemediationAction.DEPLOYMENT_RESTART,
    attemptNumber: 1,
    status: RemediationStatus.FAILED,
    failureCode: 'K8S_NOT_FOUND',
    restartRequestedAt: null,
    leaseExpiresAt: null,
    completedAt: new Date('2027-01-01T12:00:00.000Z'),
    createdAt: new Date('2027-01-01T11:59:00.000Z'),
    updatedAt: new Date('2027-01-01T12:00:00.000Z'),
  };

  const mockRemediationsService = {
    getCandidates: jest.fn(),
    getAttemptById: jest.fn<Promise<SafeRemediationAttempt>, [string]>(),
    authorize: jest.fn(),
    claim: jest.fn(),
    reportAccepted: jest.fn(),
    reportFailed: jest.fn(),
    reportAmbiguous: jest.fn(),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [RemediationsController],
      providers: [
        RemediationInternalGuard,
        RemediationEvidenceProvider,
        RemediationExecutionProvider,
        {
          provide: RemediationsService,
          useValue: mockRemediationsService,
        },
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) =>
              k === 'REMEDIATION_SERVICE_KEY'
                ? validKey
                : k === 'INTERNAL_SERVICE_KEY'
                  ? internalKey
                  : k === 'JWT_SECRET'
                    ? 'j'.repeat(32)
                    : k === 'REMEDIATION_ENABLED'
                      ? true
                      : undefined,
          },
        },
      ],
    }).compile();

    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    app.use(helmet());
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
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /internal/remediations/candidates returns candidates with 200 and no-store before :id route', async () => {
    const candidates = [
      {
        incidentId,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: `rem:${incidentId}:1`,
      },
    ];
    mockRemediationsService.getCandidates.mockResolvedValueOnce(candidates);

    const res = await request(app.getHttpServer())
      .get('/internal/remediations/candidates')
      .set('X-Remediation-Service-Key', validKey);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual(candidates);
    expect(mockRemediationsService.getAttemptById).not.toHaveBeenCalled();
  });

  it('retrieves an existing remediation attempt with 200 and no-store while remediation is disabled', async () => {
    mockRemediationsService.getAttemptById.mockResolvedValueOnce(safeAttempt);

    const res = await request(app.getHttpServer())
      .get(`/internal/remediations/${validId}`)
      .set('X-Remediation-Service-Key', validKey);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      id: validId,
      incidentId,
      targetService: 'order-service',
      action: RemediationAction.DEPLOYMENT_RESTART,
      attemptNumber: 1,
      status: RemediationStatus.FAILED,
      failureCode: 'K8S_NOT_FOUND',
      restartRequestedAt: null,
      leaseExpiresAt: null,
      completedAt: '2027-01-01T12:00:00.000Z',
      createdAt: '2027-01-01T11:59:00.000Z',
      updatedAt: '2027-01-01T12:00:00.000Z',
    });
    expect(res.body).not.toHaveProperty('claimToken');
    expect(res.body).not.toHaveProperty('claimTokenHash');
    expect(res.body).not.toHaveProperty('idempotencyKey');
    expect(res.body).not.toHaveProperty('failureReason');
    expect(mockRemediationsService.getAttemptById).toHaveBeenCalledTimes(1);
    expect(mockRemediationsService.getAttemptById).toHaveBeenCalledWith(validId);
    expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
    expect(mockRemediationsService.claim).not.toHaveBeenCalled();
  });

  it('returns sanitized 404 with no-store when attempt does not exist', async () => {
    mockRemediationsService.getAttemptById.mockRejectedValueOnce(
      new NotFoundException('Remediation attempt not found'),
    );

    const res = await request(app.getHttpServer())
      .get(`/internal/remediations/${validId}`)
      .set('X-Remediation-Service-Key', validKey);

    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      statusCode: 404,
      message: 'Not Found',
    });
  });

  it('returns sanitized 400 with no-store for invalid UUID', async () => {
    const res = await request(app.getHttpServer())
      .get('/internal/remediations/not-a-uuid')
      .set('X-Remediation-Service-Key', validKey);

    expect(res.status).toBe(400);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Invalid remediation request',
    });
    expect(mockRemediationsService.getAttemptById).not.toHaveBeenCalled();
  });

  it('returns 401 with no-store when remediation authentication key is missing', async () => {
    const res = await request(app.getHttpServer()).get(
      `/internal/remediations/${validId}`,
    );

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(mockRemediationsService.getAttemptById).not.toHaveBeenCalled();
  });

  it('returns 401 with no-store when remediation authentication key is invalid', async () => {
    const res = await request(app.getHttpServer())
      .get(`/internal/remediations/${validId}`)
      .set('X-Remediation-Service-Key', 'x'.repeat(32));

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(mockRemediationsService.getAttemptById).not.toHaveBeenCalled();
  });

  it('rejects INTERNAL_SERVICE_KEY with 401 and no-store', async () => {
    const res = await request(app.getHttpServer())
      .get(`/internal/remediations/${validId}`)
      .set('X-Internal-Service-Key', internalKey)
      .set('X-Remediation-Service-Key', internalKey);

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(mockRemediationsService.getAttemptById).not.toHaveBeenCalled();
  });

  it('returns sanitized 500 with no-store on unexpected database error', async () => {
    mockRemediationsService.getAttemptById.mockRejectedValueOnce(
      new Error('pg: connection refused at 10.0.0.5:5432'),
    );

    const res = await request(app.getHttpServer())
      .get(`/internal/remediations/${validId}`)
      .set('X-Remediation-Service-Key', validKey);

    expect(res.status).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.5');
  });

  describe('POST /internal/remediations/authorize', () => {
    const validAuthorizeBody = {
      incidentId,
      targetService: 'order-service',
      action: RemediationAction.DEPLOYMENT_RESTART,
      idempotencyKey: 'idem-auth-1',
    };

    it('fails closed with 503 and no-store when trusted evidence is unavailable (even with REMEDIATION_ENABLED=true)', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/remediations/authorize')
        .set('X-Remediation-Service-Key', validKey)
        .send(validAuthorizeBody);

      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        statusCode: 503,
        message: 'Request failed',
      });
      expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
    });

    it('rejects missing authentication with 401 and no-store', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/remediations/authorize')
        .send(validAuthorizeBody);

      expect(res.status).toBe(401);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
    });

    it('rejects caller-provided evidence and unknown fields with sanitized 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/remediations/authorize')
        .set('X-Remediation-Service-Key', validKey)
        .send({
          ...validAuthorizeBody,
          evidence: { livenessOk: false },
          now: '2027-01-01T00:00:00Z',
        });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Invalid remediation request',
      });
      expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
    });

    it('rejects invalid authorization DTO with sanitized 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/remediations/authorize')
        .set('X-Remediation-Service-Key', validKey)
        .send({
          incidentId: 'not-a-uuid',
          targetService: 'unknown-service',
        });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Invalid remediation request',
      });
      expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
    });
  });

  describe('POST /internal/remediations/:id/claim', () => {
    it('fails closed with 503 and no-store for empty JSON object {} when trusted evidence is unavailable', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .set('Content-Type', 'application/json')
        .send({});

      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        statusCode: 503,
        message: 'Request failed',
      });
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });

    it('fails closed with 503 and no-store for genuinely absent claim body when trusted evidence is unavailable', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .send();

      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });

    it('rejects invalid UUID with sanitized 400 and no-store', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/remediations/not-a-uuid/claim')
        .set('X-Remediation-Service-Key', validKey)
        .send();

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });

    it('rejects non-empty claim body with sanitized 400 and no-store', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .set('Content-Type', 'application/json')
        .send({ unexpected: true });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });

    it('rejects empty and non-empty arrays on claim with sanitized 400 and no-store', async () => {
      const emptyArr = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .set('Content-Type', 'application/json')
        .send('[]');

      expect(emptyArr.status).toBe(400);
      expect(emptyArr.headers['cache-control']).toBe('no-store');

      const nonEmptyArr = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .set('Content-Type', 'application/json')
        .send('[1]');

      expect(nonEmptyArr.status).toBe(400);
      expect(nonEmptyArr.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });

    it('rejects framed non-empty text/plain request with 415 and no-store (skipped-parser regression)', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .set('Content-Type', 'text/plain')
        .send('non-empty-framed-body');

      expect(res.status).toBe(415);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
    });
  });

  describe('Outcome Reporting Endpoints (accepted, failed, ambiguous)', () => {
    const validClaimToken = 'a'.repeat(64);

    const outcomeCases = [
      {
        endpoint: 'accepted',
        validBody: { claimToken: validClaimToken },
      },
      {
        endpoint: 'failed',
        validBody: { claimToken: validClaimToken, failureCode: 'K8S_FORBIDDEN' },
      },
      {
        endpoint: 'ambiguous',
        validBody: {
          claimToken: validClaimToken,
          failureCode: 'K8S_REQUEST_TIMEOUT',
        },
      },
    ];

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint fails closed with 503 and no-store when execution verification is unavailable',
      async ({ endpoint, validBody }) => {
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/${validId}/${endpoint}`)
          .set('X-Remediation-Service-Key', validKey)
          .send(validBody);

        expect(res.status).toBe(503);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
          statusCode: 503,
          message: 'Request failed',
        });
        expect(mockRemediationsService.reportAccepted).not.toHaveBeenCalled();
        expect(mockRemediationsService.reportFailed).not.toHaveBeenCalled();
        expect(mockRemediationsService.reportAmbiguous).not.toHaveBeenCalled();
      },
    );

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint rejects missing/invalid auth with 401 and no-store',
      async ({ endpoint, validBody }) => {
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/${validId}/${endpoint}`)
          .set('X-Remediation-Service-Key', 'x'.repeat(32))
          .send(validBody);

        expect(res.status).toBe(401);
        expect(res.headers['cache-control']).toBe('no-store');
      },
    );

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint rejects invalid UUID with sanitized 400',
      async ({ endpoint, validBody }) => {
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/not-a-uuid/${endpoint}`)
          .set('X-Remediation-Service-Key', validKey)
          .send(validBody);

        expect(res.status).toBe(400);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
          statusCode: 400,
          error: 'Bad Request',
          message: 'Invalid remediation request',
        });
      },
    );

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint rejects invalid claimToken format without reflecting it',
      async ({ endpoint, validBody }) => {
        const badToken = 'bad-token-secret-123';
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/${validId}/${endpoint}`)
          .set('X-Remediation-Service-Key', validKey)
          .send({ ...validBody, claimToken: badToken });

        expect(res.status).toBe(400);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(JSON.stringify(res.body)).not.toContain(badToken);
      },
    );

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint rejects unknown fields and raw failureReason',
      async ({ endpoint, validBody }) => {
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/${validId}/${endpoint}`)
          .set('X-Remediation-Service-Key', validKey)
          .send({
            ...validBody,
            failureReason: 'raw-k8s-secret-error',
            completedAt: '2027-01-01T00:00:00Z',
          });

        expect(res.status).toBe(400);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(JSON.stringify(res.body)).not.toContain('failureReason');
        expect(JSON.stringify(res.body)).not.toContain('raw-k8s-secret-error');
      },
    );

    it('rejects ambiguous failureCode on POST /internal/remediations/:id/failed', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/failed`)
        .set('X-Remediation-Service-Key', validKey)
        .send({
          claimToken: validClaimToken,
          failureCode: 'K8S_REQUEST_TIMEOUT',
        });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.reportFailed).not.toHaveBeenCalled();
    });

    it('rejects definitive failureCode on POST /internal/remediations/:id/ambiguous', async () => {
      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/ambiguous`)
        .set('X-Remediation-Service-Key', validKey)
        .send({
          claimToken: validClaimToken,
          failureCode: 'K8S_FORBIDDEN',
        });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mockRemediationsService.reportAmbiguous).not.toHaveBeenCalled();
    });

    it.each(outcomeCases)(
      'POST /internal/remediations/:id/$endpoint rejects missing auth with 401 and no-store',
      async ({ endpoint, validBody }) => {
        const res = await request(app.getHttpServer())
          .post(`/internal/remediations/${validId}/${endpoint}`)
          .send(validBody);

        expect(res.status).toBe(401);
        expect(res.headers['cache-control']).toBe('no-store');
      },
    );

    it('rejects duplicate X-Remediation-Service-Key headers with 401 and no-store', async () => {
      const res = await request(app.getHttpServer())
        .get(`/internal/remediations/${validId}`)
        .set('X-Remediation-Service-Key', [validKey, validKey]);

      expect(res.status).toBe(401);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('passes typed identity context to RemediationEvidenceProvider and RemediationExecutionProvider', async () => {
      const evidenceSpy = jest.spyOn(
        app.get(RemediationEvidenceProvider),
        'getTrustedEvidence',
      );
      const executionSpy = jest.spyOn(
        app.get(RemediationExecutionProvider),
        'verifyOutcome',
      );

      await request(app.getHttpServer())
        .post('/internal/remediations/authorize')
        .set('X-Remediation-Service-Key', validKey)
        .send({
          incidentId,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-ctx-1',
        });

      expect(evidenceSpy).toHaveBeenCalledWith({
        operation: 'authorize',
        incidentId,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
      });

      await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .send({});

      expect(evidenceSpy).toHaveBeenCalledWith({
        operation: 'claim',
        attemptId: validId,
      });

      await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/failed`)
        .set('X-Remediation-Service-Key', validKey)
        .send({
          claimToken: validClaimToken,
          failureCode: 'K8S_FORBIDDEN',
        });

      expect(executionSpy).toHaveBeenCalledWith({
        attemptId: validId,
        outcome: 'failed',
        failureCode: 'K8S_FORBIDDEN',
        claimToken: validClaimToken,
      });
    });

    it('does not expose synthetic sensitive markers in HTTP responses or application logs', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      const syntheticSecret = 'SYNTHETIC_SECRET_TOKEN_999';

      const res = await request(app.getHttpServer())
        .post(`/internal/remediations/${validId}/accepted`)
        .set('X-Remediation-Service-Key', validKey)
        .send({
          claimToken: syntheticSecret,
          SECRET_PROP: syntheticSecret,
        });

      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(res.body)).not.toContain(syntheticSecret);
      expect(JSON.stringify(res.body)).not.toContain('SECRET_PROP');
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(consoleLogSpy).not.toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
      consoleLogSpy.mockRestore();
    });

    it('verifies GET 200 and fail-closed 503 on all five mutation endpoints when REMEDIATION_ENABLED=false', async () => {
      const disabledMod = await Test.createTestingModule({
        controllers: [RemediationsController],
        providers: [
          RemediationInternalGuard,
          RemediationEvidenceProvider,
          RemediationExecutionProvider,
          { provide: RemediationsService, useValue: mockRemediationsService },
          {
            provide: ConfigService,
            useValue: {
              get: (k: string) =>
                k === 'REMEDIATION_SERVICE_KEY'
                  ? validKey
                  : k === 'REMEDIATION_ENABLED'
                    ? false
                    : undefined,
            },
          },
        ],
      }).compile();
      const disabledApp = disabledMod.createNestApplication<NestExpressApplication>();
      await disabledApp.init();

      mockRemediationsService.getAttemptById.mockResolvedValueOnce(safeAttempt);
      const getRes = await request(disabledApp.getHttpServer())
        .get(`/internal/remediations/${validId}`)
        .set('X-Remediation-Service-Key', validKey);
      expect(getRes.status).toBe(200);

      const authRes = await request(disabledApp.getHttpServer())
        .post('/internal/remediations/authorize')
        .set('X-Remediation-Service-Key', validKey)
        .send({
          incidentId,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-disabled-1',
        });
      expect(authRes.status).toBe(503);

      const claimRes = await request(disabledApp.getHttpServer())
        .post(`/internal/remediations/${validId}/claim`)
        .set('X-Remediation-Service-Key', validKey)
        .send({});
      expect(claimRes.status).toBe(503);

      for (const [ep, body] of [
        ['accepted', { claimToken: validClaimToken }],
        ['failed', { claimToken: validClaimToken, failureCode: 'K8S_FORBIDDEN' }],
        ['ambiguous', { claimToken: validClaimToken, failureCode: 'K8S_REQUEST_TIMEOUT' }],
      ] as const) {
        const outRes = await request(disabledApp.getHttpServer())
          .post(`/internal/remediations/${validId}/${ep}`)
          .set('X-Remediation-Service-Key', validKey)
          .send(body);
        expect(outRes.status).toBe(503);
      }

      expect(mockRemediationsService.authorize).not.toHaveBeenCalled();
      expect(mockRemediationsService.claim).not.toHaveBeenCalled();
      expect(mockRemediationsService.reportAccepted).not.toHaveBeenCalled();
      expect(mockRemediationsService.reportFailed).not.toHaveBeenCalled();
      expect(mockRemediationsService.reportAmbiguous).not.toHaveBeenCalled();

      await disabledApp.close();
    });
  });
});
