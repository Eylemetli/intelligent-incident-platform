import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;

  const healthService = {
    check: jest.fn(),
  };

  const dbIndicator = {
    pingCheck: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [HealthController],
        providers: [
          {
            provide: HealthCheckService,
            useValue: healthService,
          },
          {
            provide: TypeOrmHealthIndicator,
            useValue: dbIndicator,
          },
        ],
      }).compile();

    controller = module.get<HealthController>(
      HealthController,
    );
  });

  it('controller oluşturulmalı', () => {
    expect(controller).toBeDefined();
  });

  describe('liveness', () => {
    it('uygulama ayaktaysa ok dönmeli', () => {
      const result = controller.liveness();

      expect(result).toEqual({
        status: 'ok',
        service: 'incident-service',
        timestamp: expect.any(String),
      });

      expect(
        Number.isNaN(Date.parse(result.timestamp)),
      ).toBe(false);
    });

    it('veritabanı kontrolü yapmamalı', () => {
      controller.liveness();

      expect(healthService.check).not.toHaveBeenCalled();
      expect(dbIndicator.pingCheck).not.toHaveBeenCalled();
    });
  });

  describe('readiness', () => {
    it('veritabanı çalışıyorsa başarılı sonuç dönmeli', async () => {
      const expectedResult = {
        status: 'ok',
        info: {
          database: { status: 'up' },
        },
        error: {},
        details: {
          database: { status: 'up' },
        },
      };

      dbIndicator.pingCheck.mockResolvedValue({
        database: { status: 'up' },
      });

      healthService.check.mockImplementation(
        async (checks: Array<() => Promise<unknown>>) => {
          await Promise.all(
            checks.map((check) => check()),
          );

          return expectedResult;
        },
      );

      const result = await controller.readiness();

      expect(result).toEqual(expectedResult);

      expect(dbIndicator.pingCheck).toHaveBeenCalledWith(
        'database',
        { timeout: 2000 },
      );

      expect(healthService.check).toHaveBeenCalledTimes(1);
    });

    it('veritabanı erişilemezse 503 hatasını iletmeli', async () => {
      const error = new ServiceUnavailableException(
        'Database unavailable',
      );

      healthService.check.mockRejectedValue(error);

      await expect(
        controller.readiness(),
      ).rejects.toBe(error);
    });
  });

  describe('general health check', () => {
    it('readiness kontrolünü kullanmalı', async () => {
      const expectedResult = {
        status: 'ok',
        info: {
          database: { status: 'up' },
        },
        error: {},
        details: {
          database: { status: 'up' },
        },
      };

      healthService.check.mockResolvedValue(
        expectedResult,
      );

      const result = await controller.check();

      expect(result).toEqual(expectedResult);

      expect(healthService.check).toHaveBeenCalledTimes(1);
    });

    it('readiness başarısızsa hatayı iletmeli', async () => {
      const error = new ServiceUnavailableException(
        'Database unavailable',
      );

      healthService.check.mockRejectedValue(error);

      await expect(
        controller.check(),
      ).rejects.toBe(error);
    });
  });
});