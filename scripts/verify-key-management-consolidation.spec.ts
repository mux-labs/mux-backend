/**
 * Signature and guard tests for verifyConsolidation (#1521), loadFileMap (#1524),
 * and printHuman (#1525).
 *
 * These tests pin the exported signatures and the fail-closed guards they apply
 * to empty or unauthorized input, so a change to either the declaration or the
 * guard fails a focused test.
 */
import {
  loadFileMap,
  printHuman,
  verifyConsolidation,
  type FileMap,
  type VerificationResult,
  type VerifySummary,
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

describe('loadFileMap signature and guard', () => {
  it('accepts a single rootDir: string and returns a FileMap', () => {
    const rootDir: string = '';
    const files: FileMap = loadFileMap(rootDir);

    expect(typeof files).toBe('object');
    expect(files).not.toBeNull();
  });

  it('fails closed on empty or unauthorized input with the current guard error', () => {
    expect(() => loadFileMap('')).toThrow();
  });
});

describe('printHuman signature and guard', () => {
  it('accepts (results, summary, rootDir) and returns void', () => {
    const results: VerificationResult[] = [];
    const summary: VerifySummary = {
      total: 0,
      passed: 0,
      failed: 0,
      warnings: 0,
      skipped: 0,
    };
    const rootDir: string = '';

    const output: void = printHuman(results, summary, rootDir);

    expect(output).toBeUndefined();
  });

  it('fails closed on empty or unauthorized input with the current guard error', () => {
    const results: VerificationResult[] = [];
    const summary: VerifySummary = {
      total: 0,
      passed: 0,
      failed: 0,
      warnings: 0,
      skipped: 0,
    };

    expect(() => printHuman(results, summary, '')).toThrow();
  });
});
