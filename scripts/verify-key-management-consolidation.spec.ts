/**
 * Signature and guard tests for verifyConsolidation (#1521).
 *
 * These tests pin the exported signature of `verifyConsolidation` and the
 * fail-closed guard it applies to empty or unauthorized input, so a change to
 * either the declaration or the guard fails a focused test.
 */
import {
  verifyConsolidation,
  type FileMap,
  type VerificationResult,
} from './verify-key-management-consolidation';

describe('verifyConsolidation signature and guard', () => {
  it('accepts a FileMap and returns VerificationResult[]', () => {
    const files: FileMap = {};
    const results: VerificationResult[] = verifyConsolidation(files);

    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(typeof result.id).toBe('string');
      expect(typeof result.name).toBe('string');
      expect(['error', 'warning']).toContain(result.severity);
      expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
      expect(typeof result.message).toBe('string');
      expect(Array.isArray(result.locations)).toBe(true);
    }
  });

  it('fails closed on empty input with the current guard finding', () => {
    const results = verifyConsolidation({});
    const guard = results.find((r) => r.status === 'fail');

    expect(guard).toBeDefined();
    expect(guard?.severity).toBe('error');
    expect(guard?.id).toBe('KMV-000');
    expect(guard?.locations).toEqual([]);
  });
});
