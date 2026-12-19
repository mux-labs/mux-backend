import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  ActorContext,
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

  describe('signature and guard contract', () => {
    const actorContext = {
      actorId: 'actor-1',
      actorType: 'owner' as const,
      roles: ['user'],
    };
    const logMeta = { requestId: 'req-1' };

    it('keeps the private createUserWithRaceHandling signature', () => {
      // Fails if the signature is widened or reordered.
      expect(service['createUserWithRaceHandling'].length).toBe(4);
      expect(typeof service['createUserWithRaceHandling']).toBe('function');
    });

    it('accepts the (authId, actorContext, idempotencyKey, logMeta) call shape', async () => {
      prisma.user.create.mockResolvedValue(createdUser);

      const result = await service['createUserWithRaceHandling'](
        'auth-1',
        actorContext,
        'idem-1',
        logMeta,
      );

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          authId: 'auth-1',
          createdBy: 'actor-1',
          createdByType: 'owner',
        }),
      });
      expect(result).toMatchObject({
        created: true,
        authId: 'auth-1',
        userId: 'user-1',
      });
    });

    it('rejects empty authId with INVALID_INPUT before touching the database', async () => {
      await expect(
        service['createUserWithRaceHandling']('', actorContext, 'idem-1', logMeta),
      ).rejects.toMatchObject({
        response: { errorCode: 'INVALID_INPUT' },
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('rejects a missing actor context with NOT_AUTHORIZED before touching the database', async () => {
      await expect(
        service['createUserWithRaceHandling'](
          'auth-1',
          undefined as any,
          'idem-1',
          logMeta,
        ),
      ).rejects.toMatchObject({
        response: { errorCode: 'NOT_AUTHORIZED' },
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });
});

describe('IdempotentUserService.enforceAuthorization', () => {
  let service: IdempotentUserService;

  beforeEach(() => {
    service = new IdempotentUserService({} as any, {} as any);
  });

  it('keeps the private enforceAuthorization(actorContext: ActorContext): void signature', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      IdempotentUserService.prototype,
      'enforceAuthorization',
    );

    expect(descriptor).toBeDefined();
    expect(typeof descriptor?.value).toBe('function');
    expect(descriptor?.value.length).toBe(1);
    expect(descriptor?.value.constructor.name).toBe('Function');
    expect(descriptor?.value.toString()).toContain('enforceAuthorization(actorContext');
  });

  it('returns undefined for an authorized actor', () => {
    const actor: ActorContext = {
      actorId: 'actor-1',
      actorType: 'owner',
      roles: ['owner'],
    };

    expect((service as any).enforceAuthorization(actor)).toBeUndefined();
  });

  it('throws NOT_AUTHORIZED when the actor context is missing', () => {
    let thrown: unknown;
    try {
      (service as any).enforceAuthorization(undefined);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getResponse()).toEqual({
      errorCode: IdempotentUserErrorCode.NOT_AUTHORIZED,
      message: 'Actor context is required',
    });
  });

  it('throws NOT_AUTHORIZED when the actorId is empty', () => {
    const actor: ActorContext = {
      actorId: '',
      actorType: 'owner',
      roles: [],
    };

    let thrown: unknown;
    try {
      (service as any).enforceAuthorization(actor);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getResponse()).toEqual({
      errorCode: IdempotentUserErrorCode.NOT_AUTHORIZED,
      message: 'Actor context is required',
    });
  });
});

describe('IdempotentUserService.redactAuthId', () => {
  let service: IdempotentUserService;

  beforeEach(() => {
    service = new IdempotentUserService({} as any);
  });

  const redact = (authId: string): string =>
    (service as unknown as { redactAuthId(authId: string): string }).redactAuthId(authId);

  it('keeps the private redactAuthId(authId: string): string signature', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      IdempotentUserService.prototype,
      'redactAuthId',
    );

    expect(descriptor).toBeDefined();
    expect(typeof descriptor?.value).toBe('function');
    expect(descriptor?.value.length).toBe(1);
    expect(descriptor?.value.toString()).toMatch(
      /^redactAuthId\s*\(\s*authId\s*\)\s*\{/,
    );
  });

  it('returns "unknown" for empty input', () => {
    expect(redact('')).toBe('unknown');
  });

  it('redacts short auth ids', () => {
    expect(redact('abc')).toBe('ab***');
  });

  it('redacts long auth ids', () => {
    expect(redact('abcdefghijkl')).toBe('abcd***ijkl');
  });
});
