import {
  fresh,
  maxQuotaRpm,
  MAX_DEVELOPER_QUOTA_RPM,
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
});
