import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    INestApplication,
    Post,
    UseFilters,
    UseGuards,
    UseInterceptors,
    UsePipes,
    ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as bodyParser from 'body-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { RemediationInternalGuard } from '../auth/guards/remediation-internal.guard';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { AuthorizeRemediationDto, ReportAcceptedDto } from './dto/remediations.dto';
import { RemediationHttpExceptionFilter } from './filters/remediation-http-exception.filter';
import { NoStoreInterceptor } from './interceptors/no-store.interceptor';
import {
    createRemediationHttpMiddleware,
    isRemediationPath,
    REMEDIATION_ROUTE_PREFIX,
} from './middleware/remediation-http.middleware';
import { EmptyClaimBodyPipe } from './pipes/empty-claim-body.pipe';

let claimCalls = 0;

@Controller('internal/remediations')
@UseGuards(RemediationInternalGuard)
@UseFilters(RemediationHttpExceptionFilter)
@UseInterceptors(NoStoreInterceptor)
class TestRemediationController {
    @Post('authorize')
    @HttpCode(HttpStatus.OK)
    authorize(@Body() dto: AuthorizeRemediationDto) {
        return { ok: true, targetService: dto.targetService };
    }

    @Post('claim')
    @HttpCode(HttpStatus.OK)
    @UsePipes(EmptyClaimBodyPipe)
    claim(@Body() _body: unknown) {
        claimCalls += 1;
        return { ok: true };
    }

    @Post('accepted')
    @HttpCode(HttpStatus.OK)
    accepted(@Body() _dto: ReportAcceptedDto) {
        return { ok: true };
    }

    @Post('boom')
    boom() {
        throw new Error('sensitive-db-password-leak');
    }
}

@Controller('test-unrelated')
class TestUnrelatedController {
    @Post('check')
    check(@Body() dto: AuthorizeRemediationDto) {
        return { ok: true, targetService: dto.targetService };
    }

    @Post('form')
    @HttpCode(HttpStatus.OK)
    form(@Body() body: Record<string, unknown>) {
        return { ok: true, body };
    }
}

@Controller('internal/remediations-other')
class TestPrefixIsolationController {
    @Post('check')
    check(@Body() dto: AuthorizeRemediationDto) {
        return { ok: true, targetService: dto.targetService };
    }
}

function sendRawHttpRequest(options: {
    port: number;
    path: string;
    headers: Record<string, string>;
    body?: string | Buffer;
}): Promise<{
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
    sentHeaders: Record<string, string>;
}> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: '127.0.0.1',
                port: options.port,
                path: options.path,
                method: 'POST',
                headers: options.headers,
            },
            (res) => {
                const chunks: Buffer[] = [];
                res.on('data', (chunk: Buffer) => chunks.push(chunk));
                res.on('end', () => {
                    resolve({
                        status: res.statusCode ?? 0,
                        headers: res.headers,
                        body: Buffer.concat(chunks).toString('utf8'),
                        sentHeaders: { ...options.headers },
                    });
                });
            },
        );
        req.on('error', reject);
        if (options.body !== undefined) {
            req.write(options.body);
        }
        req.end();
    });
}

describe('Remediation HTTP Validation Layer (Integration)', () => {
    let app: NestExpressApplication;
    let port: number;
    const validKey = 'r'.repeat(32);
    const validUuid = '550e8400-e29b-41d4-a716-446655440001';
    const validToken = 'a'.repeat(64);

    beforeAll(async () => {
        const mod = await Test.createTestingModule({
            controllers: [
                TestRemediationController,
                TestUnrelatedController,
                TestPrefixIsolationController,
            ],
            providers: [
                RemediationInternalGuard,
                {
                    provide: ConfigService,
                    useValue: {
                        get: (k: string) =>
                            k === 'REMEDIATION_SERVICE_KEY'
                                ? validKey
                                : k === 'INTERNAL_SERVICE_KEY'
                                  ? 'i'.repeat(32)
                                  : k === 'JWT_SECRET'
                                    ? 'j'.repeat(32)
                                    : undefined,
                    },
                },
            ],
        }).compile();

        app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
        app.use(helmet());
        app.use((req: Request, res: Response, next: NextFunction) => {
            if (isRemediationPath(req.path)) {
                res.setHeader('Cache-Control', 'no-store');
            }
            next();
        });
        app.enableCors({
            origin: 'http://localhost:3000',
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization'],
            credentials: false,
        });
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
        await app.listen(0, '127.0.0.1');
        port = (app.getHttpServer().address() as AddressInfo).port;
    });

    beforeEach(() => {
        claimCalls = 0;
    });

    afterAll(async () => {
        await app.close();
    });

    describe('Valid Requests', () => {
        it('accepts genuinely absent claim body with Cache-Control: no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ ok: true });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('accepts empty application/json object {} for claim', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send({});

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ ok: true });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('accepts valid authorization DTO with Cache-Control: no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/authorize')
                .set('X-Remediation-Service-Key', validKey)
                .send({
                    incidentId: validUuid,
                    targetService: 'order-service',
                    action: 'deployment_restart',
                    idempotencyKey: 'idem-1',
                });

            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
        });

        it('accepts valid application/json with charset=utf-8 parameter', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/authorize')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json; charset=utf-8')
                .send(
                    JSON.stringify({
                        incidentId: validUuid,
                        targetService: 'order-service',
                        action: 'deployment_restart',
                        idempotencyKey: 'idem-charset-1',
                    }),
                );

            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
        });
    });

    describe('Unsupported Media Types', () => {
        const expected415 = {
            statusCode: 415,
            error: 'Unsupported Media Type',
            message: 'Invalid remediation request',
        };

        it('rejects non-empty text/plain claim body with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'text/plain')
                .send('unexpected=payload');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects non-empty application/xml claim body with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/xml')
                .send('<claim>unexpected</claim>');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects non-empty application/x-www-form-urlencoded claim body with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/x-www-form-urlencoded')
                .send('unexpected=payload');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects non-empty body with genuinely missing Content-Type via node:http with 415', async () => {
            const payload = 'unexpected=payload';
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Length': String(Buffer.byteLength(payload)),
                },
                body: payload,
            });

            expect(res.sentHeaders['content-type']).toBeUndefined();
            expect(res.sentHeaders['Content-Type']).toBeUndefined();
            expect(res.status).toBe(415);
            expect(JSON.parse(res.body)).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects unsupported Content-Type with chunked Transfer-Encoding via node:http with 415', async () => {
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Type': 'text/plain',
                    'Transfer-Encoding': 'chunked',
                },
                body: 'unexpected-chunked-body',
            });

            expect(res.sentHeaders['Transfer-Encoding']).toBe('chunked');
            expect(res.status).toBe(415);
            expect(JSON.parse(res.body)).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });
    });

    describe('Invalid JSON & Sanitization', () => {
        const expected400 = {
            statusCode: 400,
            error: 'Bad Request',
            message: 'Invalid remediation request',
        };

        it('rejects malformed JSON containing sensitive marker with 400, no-store, and no marker leak', async () => {
            const sensitiveMarker = 'SYNTHETIC_SECRET_MARKER_XYZ';
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send(`{"claimToken":"${sensitiveMarker}"`);

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(JSON.stringify(res.body)).not.toContain(sensitiveMarker);
            expect(claimCalls).toBe(0);
        });

        it('rejects JSON null claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('null');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects JSON string claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('"hello"');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects JSON number claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('123');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects JSON boolean claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('true');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects empty JSON array [] claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('[]');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects non-empty JSON array claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('[{"a":1}]');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects non-empty JSON object claim body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send({ unexpected: 'x' });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects oversized JSON payload (>100kb) with 413 and no-store', async () => {
            const oversized = JSON.stringify({ pad: 'x'.repeat(110 * 1024) });
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send(oversized);

            expect(res.status).toBe(413);
            expect(res.body).toEqual({
                statusCode: 413,
                error: 'Payload Too Large',
                message: 'Invalid remediation request',
            });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('sanitizes unknown property names and claimToken values on DTO 400', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/accepted')
                .set('X-Remediation-Service-Key', validKey)
                .send({
                    claimToken: validToken,
                    SECRET_LEAK_PROP: 'sensitive-value',
                });

            expect(res.status).toBe(400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(res.body).toEqual(expected400);
            expect(JSON.stringify(res.body)).not.toContain('SECRET_LEAK_PROP');
            expect(JSON.stringify(res.body)).not.toContain(validToken);
        });

        it('sanitizes 500 errors without leaking internal messages', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/boom')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(res.status).toBe(500);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(JSON.stringify(res.body)).not.toContain('sensitive-db-password-leak');
        });
    });

    describe('Regression Isolation', () => {
        it('preserves existing global ValidationPipe behavior on unrelated JSON endpoints', async () => {
            const res = await request(app.getHttpServer())
                .post('/test-unrelated/check')
                .send({ incidentId: 'bad', UNRELATED_PROP: 'x' });

            expect(res.status).toBe(400);
            expect(JSON.stringify(res.body)).toContain('UNRELATED_PROP');
        });

        it('preserves form-urlencoded parsing on unrelated endpoints', async () => {
            const res = await request(app.getHttpServer())
                .post('/test-unrelated/form')
                .set('Content-Type', 'application/x-www-form-urlencoded')
                .send('foo=bar&baz=1');

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ ok: true, body: { foo: 'bar', baz: '1' } });
        });

        it('preserves authentication rejection (401) with no-store on remediation endpoints', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .send();

            expect(res.status).toBe(401);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });
    });

    describe('Additional Parser & Security Hardening', () => {
        const expected415 = {
            statusCode: 415,
            error: 'Unsupported Media Type',
            message: 'Invalid remediation request',
        };
        const expected400 = {
            statusCode: 400,
            error: 'Bad Request',
            message: 'Invalid remediation request',
        };

        it('rejects unsupported charset parameter with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json; charset=iso-8859-1')
                .send('{}');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(res.headers['x-content-type-options']).toBe('nosniff');
            expect(claimCalls).toBe(0);
        });

        it('rejects malformed charset parameter with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json; charset=')
                .send('{}');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects unsupported Content-Encoding (gzip) with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .set('Content-Encoding', 'gzip')
                .send('{}');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects invalid UTF-8 bytes with 400 and no-store', async () => {
            const invalidUtf8 = Buffer.from([0x7b, 0xff, 0x7d]);
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Type': 'application/json',
                    'Content-Length': String(invalidUtf8.length),
                },
                body: invalidUtf8,
            });

            expect(res.status).toBe(400);
            expect(JSON.parse(res.body)).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(res.headers['x-content-type-options']).toBe('nosniff');
            expect(claimCalls).toBe(0);
        });

        it('rejects whitespace-only JSON body with 400 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('   \n\t ');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects oversized chunked JSON request with 413 and no-store', async () => {
            const oversized = JSON.stringify({ pad: 'x'.repeat(110 * 1024) });
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Type': 'application/json',
                    'Transfer-Encoding': 'chunked',
                },
                body: oversized,
            });

            expect(res.status).toBe(413);
            expect(JSON.parse(res.body)).toEqual({
                statusCode: 413,
                error: 'Payload Too Large',
                message: 'Invalid remediation request',
            });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('accepts valid chunked JSON request ({}) with 200 and no-store', async () => {
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Type': 'application/json',
                    'Transfer-Encoding': 'chunked',
                },
                body: '{}',
            });

            expect(res.status).toBe(200);
            expect(JSON.parse(res.body)).toEqual({ ok: true });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('accepts empty chunked request on claim with 200 and no-store', async () => {
            const res = await sendRawHttpRequest({
                port,
                path: '/internal/remediations/claim',
                headers: {
                    'X-Remediation-Service-Key': validKey,
                    'Content-Type': 'application/json',
                    'Transfer-Encoding': 'chunked',
                },
                body: '',
            });

            expect(res.status).toBe(200);
            expect(JSON.parse(res.body)).toEqual({ ok: true });
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('handles client-aborted request without handler execution or unhandled errors', async () => {
            await new Promise<void>((resolve) => {
                const req = http.request({
                    hostname: '127.0.0.1',
                    port,
                    path: '/internal/remediations/claim',
                    method: 'POST',
                    headers: {
                        'X-Remediation-Service-Key': validKey,
                        'Content-Type': 'application/json',
                        'Content-Length': '100',
                    },
                });
                req.on('error', () => resolve());
                req.write('{"partial":');
                req.destroy();
                setTimeout(resolve, 50);
            });

            expect(claimCalls).toBe(0);
        });

        it('isolates remediation route prefix from /internal/remediations-other', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations-other/check')
                .send({ incidentId: 'bad', UNRELATED_PROP: 'x' });

            expect(res.status).toBe(400);
            expect(JSON.stringify(res.body)).toContain('UNRELATED_PROP');
        });

        it('sanitizes missing required authorization field on 400', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/authorize')
                .set('X-Remediation-Service-Key', validKey)
                .send({
                    targetService: 'order-service',
                    action: 'deployment_restart',
                });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
        });

        it('sanitizes incorrect authorization field type on 400', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/authorize')
                .set('X-Remediation-Service-Key', validKey)
                .send({
                    incidentId: 12345,
                    targetService: 'order-service',
                    action: 'deployment_restart',
                    idempotencyKey: 'idem-1',
                });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
        });

        it('sanitizes invalid claimToken without unknown properties on 400', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/accepted')
                .set('X-Remediation-Service-Key', validKey)
                .send({
                    claimToken: 'short-invalid-token',
                });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(expected400);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(JSON.stringify(res.body)).not.toContain('short-invalid-token');
        });

        it('rejects invalid remediation authentication key with 401 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', 'x'.repeat(32))
                .send();

            expect(res.status).toBe(401);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('returns exact sanitized 500 response with no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/boom')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(res.status).toBe(500);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(res.body).toEqual({
                statusCode: 500,
                message: 'Internal server error',
            });
        });

        it('enforces remediation protection on uppercase /INTERNAL/REMEDIATIONS/claim', async () => {
            const okRes = await request(app.getHttpServer())
                .post('/INTERNAL/REMEDIATIONS/claim')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(okRes.status).toBe(200);
            expect(okRes.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);

            const badRes = await request(app.getHttpServer())
                .post('/INTERNAL/REMEDIATIONS/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json')
                .send('null');

            expect(badRes.status).toBe(400);
            expect(badRes.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('enforces remediation protection on mixed-case /Internal/Remediations/claim', async () => {
            const res = await request(app.getHttpServer())
                .post('/Internal/Remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('enforces remediation protection on trailing slash and query-string requests', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim/?foo=bar')
                .set('X-Remediation-Service-Key', validKey)
                .send();

            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('rejects duplicate charset parameters with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json; charset=utf-8; charset=utf-8')
                .send('{}');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('rejects single-quoted charset parameter with 415 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', "application/json; charset='utf-8'")
                .send('{}');

            expect(res.status).toBe(415);
            expect(res.body).toEqual(expected415);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(0);
        });

        it('accepts double-quoted UTF-8 charset parameter with 200 and no-store', async () => {
            const res = await request(app.getHttpServer())
                .post('/internal/remediations/claim')
                .set('X-Remediation-Service-Key', validKey)
                .set('Content-Type', 'application/json; charset="utf-8"')
                .send('{}');

            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(claimCalls).toBe(1);
        });

        it('rejects framed request when parser stub skips without populating req.body', () => {
            const middleware = createRemediationHttpMiddleware((_req, _res, cb) => cb());
            const req = {
                headers: {
                    'content-type': 'application/json',
                    'content-length': '2',
                },
                body: undefined,
            } as unknown as Request;
            const statusMock = jest.fn().mockReturnThis();
            const jsonMock = jest.fn();
            const setHeaderMock = jest.fn();
            const res = {
                setHeader: setHeaderMock,
                status: statusMock,
                json: jsonMock,
            } as unknown as Response;
            const next = jest.fn();

            middleware(req, res, next);

            expect(setHeaderMock).toHaveBeenCalledWith('Cache-Control', 'no-store');
            expect(statusMock).toHaveBeenCalledWith(400);
            expect(jsonMock).toHaveBeenCalledWith({
                statusCode: 400,
                error: 'Bad Request',
                message: 'Invalid remediation request',
            });
            expect(next).not.toHaveBeenCalled();
        });

        it('sets Cache-Control: no-store on CORS preflight OPTIONS for remediation routes without affecting unrelated routes', async () => {
            const remRes = await request(app.getHttpServer())
                .options('/internal/remediations/claim')
                .set('Origin', 'http://localhost:3000')
                .set('Access-Control-Request-Method', 'POST');

            expect(remRes.status).toBe(204);
            expect(remRes.headers['cache-control']).toBe('no-store');

            const unrelatedRes = await request(app.getHttpServer())
                .options('/test-unrelated/check')
                .set('Origin', 'http://localhost:3000')
                .set('Access-Control-Request-Method', 'POST');

            expect(unrelatedRes.status).toBe(204);
            expect(unrelatedRes.headers['cache-control']).toBeUndefined();
        });
    });
});
