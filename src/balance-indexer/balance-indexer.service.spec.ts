import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';
import { BalanceIndexerService } from './balance-indexer.service';
import { BalanceIndexerErrorCode } from './balance-indexer.error-codes';
import type { BalanceActor } from './balance-indexer.model';

describe('BalanceIndexerService.assertWritesEnabled', () => {
  const buildService = async (writesEnabled: string | undefined) => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalanceIndexerService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === 'BALANCE_INDEXER_WRITES_ENABLED' ? writesEnabled : undefined,
            ),
          },
        },
      ],
    }).compile();

    return module.get<BalanceIndexerService>(BalanceIndexerService);
  };

  it('denies mutations by default when the operator opt-in flag is not set', async () => {
    const service = await buildService(undefined);

    expect(() => service.assertWritesEnabled()).toThrow();
  });

  it('denies mutations when the operator opt-in flag is explicitly disabled', async () => {
    const service = await buildService('false');

    expect(() => service.assertWritesEnabled()).toThrow();
  });

  it('allows mutations when the operator explicitly opts in', async () => {
    const service = await buildService('true');

    expect(() => service.assertWritesEnabled()).not.toThrow();
  });
});

describe('BalanceIndexerService.authorizationDenied', () => {
  const buildService = async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalanceIndexerService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(() => undefined),
          },
        },
      ],
    }).compile();

    return module.get<BalanceIndexerService>(BalanceIndexerService);
  };

  it('records a denial and builds the envelope the caller throws', async () => {
    const service = await buildService();

    const envelope = service.authorizationDenied('insufficient scope');

    expect(envelope).toBeDefined();
    expect(envelope).toMatchObject({
      error: expect.any(String),
      message: expect.stringContaining('insufficient scope'),
    });
  });

  it('builds a throwable envelope for the failure path', async () => {
    const service = await buildService();

    const envelope = service.authorizationDenied('insufficient scope');

    expect(() => {
      throw envelope;
    }).toThrow();
  });
});

describe('BalanceIndexerService.isRetryable', () => {
  const service = Object.create(
    BalanceIndexerService.prototype,
  ) as BalanceIndexerService;

  const isRetryable = (status: number): boolean =>
    (service as unknown as { isRetryable(status: number): boolean }).isRetryable(
      status,
    );

  it('retries 503 (dependency-unavailable envelope and upstream 5xx)', () => {
    expect(isRetryable(503)).toBe(true);
  });

  it('retries 429 (rate limiting)', () => {
    expect(isRetryable(429)).toBe(true);
  });

  it('does not retry 4xx errors (bad input, disabled feature, not found)', () => {
    expect(isRetryable(400)).toBe(false);
    expect(isRetryable(403)).toBe(false);
    expect(isRetryable(404)).toBe(false);
  });
});

describe('BalanceIndexerService.enforceAuthorization', () => {
  type EnforceAuthorization = (
    actor: BalanceActor,
    walletId?: string,
  ) => Promise<void>;

  const buildService = (wallet: { userId: string } | null = null) => {
    const service = Object.create(
      BalanceIndexerService.prototype,
    ) as BalanceIndexerService;
    const internals = service as unknown as {
      metrics: { incrementCounter: jest.Mock };
      logger: { warn: jest.Mock; error: jest.Mock };
      prisma: { wallet: { findUnique: jest.Mock } };
    };
    internals.metrics = { incrementCounter: jest.fn() };
    internals.logger = { warn: jest.fn(), error: jest.fn() };
    internals.prisma = {
      wallet: { findUnique: jest.fn().mockResolvedValue(wallet) },
    };
    return service;
  };

  const enforceAuthorization = (
    service: BalanceIndexerService,
  ): EnforceAuthorization =>
    (
      service as unknown as {
        enforceAuthorization: EnforceAuthorization;
      }
    ).enforceAuthorization.bind(service);

  const actor: BalanceActor = {
    subjectId: 'user-1',
    role: 'owner',
    correlationId: 'corr-1',
  };

  it('keeps the (actor, walletId?) => Promise<void> signature', () => {
    const service = buildService();
    const method = (
      service as unknown as { enforceAuthorization: EnforceAuthorization }
    ).enforceAuthorization;

    expect(method).toBeInstanceOf(Function);
    expect(method.length).toBe(2);
    expect(method.constructor.name).toBe('AsyncFunction');
  });

  it('rejects an empty actor with NOT_AUTHORIZED', async () => {
    const service = buildService();
    const enforce = enforceAuthorization(service);

    await expect(
      enforce({} as unknown as BalanceActor, 'wallet-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforce({} as unknown as BalanceActor, 'wallet-1'),
    ).rejects.toMatchObject({
      response: {
        code: BalanceIndexerErrorCode.NOT_AUTHORIZED,
        message: 'Caller is not authorized for this balance operation',
      },
    });
  });

  it('rejects a non-operator actor without a walletId with INSUFFICIENT_ROLE', async () => {
    const service = buildService();
    const enforce = enforceAuthorization(service);

    await expect(enforce(actor)).rejects.toMatchObject({
      response: {
        code: BalanceIndexerErrorCode.INSUFFICIENT_ROLE,
        message: 'This balance operation requires the operator role',
      },
    });
  });

  it('rejects a non-owning actor for a wallet with NOT_AUTHORIZED', async () => {
    const service = buildService({ userId: 'someone-else' });
    const enforce = enforceAuthorization(service);

    await expect(enforce(actor, 'wallet-1')).rejects.toMatchObject({
      response: {
        code: BalanceIndexerErrorCode.NOT_AUTHORIZED,
        message: 'Caller is not authorized for this balance operation',
      },
    });
  });

  it('resolves to undefined for the wallet owner', async () => {
    const service = buildService({ userId: actor.subjectId });
    const enforce = enforceAuthorization(service);

    await expect(enforce(actor, 'wallet-1')).resolves.toBeUndefined();
  });

  it('resolves to undefined for an operator without a walletId', async () => {
    const service = buildService();
    const enforce = enforceAuthorization(service);

    await expect(
      enforce({ ...actor, role: 'operator' }),
    ).resolves.toBeUndefined();
  });
});
