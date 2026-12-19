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

  it('keeps its single-parameter signature and returns false for empty or unauthorized input', () => {
    // Signature guard: the function must accept exactly one parameter and
    // remain a type predicate over `unknown`.
    expect(isPositiveStroopsString.length).toBe(1);
    const signature: (value: unknown) => value is string = isPositiveStroopsString;
    expect(typeof signature).toBe('function');

    // Call shape: a single argument, no options object.
    expect(isPositiveStroopsString('')).toBe(false);
    expect(isPositiveStroopsString(undefined)).toBe(false);
    expect(isPositiveStroopsString(null)).toBe(false);
    expect(isPositiveStroopsString(1)).toBe(false);
    expect(isPositiveStroopsString({})).toBe(false);
    expect(isPositiveStroopsString([])).toBe(false);
  });
});
