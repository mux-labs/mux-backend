import { fresh, RateLimitService } from './rate-limit.service';

describe('fresh', () => {
  it('returns the requested quota when it is within the ceiling', () => {
    expect(fresh(1)).toBe(1);
    expect(fresh(10)).toBe(10);
  });

  it('enforces a hard upper bound on any per-developer quota', () => {
    const ceiling = fresh(Number.MAX_SAFE_INTEGER);

    expect(Number.isFinite(ceiling)).toBe(true);
    expect(ceiling).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  it('does not accept a quota above the ceiling', () => {
    const ceiling = fresh(Number.MAX_SAFE_INTEGER);

    expect(fresh(ceiling)).toBe(ceiling);
    expect(fresh(ceiling + 1)).toBe(ceiling);
  });
});

describe('RateLimitService.reset', () => {
  const buildService = (): RateLimitService =>
    new RateLimitService(
      {} as never,
      { rateLimitRecord: { deleteMany: jest.fn() } },
    );

  it('keeps the reset(): void call shape', () => {
    const service = buildService();

    // Compile-time guard: widening the signature (e.g. adding a parameter or
    // returning a value) breaks this assignment.
    const reset: () => void = service.reset.bind(service);

    expect(service.reset.length).toBe(0);
    expect(reset()).toBeUndefined();
  });

  it('returns undefined and clears the in-process windows', async () => {
    const service = buildService();
    const config = { enabled: true, limitRpm: 1, windowMs: 60_000 };

    await service.checkDeveloperQuota('dev-1', config);
    const denied = await service.checkDeveloperQuota('dev-1', config);
    expect(denied.allowed).toBe(false);

    expect(service.reset()).toBeUndefined();

    const afterReset = await service.checkDeveloperQuota('dev-1', config);
    expect(afterReset.allowed).toBe(true);
  });
});
