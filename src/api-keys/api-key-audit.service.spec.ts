import {
  ApiKeyAuditAction,
  ApiKeyAuditService,
  sameKey,
} from './api-key-audit.service';

describe('sameKey', () => {
  it('returns true when two events describe the same presented key', () => {
    const fingerprint = 'a'.repeat(64);

    expect(sameKey(fingerprint, fingerprint)).toBe(true);
  });

  it('returns false when the fingerprints differ (different presented keys)', () => {
    const fingerprint = 'a'.repeat(64);
    const otherFingerprint = 'b'.repeat(64);

    expect(sameKey(fingerprint, otherFingerprint)).toBe(false);
  });
});

describe('ApiKeyAuditService.recent', () => {
  const buildService = () => {
    const metrics = { incrementCounter: jest.fn() };
    const service = new ApiKeyAuditService(metrics as any);
    return { service, metrics };
  };

  const recordEvents = (service: ApiKeyAuditService, count: number) => {
    for (let i = 0; i < count; i += 1) {
      service.record({
        action: ApiKeyAuditAction.VALIDATED,
        fingerprint: `fp-${i}`,
        correlationId: `corr-${i}`,
        at: `2026-01-01T00:00:0${i}.000Z`,
      });
    }
  };

  it('keeps the recent(limit = 50): ApiKeyAuditEvent[] signature', () => {
    const { service } = buildService();

    expect(service.recent.length).toBe(0);
    expect(service.recent()).toEqual([]);
    expect(service.recent(1)).toEqual([]);
  });

  it('returns most recent events with newest last', () => {
    const { service } = buildService();
    recordEvents(service, 3);

    const result = service.recent(3);

    expect(result.map((event) => event.fingerprint)).toEqual([
      'fp-0',
      'fp-1',
      'fp-2',
    ]);
    expect(result[result.length - 1].fingerprint).toBe('fp-2');
  });

  it('defaults the limit to 50', () => {
    const { service } = buildService();
    recordEvents(service, 60);

    const result = service.recent();

    expect(result).toHaveLength(50);
    expect(result[0].fingerprint).toBe('fp-10');
    expect(result[result.length - 1].fingerprint).toBe('fp-59');
  });

  it('bounds the result by the limit argument', () => {
    const { service } = buildService();
    recordEvents(service, 10);

    expect(service.recent(5)).toHaveLength(5);
  });

  it('returns an empty list for a zero limit without throwing', () => {
    const { service } = buildService();
    recordEvents(service, 3);

    expect(service.recent(0)).toEqual([]);
  });

  it('returns an empty list for a negative limit without throwing', () => {
    const { service } = buildService();
    recordEvents(service, 3);

    expect(service.recent(-1)).toEqual([]);
  });

  it('returns an empty list for a non-integer limit without throwing', () => {
    const { service } = buildService();
    recordEvents(service, 3);

    expect(service.recent(1.5)).toEqual([]);
  });
});
