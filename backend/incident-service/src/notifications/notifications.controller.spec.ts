import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';

import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';

describe('NotificationsController', () => {

  let controller: NotificationsController;

  const deliveryId = '550e8400-e29b-41d4-a716-446655440000';
  const lockId = '550e8400-e29b-41d4-a716-446655440001';

  const notificationsService = {
    claimDeliveriesForWorker: jest.fn(),
    renewLease: jest.fn(),
    markAsSent: jest.fn(),
    markAsFailed: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [NotificationsController],
        providers: [
          {
            provide: NotificationsService,
            useValue: notificationsService,
          },
        ],
      })
        .overrideGuard(InternalServiceGuard)
        .useValue({
          canActivate: jest.fn().mockReturnValue(true),
        })
        .compile();

    controller = module.get<NotificationsController>(
      NotificationsController,
    );
  });

  it('controller tanımlanmış olmalı', () => {
    expect(controller).toBeDefined();
  });

  describe('claim', () => {

    it('alınan bildirimleri döndürmeli', async () => {
      const deliveries = [
        {
          id: deliveryId,
          lockId,
          channel: 'email',
          eventType: 'opened',
        },
      ];

      notificationsService
        .claimDeliveriesForWorker
        .mockResolvedValue(deliveries);

      const result = await controller.claim();

      expect(result).toEqual(deliveries);

      expect(
        notificationsService.claimDeliveriesForWorker,
      ).toHaveBeenCalledTimes(1);
    });

    it('bildirim yoksa boş liste döndürmeli', async () => {
      notificationsService
        .claimDeliveriesForWorker
        .mockResolvedValue([]);

      expect(await controller.claim()).toEqual([]);
    });

    it('servis hatasını üst katmana iletmeli', async () => {
      notificationsService
        .claimDeliveriesForWorker
        .mockRejectedValue(new Error('Database error'));

      await expect(controller.claim())
        .rejects.toThrow('Database error');
    });
  });

  describe('renew', () => {

    it('kilit başarıyla yenilenmeli', async () => {
      notificationsService.renewLease
        .mockResolvedValue(true);

      const result = await controller.renew(
        deliveryId,
        { lockId },
      );

      expect(result).toEqual({ success: true });

      expect(notificationsService.renewLease)
        .toHaveBeenCalledWith(deliveryId, lockId);
    });

    it('kilit yenilenemezse ConflictException fırlatmalı', async () => {
      notificationsService.renewLease
        .mockResolvedValue(false);

      await expect(
        controller.renew(deliveryId, { lockId }),
      ).rejects.toThrow(ConflictException);
    });

    it('servis hatasını üst katmana iletmeli', async () => {
      notificationsService.renewLease
        .mockRejectedValue(new Error('Database error'));

      await expect(
        controller.renew(deliveryId, { lockId }),
      ).rejects.toThrow('Database error');
    });
  });

  describe('markAsSent', () => {

    it('bildirim başarıyla sent yapılmalı', async () => {
      notificationsService.markAsSent
        .mockResolvedValue(true);

      const result = await controller.markAsSent(
        deliveryId,
        { lockId },
      );

      expect(result).toEqual({ success: true });

      expect(notificationsService.markAsSent)
        .toHaveBeenCalledWith(deliveryId, lockId);
    });

    it('güncelleme başarısızsa ConflictException fırlatmalı', async () => {
      notificationsService.markAsSent
        .mockResolvedValue(false);

      await expect(
        controller.markAsSent(deliveryId, { lockId }),
      ).rejects.toThrow(ConflictException);
    });

    it('servis hatasını üst katmana iletmeli', async () => {
      notificationsService.markAsSent
        .mockRejectedValue(new Error('Database error'));

      await expect(
        controller.markAsSent(deliveryId, { lockId }),
      ).rejects.toThrow('Database error');
    });
  });

  describe('markAsFailed', () => {

    const dto = {
      lockId,
      errorMessage: 'TELEGRAM_SEND_FAILED',
    };

    it('bildirim başarıyla failed yapılmalı', async () => {
      notificationsService.markAsFailed
        .mockResolvedValue(true);

      const result = await controller.markAsFailed(
        deliveryId,
        dto,
      );

      expect(result).toEqual({ success: true });

      expect(notificationsService.markAsFailed)
        .toHaveBeenCalledWith(
          deliveryId,
          lockId,
          dto.errorMessage,
        );
    });

    it('güncelleme başarısızsa ConflictException fırlatmalı', async () => {
      notificationsService.markAsFailed
        .mockResolvedValue(false);

      await expect(
        controller.markAsFailed(deliveryId, dto),
      ).rejects.toThrow(ConflictException);
    });

    it('servis hatasını üst katmana iletmeli', async () => {
      notificationsService.markAsFailed
        .mockRejectedValue(new Error('Database error'));

      await expect(
        controller.markAsFailed(deliveryId, dto),
      ).rejects.toThrow('Database error');
    });
  });
});