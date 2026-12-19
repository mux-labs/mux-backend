import {
  DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
  fresh,
  MAX_DEVELOPER_QUOTA_RPM,
  MAX_QUOTA_CLEANUP_INTERVAL_MS,
  maxQuotaRpm,
  MIN_QUOTA_CLEANUP_INTERVAL_MS,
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

describe('maxQuotaRpm', () => {
  it('is the hard ceiling on per-developer quotas', () => {
    expect(maxQuotaRpm({})).toBe(MAX_DEVELOPER_QUOTA_RPM);
    expect(
      maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: String(MAX_DEVELOPER_QUOTA_RPM) }),
    ).toBe(MAX_DEVELOPER_QUOTA_RPM);
  });

  it('tightens every quota when DEVELOPER_QUOTA_MAX_RPM is lowered', () => {
    const env = { DEVELOPER_QUOTA_MAX_RPM: '50' };

    expect(maxQuotaRpm(env)).toBe(50);
    expect(
      resolveDeveloperQuotaConfig({
        ...env,
        DEVELOPER_QUOTA_DEFAULT_RPM: '600',
      }).limitRpm,
    ).toBe(50);
  });

  it('is clamped to MAX_DEVELOPER_QUOTA_RPM so configuration cannot raise it', () => {
    expect(
      maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: String(MAX_DEVELOPER_QUOTA_RPM * 10) }),
    ).toBe(MAX_DEVELOPER_QUOTA_RPM);
    expect(
      maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: String(Number.MAX_SAFE_INTEGER) }),
    ).toBe(MAX_DEVELOPER_QUOTA_RPM);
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

describe('resolveCleanupIntervalMs', () => {
  it('clamps out-of-bounds integers to the documented bounds', () => {
    expect(resolveCleanupIntervalMs(0)).toBe(MIN_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs(-1)).toBe(MIN_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs(MIN_QUOTA_CLEANUP_INTERVAL_MS - 1)).toBe(
      MIN_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(MAX_QUOTA_CLEANUP_INTERVAL_MS + 1)).toBe(
      MAX_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(Number.MAX_SAFE_INTEGER)).toBe(
      MAX_QUOTA_CLEANUP_INTERVAL_MS,
    );
  });

  it('keeps in-bounds integers, including the bounds themselves', () => {
    expect(resolveCleanupIntervalMs(MIN_QUOTA_CLEANUP_INTERVAL_MS)).toBe(
      MIN_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(MAX_QUOTA_CLEANUP_INTERVAL_MS)).toBe(
      MAX_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(120_000)).toBe(120_000);
    expect(resolveCleanupIntervalMs('120000')).toBe(120_000);
  });

  it('falls back to the default for missing, empty, or non-integer values', () => {
    expect(resolveCleanupIntervalMs(undefined)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(null)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs('')).toBe(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs('abc')).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs('1.5')).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(1.5)).toBe(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs(Number.NaN)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
  });
});

describe('resolveDeveloperQuotaConfig', () => {
  it('is deny-by-default and uses the documented defaults', () => {
    const config = resolveDeveloperQuotaConfig({});

    expect(config.enabled).toBe(false);
    expect(config.limitRpm).toBe(600);
    expect(config.windowMs).toBe(60_000);
  });

  it('enables enforcement only for an explicit truthy value', () => {
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTAS_ENABLED: 'true' }).enabled,
    ).toBe(true);
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTAS_ENABLED: 'maybe' }).enabled,
    ).toBe(false);
  });

  it('clamps out-of-range integers instead of rejecting them', () => {
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTA_DEFAULT_RPM: '0' }).limitRpm,
    ).toBe(1);
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTA_DEFAULT_RPM: '-5' }).limitRpm,
    ).toBe(1);
    expect(
      resolveDeveloperQuotaConfig({
        DEVELOPER_QUOTA_DEFAULT_RPM: String(MAX_DEVELOPER_QUOTA_RPM * 10),
      }).limitRpm,
    ).toBe(MAX_DEVELOPER_QUOTA_RPM);
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTA_WINDOW_MS: '0' }).windowMs,
    ).toBe(1);
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTA_WINDOW_MS: '-100' }).windowMs,
    ).toBe(1);
  });

  it('falls back to the default for invalid integer values', () => {
    const config = resolveDeveloperQuotaConfig({
      DEVELOPER_QUOTA_DEFAULT_RPM: 'not-a-number',
      DEVELOPER_QUOTA_WINDOW_MS: '1.5',
    });

    expect(config.limitRpm).toBe(600);
    expect(config.windowMs).toBe(60_000);
  });
});
