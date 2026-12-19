import { Test, TestingModule } from '@nestjs/testing';
import { AuthMetricsService } from './auth-metrics.service';

describe('AuthMetricsService', () => {
  let service: AuthMetricsService;
  let debugSpy: jest.SpyInstance;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AuthMetricsService],
    }).compile();

    service = module.get<AuthMetricsService>(AuthMetricsService);
    debugSpy = jest
      .spyOn((service as any).logger, 'debug')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('emits the outcome log line for recordAttemptOutcome', () => {
    service.recordAttemptOutcome('success', 42);

    expect(debugSpy).toHaveBeenCalledWith(
      'auth_attempt outcome=success latency=42ms',
    );
  });

  it('emits the result log line for recordAttemptResult', () => {
    service.recordAttemptResult('clerk', true);

    expect(debugSpy).toHaveBeenCalledWith(
      'auth_attempt provider=clerk success=true',
    );
  });

  describe('recordFailure', () => {
    it('keeps the (provider: string, reason: string) => void signature', () => {
      expect(service.recordFailure).toHaveLength(2);
      expect(typeof service.recordFailure).toBe('function');
    });

    it('logs the provider and reason and increments the failure counter', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      const result = service.recordFailure('clerk', 'invalid_token');

      expect(debugSpy).toHaveBeenCalledWith(
        'auth_failure provider=clerk reason=invalid_token',
      );
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: 'clerk',
        outcome: 'failure',
      });
      expect(result).toBeUndefined();
    });

    it('still records the failure for empty provider and reason input', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      const result = service.recordFailure('', '');

      expect(debugSpy).toHaveBeenCalledWith(
        'auth_failure provider= reason=',
      );
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: '',
        outcome: 'failure',
      });
      expect(result).toBeUndefined();
    });

    it('still records the failure for unauthorized input', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      const result = service.recordFailure('clerk', 'unauthorized');

      expect(debugSpy).toHaveBeenCalledWith(
        'auth_failure provider=clerk reason=unauthorized',
      );
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: 'clerk',
        outcome: 'failure',
      });
      expect(result).toBeUndefined();
    });
  });

  describe('recordAttempt', () => {
    it('keeps the (boolean | string, string | number) signature', () => {
      expect(service.recordAttempt).toHaveLength(2);
      expect(typeof service.recordAttempt).toBe('function');
    });

    it('logs the outcome branch for a string outcome and numeric latency', () => {
      service.recordAttempt('success', 42);

      expect(debugSpy).toHaveBeenCalledWith(
        'auth_attempt outcome=success latency=42ms',
      );
    });

    it('logs the provider branch for a boolean success and string provider', () => {
      service.recordAttempt(true, 'clerk');

      expect(debugSpy).toHaveBeenCalledWith(
        'auth_attempt provider=clerk success=true',
      );
    });

    it('returns undefined for empty input', () => {
      expect(service.recordAttempt('', 0)).toBeUndefined();
      expect(debugSpy).toHaveBeenCalledWith(
        'auth_attempt outcome= latency=0ms',
      );
    });

    it('returns undefined for unauthorized input', () => {
      expect(service.recordAttempt(false, 'unauthorized')).toBeUndefined();
      expect(debugSpy).toHaveBeenCalledWith(
        'auth_attempt provider=unauthorized success=false',
      );
    });
  });

  describe('recordSuccess', () => {
    it('keeps the (provider: string): void signature', () => {
      expect(service.recordSuccess).toHaveLength(1);
      expect(typeof service.recordSuccess).toBe('function');
    });

    it('logs and increments the success counter for a provider', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      expect(service.recordSuccess('clerk')).toBeUndefined();
      expect(debugSpy).toHaveBeenCalledWith('auth_success provider=clerk');
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: 'clerk',
        outcome: 'success',
      });
    });

    it('returns undefined for empty input', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      expect(service.recordSuccess('')).toBeUndefined();
      expect(debugSpy).toHaveBeenCalledWith('auth_success provider=');
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: '',
        outcome: 'success',
      });
    });

    it('returns undefined for unauthorized input', () => {
      const incrementSpy = jest
        .spyOn((service as any).metricsService, 'incrementCounter')
        .mockImplementation(() => undefined);

      expect(service.recordSuccess('unauthorized')).toBeUndefined();
      expect(debugSpy).toHaveBeenCalledWith(
        'auth_success provider=unauthorized',
      );
      expect(incrementSpy).toHaveBeenCalledWith('auth_attempts_total', {
        provider: 'unauthorized',
        outcome: 'success',
      });
    });
  });
    });
  });
});
