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
});
