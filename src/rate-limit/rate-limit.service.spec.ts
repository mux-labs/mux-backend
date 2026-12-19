import {
  DEFAULT_DEVELOPER_QUOTA_RPM,
  DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
  DeveloperQuotaConfig,
  fresh,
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

describe('resolveDeveloperQuotaConfig', () => {
  it('keeps the exported call shape: (env?: NodeJS.ProcessEnv) => DeveloperQuotaConfig', () => {
    // Compile-time guard: the signature must stay exactly
    // `(env: NodeJS.ProcessEnv = process.env): DeveloperQuotaConfig`.
    const resolver: (
      env?: NodeJS.ProcessEnv,
    ) => DeveloperQuotaConfig = resolveDeveloperQuotaConfig;
    const config: DeveloperQuotaConfig = resolver({});

    expect(typeof resolveDeveloperQuotaConfig).toBe('function');
    expect(resolveDeveloperQuotaConfig.length).toBeLessThanOrEqual(1);
    expect(config).toEqual({
      enabled: false,
      limitRpm: DEFAULT_DEVELOPER_QUOTA_RPM,
      windowMs: DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
    });
  });

  it('defaults to process.env when called with no arguments', () => {
    const previous = process.env.DEVELOPER_QUOTAS_ENABLED;
    process.env.DEVELOPER_QUOTAS_ENABLED = 'true';
    try {
      expect(resolveDeveloperQuotaConfig().enabled).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env.DEVELOPER_QUOTAS_ENABLED;
      } else {
        process.env.DEVELOPER_QUOTAS_ENABLED = previous;
      }
    }
  });

  it('denies by default for empty input', () => {
    expect(resolveDeveloperQuotaConfig({})).toEqual({
      enabled: false,
      limitRpm: DEFAULT_DEVELOPER_QUOTA_RPM,
      windowMs: DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
    });
  });

  it('stays disabled for unrecognized or unauthorized values', () => {
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTAS_ENABLED: 'maybe' })
        .enabled,
    ).toBe(false);
    expect(
      resolveDeveloperQuotaConfig({ DEVELOPER_QUOTAS_ENABLED: 'false' })
        .enabled,
    ).toBe(false);
  });
});
