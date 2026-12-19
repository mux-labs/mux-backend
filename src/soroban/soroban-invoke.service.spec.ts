import { ForbiddenException, Logger } from '@nestjs/common';

import { MetricsService } from '../common/metrics/metrics.service';
import { InvokeErrorCode } from './soroban-invoke.model';
import type { InvokeActor } from './soroban-invoke.model';
import { SorobanInvokeService } from './soroban-invoke.service';

/**
 * Regression tests for `SorobanInvokeService.assertAuthorized` (issue #1429):
 *
 *   The guard's signature is `(actor: InvokeActor, correlationId: string): void`
 *   and it refuses anything that is not owner/guardian/api-key.
 */

const CORRELATION_ID = 'corr-assert-authorized-1429';

const actor = (role: InvokeActor['role']): InvokeActor => ({
  subjectId: 'subject-1429',
  role,
  correlationId: CORRELATION_ID,
});

describe('SorobanInvokeService.assertAuthorized (#1429)', () => {
  let incrementCounter: jest.Mock;
  let warnSpy: jest.SpyInstance;
  let service: SorobanInvokeService;

  const assertAuthorized = (
    caller: InvokeActor,
    correlationId: string = CORRELATION_ID,
  ): void =>
    (
      service as unknown as {
        assertAuthorized(actor: InvokeActor, correlationId: string): void;
      }
    ).assertAuthorized(caller, correlationId);

  const captureError = (fn: () => void): ForbiddenException => {
    try {
      fn();
    } catch (error) {
      return error as ForbiddenException;
    }
    throw new Error('expected assertAuthorized to throw');
  };

  beforeEach(() => {
    incrementCounter = jest.fn();
    warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    service = new SorobanInvokeService(undefined, undefined, {
      incrementCounter,
    } as unknown as MetricsService);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('keeps the (actor, correlationId) call shape and returns void', () => {
    expect(service).toBeInstanceOf(SorobanInvokeService);
    expect(assertAuthorized.length).toBe(2);
    expect(assertAuthorized(actor('owner'), CORRELATION_ID)).toBeUndefined();
  });

  it.each(['owner', 'guardian', 'api-key'] as const)(
    'authorizes %s without recording a denial',
    (role) => {
      expect(() => assertAuthorized(actor(role))).not.toThrow();
      expect(incrementCounter).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    },
  );

  it('refuses a delegate outright', () => {
    const error = captureError(() => assertAuthorized(actor('delegate')));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toEqual({
      code: InvokeErrorCode.INSUFFICIENT_ROLE,
      message: 'Your role may not invoke contracts',
      correlationId: CORRELATION_ID,
    });
  });

  it('refuses an empty actor', () => {
    const error = captureError(() =>
      assertAuthorized({} as unknown as InvokeActor),
    );

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toEqual({
      code: InvokeErrorCode.INSUFFICIENT_ROLE,
      message: 'Your role may not invoke contracts',
      correlationId: CORRELATION_ID,
    });
  });

  it('records the refusal as a metric and a correlated warning', () => {
    captureError(() => assertAuthorized(actor('delegate')));

    expect(incrementCounter).toHaveBeenCalledTimes(1);
    expect(incrementCounter).toHaveBeenCalledWith(
      'soroban_invoke_authz_denied',
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const [warning] = warnSpy.mock.calls[0] as [string];
    expect(warning).toContain('role=delegate');
    expect(warning).toContain(`correlationId=${CORRELATION_ID}`);
  });
});
