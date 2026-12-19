import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  IdempotentUserErrorCode,
  IdempotentUserService,
} from './idempotent-user.service';

describe('IdempotentUserService.createUserWithRaceHandling', () => {
  const createdUser = { id: 'user-1', address: 'GABC' };
  const existingUser = { id: 'user-2', address: 'GABC' };

  let prisma: {
    user: {
      create: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let service: IdempotentUserService;

  beforeEach(() => {
    prisma = {
      user: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    service = new IdempotentUserService(prisma as any);
  });

  it('returns the created user on a successful create', async () => {
    prisma.user.create.mockResolvedValue(createdUser);

    const result = await service.createUserWithRaceHandling({ address: 'GABC' } as any);

    expect(result).toBe(createdUser);
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
  });

  it('recovers from a P2002 unique constraint violation by returning the existing user', async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
    });
    prisma.user.create.mockRejectedValue(p2002);
    prisma.user.findUnique.mockResolvedValue(existingUser);

    const result = await service.createUserWithRaceHandling({ address: 'GABC' } as any);

    expect(result).toBe(existingUser);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
  });

  it('re-throws non-P2002 errors', async () => {
    const otherError = new Prisma.PrismaClientKnownRequestError('Foreign key failed', {
      code: 'P2003',
      clientVersion: 'test',
    });
    prisma.user.create.mockRejectedValue(otherError);

    await expect(
      service.createUserWithRaceHandling({ address: 'GABC' } as any),
    ).rejects.toBe(otherError);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});

describe('IdempotentUserService.validateAuthId', () => {
  let service: IdempotentUserService;

  beforeEach(() => {
    service = new IdempotentUserService({} as any);
  });

  const invokeValidateAuthId = (authId: unknown): void =>
    (service as any).validateAuthId(authId);

  it('keeps the private validateAuthId(authId: string): void signature', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      IdempotentUserService.prototype,
      'validateAuthId',
    );

    expect(descriptor).toBeDefined();
    expect(typeof descriptor?.value).toBe('function');
    expect(descriptor?.value.length).toBe(1);
    expect(descriptor?.value.toString()).toMatch(
      /^validateAuthId\s*\(\s*authId\s*\)\s*\{/,
    );
  });

  it('returns undefined for a valid authId', () => {
    expect(invokeValidateAuthId('auth-123')).toBeUndefined();
  });

  it.each([[''], ['   '], [undefined], [null]])(
    'throws INVALID_INPUT for empty or unauthorized input %p',
    (authId) => {
      expect(() => invokeValidateAuthId(authId)).toThrow(BadRequestException);

      try {
        invokeValidateAuthId(authId);
      } catch (error) {
        const response = (error as BadRequestException).getResponse() as {
          errorCode?: string;
          message?: string;
        };
        expect(response.errorCode).toBe(IdempotentUserErrorCode.INVALID_INPUT);
        expect(response.message).toBe('authId is required');
      }
    },
  );
});
