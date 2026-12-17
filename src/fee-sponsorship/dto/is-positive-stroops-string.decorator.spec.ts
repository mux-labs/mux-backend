import { isPositiveStroopsString } from './is-positive-stroops-string.decorator';

describe('isPositiveStroopsString', () => {
  it('accepts positive integer stroop strings', () => {
    expect(isPositiveStroopsString('1')).toBe(true);
    expect(isPositiveStroopsString('10000000')).toBe(true);
    expect(isPositiveStroopsString('12345678901234567890')).toBe(true);
  });

  it('rejects zero', () => {
    expect(isPositiveStroopsString('0')).toBe(false);
  });

  it('rejects signed values', () => {
    expect(isPositiveStroopsString('+1')).toBe(false);
    expect(isPositiveStroopsString('-1')).toBe(false);
  });

  it('rejects decimal points', () => {
    expect(isPositiveStroopsString('1.0')).toBe(false);
    expect(isPositiveStroopsString('0.1')).toBe(false);
  });

  it('rejects exponents', () => {
    expect(isPositiveStroopsString('1e5')).toBe(false);
    expect(isPositiveStroopsString('1E5')).toBe(false);
  });

  it('rejects leading zeros', () => {
    expect(isPositiveStroopsString('01')).toBe(false);
    expect(isPositiveStroopsString('0010000000')).toBe(false);
  });

  it('rejects non-numeric and empty strings', () => {
    expect(isPositiveStroopsString('')).toBe(false);
    expect(isPositiveStroopsString('abc')).toBe(false);
    expect(isPositiveStroopsString('1a')).toBe(false);
    expect(isPositiveStroopsString(' 1')).toBe(false);
    expect(isPositiveStroopsString('1 ')).toBe(false);
  });
});
