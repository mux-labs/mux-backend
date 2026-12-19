import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import {
  DeveloperQuotaGuard,
  resolveDeveloperId,
} from './developer-quota.guard';
import { DeveloperQuotaErrorCode } from './rate-limit.service';

describe('resolveDeveloperId', () => {
  it('returns the developer id from the authenticated API key context', () => {
    const request = {
      apiKey: { developer: { id: 'dev-from-key' } },
    } as any;

    expect(resolveDeveloperId(request)).toBe('dev-from-key');
  });

  it('does not fall back to a client-supplied developerId when the API key is missing', () => {
    const request = {
      developerId: 'attacker-supplied',
    } as any;

    expect(resolveDeveloperId(request)).toBeUndefined();
  });

  it('does not fall back to a client-supplied developerId when the key has no developer', () => {
    const request = {
      apiKey: {},
      developerId: 'attacker-supplied',
    } as any;

    expect(resolveDeveloperId(request)).toBeUndefined();
  });

  it('ignores a client-supplied developerId even when a valid key developer is present', () => {
    const request = {
      apiKey: { developer: { id: 'dev-from-key' } },
      developerId: 'attacker-supplied',
    } as any;

    expect(resolveDeveloperId(request)).toBe('dev-from-key');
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
