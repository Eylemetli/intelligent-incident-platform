import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
import type { HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { HealthController } from './health.controller';

describe('OrderService HealthController (Controlled Failure Marker)', () => {
  const originalPath = process.env.CONTROLLED_FAILURE_MARKER_PATH;
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'order-health-'));
  });

  afterEach(() => {
    if (originalPath === undefined) {
      delete process.env.CONTROLLED_FAILURE_MARKER_PATH;
    } else {
      process.env.CONTROLLED_FAILURE_MARKER_PATH = originalPath;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns 200 ok when marker file does not exist', () => {
    process.env.CONTROLLED_FAILURE_MARKER_PATH = join(tempDir, 'missing-marker');
    const controller = new HealthController(
      { check: jest.fn().mockResolvedValue({ status: 'ok' }) } as unknown as HealthCheckService,
      {} as TypeOrmHealthIndicator,
    );
    expect(controller.liveness().status).toBe('ok');
    expect(() => controller.readiness()).not.toThrow();
  });

  it('throws 503 on readiness while keeping liveness 200 when marker file exists', () => {
    const marker = join(tempDir, 'controlled-failure');
    writeFileSync(marker, '1');
    process.env.CONTROLLED_FAILURE_MARKER_PATH = marker;

    const controller = new HealthController(
      { check: jest.fn() } as unknown as HealthCheckService,
      {} as TypeOrmHealthIndicator,
    );
    expect(controller.liveness().status).toBe('ok');
    expect(() => controller.readiness()).toThrow(ServiceUnavailableException);
  });
});
