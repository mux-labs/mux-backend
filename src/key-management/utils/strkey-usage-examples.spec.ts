import { examplePreAuthAndSha256 } from './strkey-usage-examples';
import { StrKeyHelper } from './strkey.helper';

/**
 * Signature/behaviour lock for examplePreAuthAndSha256.
 *
 * The example is a documentation helper with a fixed, zero-argument
 * `void` signature. These tests pin that call shape and the values its
 * current body produces so the declaration cannot be widened or its
 * guards silently removed.
 */
describe('examplePreAuthAndSha256', () => {
  it('keeps the zero-argument void signature', () => {
    // Compile-time shape check: the declaration must stay
    // `function examplePreAuthAndSha256(): void`.
    const fn: () => void = examplePreAuthAndSha256;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(0);
  });

  it('returns undefined for the empty (no-argument) call', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    try {
      const result = examplePreAuthAndSha256();
      expect(result).toBeUndefined();
    } finally {
      logSpy.mockRestore();
    }
  });

  it('logs valid pre-auth tx and SHA256 hash values for its fixed inputs', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    try {
      examplePreAuthAndSha256();

      const lines = logSpy.mock.calls.map((call) => String(call[0]));
      expect(lines).toHaveLength(4);
      expect(lines[0]).toMatch(/^Pre-auth tx: T/);
      expect(lines[1]).toMatch(/^SHA256 hash: X/);
      expect(lines[2]).toBe('Pre-auth tx valid: true');
      expect(lines[3]).toBe('SHA256 hash valid: true');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('rejects unauthorized (non-32-byte) input through the helper guard', () => {
    // The example's guard is the StrKeyHelper buffer validation it relies
    // on: an empty/unauthorized buffer must be rejected, never encoded.
    const helper = new StrKeyHelper();

    expect(() => helper.encodePreAuthTx(Buffer.alloc(0))).toThrow(
      /requires a 32-byte buffer/,
    );
    expect(() => helper.encodeSha256Hash(Buffer.alloc(0))).toThrow(
      /requires a 32-byte buffer/,
    );
  });
});
