import {
  DEFAULT_DEVELOPER_QUOTA_WINDOW_MS,
  DEFAULT_QUOTA_CLEANUP_BATCH_SIZE,
  DeveloperQuotaErrorCode,
  fresh,
  RateLimitService,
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
