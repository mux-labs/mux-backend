/**
 * Focused tests for the key-management consolidation verifier (#918, #1518, #1519, #1523).
 *
 * These tests pin the public contract of `checkResponseRedaction`,
 * `checkRequiredDocs`, and `walk` so that a change to their signatures or
 * guard behaviour fails CI.
 */
import {
  checkRequiredDocs,
  checkResponseRedaction,
  walk,
  type FileMap,
  type VerificationResult,
} from './verify-key-management-consolidation';

describe('checkResponseRedaction', () => {
  it('accepts a FileMap and returns a VerificationResult', () => {
    const files: FileMap = {};
    const result: VerificationResult = checkResponseRedaction(files);

    expect(typeof result.id).toBe('string');
    expect(typeof result.name).toBe('string');
    expect(['error', 'warning']).toContain(result.severity);
    expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
    expect(typeof result.message).toBe('string');
    expect(Array.isArray(result.locations)).toBe(true);
  });

  it('passes for an empty file map', () => {
    const result = checkResponseRedaction({});

    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('fails when a money-path response leaks an unauthorized/secret value', () => {
    const files: FileMap = {
      'src/wallets/wallet.service.ts': [
        'export class WalletService {',
        '  async getWallet() {',
        '    return { secretKey: this.custodyKey.secret };',
        '  }',
        '}',
      ].join('\n'),
    };

    const result = checkResponseRedaction(files);

    expect(result.status).toBe('fail');
    expect(result.severity).toBe('error');
    expect(result.locations).toEqual(['src/wallets/wallet.service.ts:3']);
  });
});

describe('checkRequiredDocs', () => {
  it('accepts a FileMap and returns a VerificationResult', () => {
    const files: FileMap = {};
    const result: VerificationResult = checkRequiredDocs(files);

    expect(typeof result.id).toBe('string');
    expect(typeof result.name).toBe('string');
    expect(['error', 'warning']).toContain(result.severity);
    expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
    expect(typeof result.message).toBe('string');
    expect(Array.isArray(result.locations)).toBe(true);
  });

  it('fails for an empty file map (missing required docs guard)', () => {
    const result = checkRequiredDocs({});

    expect(result.status).toBe('fail');
    expect(result.severity).toBe('error');
    expect(result.locations).toEqual([]);
  });
});

describe('walk', () => {
  it('accepts (rootAbsolute: string, relativeDir: string) and returns string[]', () => {
    const rootAbsolute: string = '/tmp/does-not-exist';
    const relativeDir: string = '';
    const result: string[] = walk(rootAbsolute, relativeDir);

    expect(Array.isArray(result)).toBe(true);
  });

  it('returns an empty array for an empty or unauthorized input', () => {
    const result = walk('/tmp/does-not-exist', '');

    expect(result).toEqual([]);
  });
});
