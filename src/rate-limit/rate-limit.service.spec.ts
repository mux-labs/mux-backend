import {
  DEFAULT_DEVELOPER_QUOTA_RPM,
  DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
  DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
  DeveloperQuotaConfig,
  MAX_QUOTA_CLEANUP_INTERVAL_MS,
  MIN_QUOTA_CLEANUP_INTERVAL_MS,
  RateLimitService,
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

describe('RateLimitService.isQuotaEnabled', () => {
  const service = new RateLimitService(
    {} as never,
    {} as never,
  );

  it('keeps the call shape: (env?: NodeJS.ProcessEnv) => boolean', () => {
    // Compile-time guard: the signature must stay exactly
    // `isQuotaEnabled(env: NodeJS.ProcessEnv = process.env): boolean`.
    const isQuotaEnabled: (env?: NodeJS.ProcessEnv) => boolean =
      service.isQuotaEnabled.bind(service);
    const enabled: boolean = isQuotaEnabled({});

    expect(typeof service.isQuotaEnabled).toBe('function');
    expect(service.isQuotaEnabled.length).toBeLessThanOrEqual(1);
    expect(enabled).toBe(false);
  });

  it('denies by default for empty input', () => {
    expect(service.isQuotaEnabled({})).toBe(false);
  });

  it('stays disabled for unrecognized or unauthorized values', () => {
    expect(
      service.isQuotaEnabled({ DEVELOPER_QUOTAS_ENABLED: 'maybe' }),
    ).toBe(false);
    expect(
      service.isQuotaEnabled({ DEVELOPER_QUOTAS_ENABLED: 'false' }),
    ).toBe(false);
  });

  it('defaults to process.env when called with no arguments', () => {
    const previous = process.env.DEVELOPER_QUOTAS_ENABLED;
    process.env.DEVELOPER_QUOTAS_ENABLED = 'true';
    try {
      expect(service.isQuotaEnabled()).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env.DEVELOPER_QUOTAS_ENABLED;
      } else {
        process.env.DEVELOPER_QUOTAS_ENABLED = previous;
      }
    }
  });
});

describe('resolveCleanupIntervalMs', () => {
  it('keeps the exported call shape: (raw: unknown) => number', () => {
    // Compile-time guard: the signature must stay exactly
    // `export function resolveCleanupIntervalMs(raw: unknown): number`.
    const resolver: (raw: unknown) => number = resolveCleanupIntervalMs;
    const resolved: number = resolver(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);

    expect(typeof resolveCleanupIntervalMs).toBe('function');
    expect(resolveCleanupIntervalMs.length).toBe(1);
    expect(resolved).toBe(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);
  });

  it('falls back to the default for empty input', () => {
    expect(resolveCleanupIntervalMs(undefined)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(null)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs('')).toBe(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);
  });

  it('falls back to the default for unauthorized input', () => {
    expect(resolveCleanupIntervalMs('not-a-number')).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs({})).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
    expect(resolveCleanupIntervalMs(Number.NaN)).toBe(
      DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
    );
  });

  it('clamps out-of-bounds values instead of hot-looping or stalling', () => {
    expect(resolveCleanupIntervalMs(0)).toBe(MIN_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs(-1)).toBe(MIN_QUOTA_CLEANUP_INTERVAL_MS);
    expect(resolveCleanupIntervalMs(Number.MAX_SAFE_INTEGER)).toBe(
      MAX_QUOTA_CLEANUP_INTERVAL_MS,
    );
  });
});
