import { ConfigService } from '@nestjs/config';
import { RateLimitCleanupWorker } from './rate-limit-cleanup.worker';
import { RateLimitService } from './rate-limit.service';

const makeConfig = (env: Record<string, string | undefined>) =>
  ({
    get: (key: string, def?: unknown) => env[key] ?? def,
  }) as unknown as ConfigService;

describe('RateLimitCleanupWorker', () => {
  let rateLimitService: { cleanupOldRecords: jest.Mock };
  let worker: RateLimitCleanupWorker | undefined;

  const build = (env: Record<string, string | undefined>) =>
    new RateLimitCleanupWorker(
      rateLimitService as unknown as RateLimitService,
      makeConfig(env),
    );

  beforeEach(() => {
    rateLimitService = { cleanupOldRecords: jest.fn() };
    worker = undefined;
  });

  afterEach(() => {
    worker?.onModuleDestroy();
  });

  describe('deny-by-default', () => {
    it.each([undefined, 'false'])(
      'is disabled when RATE_LIMIT_CLEANUP_ENABLED is %p',
      async (flag) => {
        worker = build({ RATE_LIMIT_CLEANUP_ENABLED: flag });

        await expect(worker.run()).resolves.toBe(0);
        expect(rateLimitService.cleanupOldRecords).not.toHaveBeenCalled();
      },
    );
  });

  describe('isEnabled signature', () => {
    it('takes no arguments and returns a boolean', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });

      const isEnabled: () => boolean = worker.isEnabled.bind(worker);
      expect(worker.isEnabled.length).toBe(0);
      expect(typeof worker.isEnabled()).toBe('boolean');
      expect(isEnabled()).toBe(true);
    });

    it('returns false for empty input (deny-by-default)', () => {
      worker = build({});

      expect(worker.isEnabled()).toBe(false);
    });

    it('returns false for unauthorized input and ignores extra arguments', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'false' });

      const call = worker.isEnabled as (...args: unknown[]) => boolean;
      expect(call.call(worker, 'unauthorized', { admin: true })).toBe(false);
    });
  });

  describe('re-entrancy guard', () => {
    it('skips an overlapping run while a previous pass is in flight', async () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });

      let resolveFirst!: (n: number) => void;
      rateLimitService.cleanupOldRecords.mockReturnValueOnce(
        new Promise<number>((resolve) => {
          resolveFirst = resolve;
        }),
      );

      const first = worker.run();
      const second = await worker.run();

      expect(second).toBe(0);
      expect(rateLimitService.cleanupOldRecords).toHaveBeenCalledTimes(1);

      resolveFirst(5);
      await expect(first).resolves.toBe(5);
    });
  });

  describe('onModuleInit', () => {
    it('takes no parameters and returns void', () => {
      expect(RateLimitCleanupWorker.prototype.onModuleInit).toHaveLength(0);
      expect(
        RateLimitCleanupWorker.prototype.onModuleInit.constructor.name,
      ).toBe('Function');
    });

    it('returns undefined and schedules nothing when disabled', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'false' });
      const setIntervalSpy = jest.spyOn(global, 'setInterval');

      const result = worker.onModuleInit();

      expect(result).toBeUndefined();
      expect(setIntervalSpy).not.toHaveBeenCalled();
      setIntervalSpy.mockRestore();
    });

    it('returns undefined and schedules a tick when enabled', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });
      const setIntervalSpy = jest.spyOn(global, 'setInterval');

      const result = worker.onModuleInit();

      expect(result).toBeUndefined();
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      setIntervalSpy.mockRestore();
    });
  });

  describe('onModuleDestroy', () => {
    it('takes no parameters and returns void', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });

      expect(worker.onModuleDestroy.length).toBe(0);
      expect(worker.onModuleDestroy()).toBeUndefined();
    });

    it('clears the timer and returns undefined when enabled', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });
      worker.onModuleInit();
      const timer = (worker as unknown as { timer: NodeJS.Timeout | null })
        .timer;
      expect(timer).not.toBeNull();

      expect(worker.onModuleDestroy()).toBeUndefined();
      expect(
        (worker as unknown as { timer: NodeJS.Timeout | null }).timer,
      ).toBeNull();
      clearInterval(timer as NodeJS.Timeout);
    });

    it('is a no-op returning undefined when the worker is disabled', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'false' });

      expect(worker.onModuleDestroy()).toBeUndefined();
      expect(
        (worker as unknown as { timer: NodeJS.Timeout | null }).timer,
      ).toBeNull();
    });
  });

  describe('run() signature', () => {
    it('keeps the async run(): Promise<number> call shape', () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'false' });

      const run: () => Promise<number> = worker.run.bind(worker);

      expect(run).toBeInstanceOf(Function);
      expect(worker.run.length).toBe(0);
      expect(worker.run.constructor.name).toBe('AsyncFunction');
      const pending = worker.run();
      expect(pending).toBeInstanceOf(Promise);
      await expect(pending).resolves.toBe(0);
    });

    it('returns 0 for empty/unauthorized input when the worker is disabled', async () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'false' });

      await expect(worker.run()).resolves.toBe(0);
      expect(rateLimitService.cleanupOldRecords).not.toHaveBeenCalled();
    });
  });

  describe('fail-closed, non-fatal', () => {
    it('resolves to 0 when cleanupOldRecords rejects', async () => {
      worker = build({ RATE_LIMIT_CLEANUP_ENABLED: 'true' });
      rateLimitService.cleanupOldRecords.mockRejectedValueOnce(
        new Error('database unavailable'),
      );

      await expect(worker.run()).resolves.toBe(0);
    });
  });
});
