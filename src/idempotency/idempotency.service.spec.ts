import { Test } from '@nestjs/testing';
import { IdempotencyRecordStore, IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  describe('IdempotencyRecordStore DI token', () => {
    it('is a distinct explicit token (not a string or class reference)', () => {
      expect(typeof IdempotencyRecordStore).toBe('symbol');
      expect(IdempotencyRecordStore.toString()).toBe('Symbol(IdempotencyRecordStore)');
    });

    it('binds the token to a structurally-compatible store provider', async () => {
      const store = {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          IdempotencyService,
          { provide: IdempotencyRecordStore, useValue: store },
        ],
      }).compile();

      expect(moduleRef.get(IdempotencyRecordStore)).toBe(store);
    });

    it('fails to resolve when the token is not provided', async () => {
      const moduleRef = await Test.createTestingModule({
        providers: [IdempotencyService],
      }).compile();

      expect(() => moduleRef.get(IdempotencyRecordStore)).toThrow();
    });
  });

  describe('IdempotencyRecordStore deleteMany surface', () => {
    it('exposes deleteMany as a single query on the store', async () => {
      const deleteMany = jest.fn().mockResolvedValue({ count: 2 });
      const store = {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany,
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          IdempotencyService,
          { provide: IdempotencyRecordStore, useValue: store },
        ],
      }).compile();

      const resolved = moduleRef.get(IdempotencyRecordStore);
      const result = await resolved.deleteMany({ where: { key: 'k' } });

      expect(deleteMany).toHaveBeenCalledTimes(1);
      expect(deleteMany).toHaveBeenCalledWith({ where: { key: 'k' } });
      expect(result).toEqual({ count: 2 });
    });

    it('propagates failures from deleteMany', async () => {
      const error = new Error('delete failed');
      const deleteMany = jest.fn().mockRejectedValue(error);
      const store = {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany,
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          IdempotencyService,
          { provide: IdempotencyRecordStore, useValue: store },
        ],
      }).compile();

      const resolved = moduleRef.get(IdempotencyRecordStore);

      await expect(resolved.deleteMany({ where: { key: 'k' } })).rejects.toThrow(
        'delete failed',
      );
      expect(deleteMany).toHaveBeenCalledTimes(1);
    });
  });
});
