import {
  DEFAULT_DEVELOPER_QUOTA_RPM,
  DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
  DEFAULT_QUOTA_CLEANUP_BATCH_SIZE,
  DEFAULT_QUOTA_CLEANUP_INTERVAL_MS,
  DeveloperQuotaConfig,
  DeveloperQuotaErrorCode,
  fresh,
  MAX_DEVELOPER_QUOTA_RPM,
  MAX_QUOTA_CLEANUP_INTERVAL_MS,
  maxQuotaRpm,
  MIN_QUOTA_CLEANUP_INTERVAL_MS,
  RateLimitService,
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

describe('RateLimitService.storeWindow', () => {
  const buildService = (): RateLimitService =>
    new RateLimitService(
      {} as never,
      { rateLimitRecord: { deleteMany: jest.fn() } },
    );

  const storeWindowOf = (service: RateLimitService) =>
    (
      service as unknown as {
        storeWindow: (developerId: string, timestamps: number[]) => void;
      }
    ).storeWindow.bind(service);

  it('keeps the storeWindow(developerId: string, timestamps: number[]): void call shape', () => {
    const service = buildService();

    // Compile-time guard: widening the signature (e.g. adding a parameter or
    // returning a value) breaks this assignment.
    const storeWindow: (
      developerId: string,
      timestamps: number[],
    ) => void = storeWindowOf(service);

    expect(storeWindow.length).toBe(2);
    expect(storeWindow('dev-1', [1, 2])).toBeUndefined();
  });

  it('rejects an empty or unauthorized developer id', () => {
    const service = buildService();
    const storeWindow = storeWindowOf(service);

    expect(() => storeWindow('', [1])).toThrow(
      DeveloperQuotaErrorCode.UNATTRIBUTED_REQUEST,
    );
    expect(() => storeWindow('', [1])).toThrow(
      new Error(DeveloperQuotaErrorCode.UNATTRIBUTED_REQUEST),
    );
  });
});

describe('RateLimitService.cleanupOldRecords', () => {
  const buildService = (deleteMany = jest.fn()) =>
    new RateLimitService(
      {} as never,
      { rateLimitRecord: { deleteMany } },
    );

  it('keeps the cleanupOldRecords(windowMs, batchSize, now): Promise<number> call shape', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
    const service = buildService(deleteMany);

    // Compile-time guard: widening the signature (e.g. adding a parameter or
    // changing the return type) breaks this assignment.
    const cleanupOldRecords: (
      windowMs?: number,
      batchSize?: number,
      now?: number,
    ) => Promise<number> = service.cleanupOldRecords.bind(service);

    expect(service.cleanupOldRecords.length).toBe(3);
    await expect(cleanupOldRecords()).resolves.toBe(3);
  });

  it('applies the windowMs, batchSize and now defaults', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const service = buildService(deleteMany);
    const now = 1_700_000_000_000;

    await service.cleanupOldRecords(undefined, undefined, now);

    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        windowStart: {
          lt: new Date(now - DEFAULT_DEVELOPER_QUOTA_WINDOW_MS),
        },
      },
      take: DEFAULT_QUOTA_CLEANUP_BATCH_SIZE,
    });
  });

  it('rejects an empty or unauthorized window or batch', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const service = buildService(deleteMany);

    await expect(service.cleanupOldRecords(0, 10)).rejects.toThrow(
      DeveloperQuotaErrorCode.UNATTRIBUTED_REQUEST,
    );
    await expect(service.cleanupOldRecords(60_000, 0)).rejects.toThrow(
      DeveloperQuotaErrorCode.UNATTRIBUTED_REQUEST,
    );
    expect(deleteMany).not.toHaveBeenCalled();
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

describe('maxQuotaRpm', () => {
  it('takes the environment as its only argument', () => {
    expect(maxQuotaRpm.length).toBe(1);
  });

  it('falls back to the hard ceiling for an empty environment', () => {
    expect(maxQuotaRpm({})).toBe(MAX_DEVELOPER_QUOTA_RPM);
  });

  it('clamps an unauthorized value to the hard ceiling', () => {
    expect(
      maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: String(MAX_DEVELOPER_QUOTA_RPM * 10) }),
    ).toBe(MAX_DEVELOPER_QUOTA_RPM);
  });

  it('clamps a non-numeric value to the hard ceiling', () => {
    expect(maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: 'not-a-number' })).toBe(
      MAX_DEVELOPER_QUOTA_RPM,
    );
  });

  it('honours a configured ceiling below the hard ceiling', () => {
    expect(maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: '25' })).toBe(25);
  });

  it('never returns a ceiling below one', () => {
    expect(maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: '0' })).toBe(1);
    expect(maxQuotaRpm({ DEVELOPER_QUOTA_MAX_RPM: '-5' })).toBe(1);
  });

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
  it('keeps the exported call shape: (raw: unknown) => number', () => {
    // Compile-time guard: the signature must stay exactly
    // `export function resolveCleanupIntervalMs(raw: unknown): number`.
    const resolver: (raw: unknown) => number = resolveCleanupIntervalMs;
    const resolved: number = resolver(DEFAULT_QUOTA_CLEANUP_INTERVAL_MS);

    expect(typeof resolveCleanupIntervalMs).toBe('function');
    expect(resol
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
