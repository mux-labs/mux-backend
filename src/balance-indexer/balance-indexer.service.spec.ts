import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BalanceIndexerService } from './balance-indexer.service';
import { BalanceIndexerErrorCode } from './balance-indexer.error-codes';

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

describe('BalanceIndexerService.authorizationDenied signature', () => {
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

  const callAuthorizationDenied = (
    service: BalanceIndexerService,
    ...args: unknown[]
  ): unknown =>
    (
      service as unknown as {
        authorizationDenied(...a: unknown[]): unknown;
      }
    ).authorizationDenied(...args);

  it('keeps the (actor, code, message, walletId?) call shape', async () => {
    const service = await buildService();

    expect(
      (service as unknown as { authorizationDenied: unknown })
        .authorizationDenied,
    ).toBeInstanceOf(Function);
    expect(
      (
        service as unknown as { authorizationDenied: { length: number } }
      ).authorizationDenied.length,
    ).toBe(3);

    const denied = callAuthorizationDenied(
      service,
      undefined,
      BalanceIndexerErrorCode.NOT_AUTHORIZED,
      'Caller is not authorized for this balance operation',
      'wallet-123',
    );

    expect(denied).toBeInstanceOf(ForbiddenException);
    expect((denied as ForbiddenException).getResponse()).toEqual({
      code: BalanceIndexerErrorCode.NOT_AUTHORIZED,
      message: 'Caller is not authorized for this balance operation',
    });
  });

  it('denies an empty/unauthorized actor with a ForbiddenException', async () => {
    const service = await buildService();

    const denied = callAuthorizationDenied(
      service,
      undefined,
      BalanceIndexerErrorCode.NOT_AUTHORIZED,
      'Caller is not authorized for this balance operation',
    );

    expect(denied).toBeInstanceOf(ForbiddenException);
    expect((denied as ForbiddenException).getStatus()).toBe(403);
    expect((denied as ForbiddenException).getResponse()).toEqual({
      code: BalanceIndexerErrorCode.NOT_AUTHORIZED,
      message: 'Caller is not authorized for this balance operation',
    });
  });

  it('records the denial metric and logs the denial', async () => {
    const service = await buildService();
    const metrics = (
      service as unknown as {
        metrics: { incrementCounter: jest.Mock };
      }
    ).metrics;
    const logger = (
      service as unknown as { logger: { warn: jest.Mock } }
    ).logger;
    const incrementSpy = jest.spyOn(metrics, 'incrementCounter');
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});

    callAuthorizationDenied(
      service,
      undefined,
      BalanceIndexerErrorCode.NOT_AUTHORIZED,
      'Caller is not authorized for this balance operation',
      'wallet-123',
    );

    expect(incrementSpy).toHaveBeenCalledWith('balance_authz_denied');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('balances.authz denied'),
    );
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

  });
});
