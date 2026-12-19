import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { LimitsService, WalletLimits } from './limits.service';
import { PrismaService } from '../prisma/prisma.service';

describe('LimitsService.checkLimits amount validation', () => {
  let service: LimitsService;
  let prisma: {
    transaction: { findMany: jest.Mock };
    wallet: { findUnique: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      transaction: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ dailyLimit: 1000 }) },
    };
    service = new LimitsService(prisma as unknown as PrismaService);
  });

  it.each(['NaN', 'Infinity', '-1', '0'])(
    'rejects %s with BadRequestException before querying transactions',
    async (amount) => {
      await expect(service.checkLimits('wallet-1', amount)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    },
  );

  it('sums only parseable transaction amounts and skips unparseable rows', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      { id: 'tx-1', amount: '10' },
      { id: 'tx-2', amount: 'bogus' },
      { id: 'tx-3', amount: '5' },
    ]);

    const warnSpy = jest
      .spyOn((service as any).logger, 'warn')
      .mockImplementation(() => undefined);

    const result = await service.checkLimits('wallet-1', 1, 100);

    expect(result.dailyUsed).toBe(15);
    expect(Number.isFinite(result.dailyUsed)).toBe(true);
    expect(Number.isFinite(result.dailyRemaining)).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('tx-2'),
    );
  });

  it('still throws ForbiddenException when valid rows plus proposed amount exceed the daily limit', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      { id: 'tx-1', amount: '10' },
      { id: 'tx-2', amount: 'bogus' },
      { id: 'tx-3', amount: '5' },
    ]);

    jest
      .spyOn((service as any).logger, 'warn')
      .mockImplementation(() => undefined);

    await expect(service.checkLimits('wallet-1', 10, 20)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  describe('checkLimits skip-with-warning regression', () => {
    it('skips unparseable amounts with a warning and keeps the aggregation finite', async () => {
      prisma.wallet.findUnique.mockResolvedValue({ dailyLimit: 100 });
      prisma.transaction.findMany.mockResolvedValue([
        { id: 'tx-1', amount: '10' },
        { id: 'tx-2', amount: 'not-a-number' },
        { id: 'tx-3', amount: '5' },
      ]);

      const warnSpy = jest
        .spyOn((service as any).logger, 'warn')
        .mockImplementation(() => undefined);

      const result = await service.checkLimits('wallet-1', '1');

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Skipping transaction id=tx-2'),
      );
      expect(result.dailyUsed).toBe(15);
      expect(result.dailyRemaining).toBe(85);
      expect(Number.isFinite(result.dailyUsed)).toBe(true);
      expect(Number.isFinite(result.dailyRemaining)).toBe(true);
    });

    it('does not warn when every amount is parseable', async () => {
      prisma.wallet.findUnique.mockResolvedValue({ dailyLimit: 100 });
      prisma.transaction.findMany.mockResolvedValue([
        { id: 'tx-1', amount: '10' },
        { id: 'tx-2', amount: '5' },
      ]);

      const warnSpy = jest
        .spyOn((service as any).logger, 'warn')
        .mockImplementation(() => undefined);

      const result = await service.checkLimits('wallet-1', '1');

      expect(warnSpy).not.toHaveBeenCalled();
      expect(result.dailyUsed).toBe(15);
      expect(Number.isFinite(result.dailyRemaining)).toBe(true);
    });
  });

  describe('amount validation', () => {
    it.each([
      ['NaN', NaN],
      ['unparseable string', 'abc'],
      ['partially numeric string', '10abc'],
      ['negative number', -1],
      ['zero', 0],
      ['Infinity', Infinity],
    ])('rejects %s with BadRequestException and never queries Prisma', async (_label, amount) => {
      await expect(
        service.checkLimits('wallet-1', amount as number, 100),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    });

    it('allows a valid numeric amount', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);

      const result = await service.checkLimits('wallet-1', 10, 100);

      expect(result.allowed).toBe(true);
      expect(result.perTxLimit).toBe(100);
      expect(result.dailyLimit).toBe(100);
      expect(result.dailyUsed).toBe(0);
      expect(result.dailyRemaining).toBe(100);
    });

    it('allows a valid numeric string amount', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);

      const result = await service.checkLimits('wallet-1', '10.5' as unknown as number, 100);

      expect(result.allowed).toBe(true);
      expect(result.perTxLimit).toBe(100);
      expect(result.dailyLimit).toBe(100);
      expect(result.dailyUsed).toBe(0);
      expect(result.dailyRemaining).toBe(100);
    });
  });

  describe('checkLimits signature contract', () => {
    it('accepts (walletId: string, amount: string) and resolves a LimitCheckResult', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);

      const result = await service.checkLimits('wallet-1', '10');

      expect(result).toEqual(
        expect.objectContaining({
          allowed: true,
          dailyUsed: 0,
          dailyRemaining: 1000,
        }),
      );
      expect(typeof result.allowed).toBe('boolean');
      expect(typeof result.dailyUsed).toBe('number');
      expect(typeof result.dailyRemaining).toBe('number');
    });

    it('rejects an empty amount string with BadRequestException before querying Prisma', async () => {
      await expect(service.checkLimits('wallet-1', '')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    });

    it('rejects an empty walletId with BadRequestException before querying Prisma', async () => {
      await expect(service.checkLimits('', '10')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getLimits signature contract', () => {
    it('accepts a walletId string and resolves WalletLimits | null', async () => {
      prisma.walletLimit.findUnique.mockResolvedValue({
        walletId: 'wallet-1',
        dailyLimit: 100,
        perTransactionLimit: 10,
      });

      const result: WalletLimits | null = await service.getLimits('wallet-1');

      expect(prisma.walletLimit.findUnique).toHaveBeenCalledWith({
        where: { walletId: 'wallet-1' },
      });
      expect(result).toEqual({
        walletId: 'wallet-1',
        dailyLimit: 100,
        perTransactionLimit: 10,
      });
    });

    it('returns null when no limits exist for the wallet', async () => {
      prisma.walletLimit.findUnique.mockResolvedValue(null);

      const result: WalletLimits | null = await service.getLimits('wallet-1');

      expect(result).toBeNull();
    });

    it('rejects an empty walletId with BadRequestException before querying Prisma', async () => {
      await expect(service.getLimits('')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.walletLimit.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('setLimits', () => {
    it('upserts valid limits with both update and create branches', async () => {
      prisma.walletLimit.upsert.mockResolvedValue({
        walletId: 'wallet-1',
        dailyLimit: 100,
        perTransactionLimit: 10,
      });

      await service.setLimits('wallet-1', 100, 10);

      expect(prisma.walletLimit.upsert).toHaveBeenCalledWith({
        where: { walletId: 'wallet-1' },
        update: { dailyLimit: 100, perTransactionLimit: 10 },
        create: {
          walletId: 'wallet-1',
          dailyLimit: 100,
          perTransactionLimit: 10,
        },
      });
    });

    it.each([
      ['negative daily', -1, 10],
      ['negative perTx', 10, -1],
      ['NaN daily', NaN, 10],
      ['NaN perTx', 10, NaN],
      ['Infinity daily', Infinity, 10],
      ['Infinity perTx', 10, Infinity],
    ])('rejects %s with BadRequestException and never calls upsert', async (_label, daily, perTx) => {
      await expect(
        service.setLimits('wallet-1', daily as number, perTx as number),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.walletLimit.upsert).not.toHaveBeenCalled();
    });

    it.each([
      ['negative daily', -1],
      ['NaN daily', NaN],
      ['Infinity daily', Infinity],
    ])('rejects %s with BadRequestException and never calls upsert', async (_label, daily) => {
      await expect(
        service.setLimits('wallet-1', daily as number, 10),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.walletLimit.upsert).not.toHaveBeenCalled();
    });

    it('accepts a zero daily limit and reaches Prisma', async () => {
      prisma.walletLimit.upsert.mockResolvedValue({
        walletId: 'wallet-1',
        dailyLimit: 0,
        perTransactionLimit: 10,
      });

      await service.setLimits('wallet-1', 0, 10);

      expect(prisma.walletLimit.upsert).toHaveBeenCalledWith({
        where: { walletId: 'wallet-1' },
        update: { dailyLimit: 0, perTransactionLimit: 10 },
        create: {
          walletId: 'wallet-1',
          dailyLimit: 0,
          perTransactionLimit: 10,
        },
      });
    });

    it('holds the setLimits signature and rejects empty walletId with BadRequestException', async () => {
      type SetLimits = (
        walletId: string,
        daily: number,
        perTx: number,
      ) => Promise<{ walletId: string; dailyLimit: number; perTransactionLimit: number }>;

      const setLimits: SetLimits = service.setLimits.bind(service);
      expect(typeof setLimits).toBe('function');
      expect(setLimits.length).toBe(3);

      await expect(setLimits('', 100, 10)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.walletLimit.upsert).not.toHaveBeenCalled();
    });
  });

  describe('getLimits', () => {
    it('returns null when the wallet has no limit row', async () => {
      prisma.walletLimit.findUnique.mockResolvedValue(null);

      await expect(service.getLimits('missing')).resolves.toBeNull();
      expect(prisma.walletLimit.findUnique).toHaveBeenCalledWith({
        where: { walletId: 'missing' },
      });
    });

    it('returns both numbers when a limit row exists', async () => {
      const row = {
        walletId: 'wallet-1',
        dailyLimit: 100,
        perTransactionLimit: 10,
      };
      prisma.walletLimit.findUnique.mockResolvedValue(row);

      const result = await service.getLimits('wallet-1');

      expect(result).toEqual({ dailyLimit: 100, perTransactionLimit: 10 });
    });
  });
});
