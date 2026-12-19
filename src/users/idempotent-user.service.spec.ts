import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  ActorContext,
  IdempotentUserErrorCode,
  IdempotentUserService,
  RequestContext,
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

describe('IdempotentUserService.findOrCreateUser signature', () => {
  const actorContext: ActorContext = {
    actorId: 'actor-1',
    actorType: 'owner',
    roles: ['owner'],
  };
  const requestContext: RequestContext = {
    requestId: 'req-1',
    actorId: 'actor-1',
    actorType: 'owner',
    idempotencyKey: 'idem-1',
  };

  let prisma: {
    user: {
      create: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let metricsService: { incrementCounter: jest.Mock };
  let service: IdempotentUserService;

  beforeEach(() => {
    prisma = {
      user: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    metricsService = { incrementCounter: jest.fn() };
    service = new IdempotentUserService(prisma as any, metricsService as any);
  });

  it('keeps the (authId, actorContext, idempotencyKey?, requestContext?) call shape', () => {
    expect(service.findOrCreateUser.length).toBe(2);
    expect(typeof service.findOrCreateUser).toBe('function');
  });

  it('rejects an empty authId with INVALID_INPUT', async () => {
    await expect(
      service.findOrCreateUser('', actorContext, 'idem-1', requestContext),
    ).rejects.toMatchObject({
      response: { errorCode: IdempotentUserErrorCode.INVALID_INPUT },
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a missing actor context with NOT_AUTHORIZED', async () => {
    await expect(
      service.findOrCreateUser(
        'auth-1',
        undefined as unknown as ActorContext,
        'idem-1',
        requestContext,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.findOrCreateUser(
        'auth-1',
        undefined as unknown as ActorContext,
        'idem-1',
        requestContext,
      ),
    ).rejects.toMatchObject({
      response: { errorCode: IdempotentUserErrorCode.NOT_AUTHORIZED },
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a missing idempotency key with IDEMPOTENCY_KEY_REQUIRED', async () => {
    await expect(
      service.findOrCreateUser('auth-1', actorContext, undefined, requestContext),
    ).rejects.toMatchObject({
      response: { errorCode: IdempotentUserErrorCode.IDEMPOTENCY_KEY_REQUIRED },
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});

describe('IdempotentUserService.findUserByAuthId', () => {
  const userRow = {
    id: 'user-1',
    authId: 'auth-1',
    email: null,
    displayName: null,
    status: 'ACTIVE',
    authProvider: 'UNKNOWN',
    defaultNetwork: 'TESTNET',
    createdAt: null,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  let prisma: { user: { findUnique: jest.Mock } };
  let service: IdempotentUserService;

  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn() } };
    service = new IdempotentUserService(prisma as any, {} as any);
  });

  it('keeps the (authId: string) signature and returns the mapped user record', async () => {
    prisma.user.findUnique.mockResolvedValue(userRow);

    const result = await service.findUserByAuthId('auth-1');

    expect(service.findUserByAuthId.length).toBe(1);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { authId: 'auth-1' },
    });
    expect(result).toEqual(userRow);
  });

  it('returns null when no user matches the authId', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.findUserByAuthId('missing-auth')).resolves.toBeNull();
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { authId: 'missing-auth' },
    });
  });

  it('fails closed with DEPENDENCY_UNAVAILABLE when the lookup throws', async () => {
    prisma.user.findUnique.mockRejectedValue(new Error('connection lost'));

    await expect(service.findUserByAuthId('auth-1')).rejects.toMatchObject({
      response: {
        errorCode: 'DEPENDENCY_UNAVAILABLE',
        message: 'User lookup temporarily unavailable',
      },
    });
  });
});
});
