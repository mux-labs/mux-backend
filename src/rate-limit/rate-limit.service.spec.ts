import {
  fresh,
  resolveCleanupIntervalMs,
  resolveDeveloperQuotaConfig,
} from './rate-limit.service';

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

describe('toInt', () => {
  it('accepts integer values, including numeric strings', () => {
    expect(resolveCleanupIntervalMs(120_000)).toBe(120_000);
    expect(resolveCleanupIntervalMs('120000')).toBe(120_000);
  });

  it('falls back to the default for missing, empty, or non-integer values', () => {
    const fallback = resolveCleanupIntervalMs(undefined);

    expect(resolveCleanupIntervalMs(undefined)).toBe(fallback);
    expect(resolveCleanupIntervalMs(null)).toBe(fallback);
    expect(resolveCleanupIntervalMs('')).toBe(fallback);
    expect(resolveCleanupIntervalMs('abc')).toBe(fallback);
    expect(resolveCleanupIntervalMs('1.5')).toBe(fallback);
    expect(resolveCleanupIntervalMs(1.5)).toBe(fallback);
    expect(resolveCleanupIntervalMs(Number.NaN)).toBe(fallback);
    expect(resolveCleanupIntervalMs(Number.POSITIVE_INFINITY)).toBe(fallback);
  });

  it('falls back to the default for non-integer quota values', () => {
    const config = resolveDeveloperQuotaConfig({
      DEVELOPER_QUOTA_DEFAULT_RPM: '1.5',
      DEVELOPER_QUOTA_WINDOW_MS: 'abc',
    });

    expect(config.limitRpm).toBe(600);
    expect(config.windowMs).toBe(60_000);
  });
});
