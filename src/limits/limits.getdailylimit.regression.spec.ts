import { ForbiddenException } from '@nestjs/common';
import { LimitsService } from './limits.service';
import { PrismaService } from '../prisma/prisma.service';

describe('LimitsService.getDailyLimit signature guard (#1413)', () => {
  const buildService = (findUnique: jest.Mock): LimitsService => {
    const service = new LimitsService();
    (service as any).prisma = {
      walletLimit: { findUnique },
    } as unknown as PrismaService;
    return service;
  };

  it('keeps the private async getDailyLimit(walletId: string): Promise<number> declaration', () => {
    const source = LimitsService.prototype.constructor.toString();
    expect(source).toContain(
      'private async getDailyLimit(walletId: string): Promise<number>',
    );
  });

  it('fails closed with ForbiddenException for empty or unauthorized input', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const service = buildService(findUnique);

    await expect(
      (service as any).getDailyLimit(''),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      (service as any).getDailyLimit('unauthorized-wallet'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(findUnique).toHaveBeenNthCalledWith(1, {
      where: { walletId: '' },
      select: { dailyLimit: true },
    });
    expect(findUnique).toHaveBeenNthCalledWith(2, {
      where: { walletId: 'unauthorized-wallet' },
      select: { dailyLimit: true },
    });
  });

  it('returns the configured daily limit as a number', async () => {
    const findUnique = jest.fn().mockResolvedValue({ dailyLimit: '250.50' });
    const service = buildService(findUnique);

    await expect(
      (service as any).getDailyLimit('wallet-1'),
    ).resolves.toBe(250.5);
  });
});
