/**
 * Focused tests for the key-management consolidation verifier (#918, #1518).
 *
 * These tests pin the public contract of `checkResponseRedaction` so that a
 * change to its signature or to its guard behaviour fails CI.
 */
import {
  checkResponseRedaction,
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
