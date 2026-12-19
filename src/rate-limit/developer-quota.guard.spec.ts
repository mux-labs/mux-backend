import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { DeveloperQuotaGuard, QuotaRequest } from './developer-quota.guard';
import { DeveloperQuotaErrorCode } from './rate-limit.service';

describe('DeveloperQuotaGuard.resolveDeveloperId', () => {
  const buildGuard = () =>
    new DeveloperQuotaGuard({
      isQuotaEnabled: () => true,
      consume: () => ({ allowed: true }),
    } as never);

  it('holds the resolveDeveloperId(request: QuotaRequest): string signature', () => {
    const guard = buildGuard();
    const resolveDeveloperId: (request: QuotaRequest) => string =
      guard.resolveDeveloperId.bind(guard);

    expect(typeof guard.resolveDeveloperId).toBe('function');
    expect(guard.resolveDeveloperId.length).toBe(1);
    expect(resolveDeveloperId).toBeInstanceOf(Function);
  });

  it('returns the developer id from the authenticated API key context', () => {
    const guard = buildGuard();
    const request: QuotaRequest = {
      apiKey: { developer: { id: 'dev-from-key' } },
    };

    expect(guard.resolveDeveloperId(request)).toBe('dev-from-key');
  });

  it('returns an empty string when the API key is missing', () => {
    const guard = buildGuard();
    const request = { developerId: 'attacker-supplied' } as QuotaRequest;

    expect(guard.resolveDeveloperId(request)).toBe('');
  });

  it('returns an empty string when the key has no developer', () => {
    const guard = buildGuard();
    const request = {
      apiKey: {},
      developerId: 'attacker-supplied',
    } as QuotaRequest;

    expect(guard.resolveDeveloperId(request)).toBe('');
  });

  it('returns an empty string when the developer id is not a string', () => {
    const guard = buildGuard();
    const request = {
      apiKey: { developer: { id: 42 } },
    } as unknown as QuotaRequest;

    expect(guard.resolveDeveloperId(request)).toBe('');
  });

  it('ignores a client-supplied developerId even when a valid key developer is present', () => {
    const guard = buildGuard();
    const request = {
      apiKey: { developer: { id: 'dev-from-key' } },
      developerId: 'attacker-supplied',
    } as QuotaRequest;

    expect(guard.resolveDeveloperId(request)).toBe('dev-from-key');
  });
});

describe('DeveloperQuotaGuard.canActivate', () => {
  const buildContext = (request: unknown): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  const buildGuard = (overrides: {
    isQuotaEnabled?: () => boolean;
    consume?: (developerId: string) => unknown;
  }) =>
    new DeveloperQuotaGuard({
      isQuotaEnabled: overrides.isQuotaEnabled ?? (() => true),
      consume: overrides.consume ?? (() => ({ allowed: true })),
    } as never);

  it('holds the canActivate(context: ExecutionContext): boolean signature', () => {
    const guard = buildGuard({});
    const canActivate: (context: ExecutionContext) => boolean =
      guard.canActivate.bind(guard);

    expect(typeof guard.canActivate).toBe('function');
    expect(guard.canActivate.length).toBe(1);
    expect(canActivate).toBeInstanceOf(Function);
  });

  it('admits the request when quotas are disabled', () => {
    const guard = buildGuard({ isQuotaEnabled: () => false });

    expect(guard.canActivate(buildContext({}))).toBe(true);
  });

  it('fails closed with 401 for an unattributed request', () => {
    const guard = buildGuard({});

    let thrown: unknown;
    try {
      guard.canActivate(buildContext({}));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect((thrown as HttpException).getResponse()).toEqual({
      errorCode: DeveloperQuotaErrorCode.UNATTRIBUTED_REQUEST,
      message: 'Request is not attributed to a developer.',
    });
  });

  it('fails closed with 401 when the API key has no developer', () => {
    const guard = buildGuard({});

    expect(() =>
      guard.canActivate(buildContext({ apiKey: {}, developerId: 'attacker' })),
    ).toThrow(HttpException);
  });
});

describe('DeveloperQuotaGuard.setHeader', () => {
  const buildGuard = () =>
    new DeveloperQuotaGuard({
      isQuotaEnabled: () => true,
      consume: () => ({ allowed: true }),
    } as never);

  const callSetHeader = (
    guard: DeveloperQuotaGuard,
    request: QuotaRequest,
    name: string,
    value: string,
  ): void =>
    (
      guard as unknown as {
        setHeader: (request: QuotaRequest, name: string, value: string) => void;
      }
    ).setHeader(request, name, value);

  it('holds the setHeader(request: QuotaRequest, name: string, value: string): void signature', () => {
    const guard = buildGuard();
    const setHeader: (
      request: QuotaRequest,
      name: string,
      value: string,
    ) => void = (
      guard as unknown as {
        setHeader: (request: QuotaRequest, name: string, value: string) => void;
      }
    ).setHeader.bind(guard);

    expect(typeof setHeader).toBe('function');
    expect(setHeader.length).toBe(3);
    expect(setHeader).toBeInstanceOf(Function);
  });

  it('calls request.set with the (name, value) pair', () => {
    const guard = buildGuard();
    const set = jest.fn();
    const request: QuotaRequest = { set };

    callSetHeader(guard, request, 'X-RateLimit-Limit', '60');

    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('X-RateLimit-Limit', '60');
  });

  it('returns undefined and does not throw when request.set is missing', () => {
    const guard = buildGuard();
    const request: QuotaRequest = {};

    expect(callSetHeader(guard, request, 'Retry-After', '1')).toBeUndefined();
  });

  it('returns undefined and does not throw for an empty request', () => {
    const guard = buildGuard();

    expect(
      callSetHeader(guard, {} as QuotaRequest, 'X-RateLimit-Limit', '60'),
    ).toBeUndefined();
  });
});

describe('DeveloperQuotaGuard.setRateLimitHeaders', () => {
  const buildGuard = () =>
    new DeveloperQuotaGuard({
      isQuotaEnabled: () => true,
      consume: () => ({ allowed: true }),
    } as never);

  const callSetRateLimitHeaders = (
    guard: DeveloperQuotaGuard,
    request: QuotaRequest,
    limitRpm: number,
    remaining: number,
  ): void =>
    (
      guard as unknown as {
        setRateLimitHeaders: (
          request: QuotaRequest,
          limitRpm: number,
          remaining: number,
        ) => void;
      }
    ).setRateLimitHeaders(request, limitRpm, remaining);

  it('holds the setRateLimitHeaders(request: QuotaRequest, limitRpm: number, remaining: number): void signature', () => {
    const guard = buildGuard();
    const setRateLimitHeaders: (
      request: QuotaRequest,
      limitRpm: number,
      remaining: number,
    ) => void = (
      guard as unknown as {
        setRateLimitHeaders: (
          request: QuotaRequest,
          limitRpm: number,
          remaining: number,
        ) => void;
      }
    ).setRateLimitHeaders.bind(guard);

    expect(typeof setRateLimitHeaders).toBe('function');
    expect(setRateLimitHeaders.length).toBe(3);
    expect(setRateLimitHeaders).toBeInstanceOf(Function);
  });

  it('sets the X-RateLimit-Limit and X-RateLimit-Remaining headers', () => {
    const guard = buildGuard();
    const set = jest.fn();
    const request: QuotaRequest = { set };

    callSetRateLimitHeaders(guard, request, 60, 42);

    expect(set).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledWith('X-RateLimit-Limit', '60');
    expect(set).toHaveBeenCalledWith('X-RateLimit-Remaining', '42');
  });

  it('falls back to limitRpm when remaining is not finite', () => {
    const guard = buildGuard();
    const set = jest.fn();
    const request: QuotaRequest = { set };

    callSetRateLimitHeaders(guard, request, 60, Number.NaN);

    expect(set).toHaveBeenCalledWith('X-RateLimit-Remaining', '60');
  });

  it('returns undefined and does not throw for an empty request', () => {
    const guard = buildGuard();

    expect(
      callSetRateLimitHeaders(guard, {} as QuotaRequest, 60, 42),
    ).toBeUndefined();
  });

  it('returns undefined and does not throw for an unauthorized request without a setter', () => {
    const guard = buildGuard();
    const request = {
      apiKey: {},
      developerId: 'attacker-supplied',
    } as QuotaRequest;

    expect(callSetRateLimitHeaders(guard, request, 60, 0)).toBeUndefined();
  });
});
