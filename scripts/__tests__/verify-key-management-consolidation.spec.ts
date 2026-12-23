import { describe, expect, it } from 'vitest';
import {
  checkConsolidationServicePresent,
  type FileMap,
  type VerificationResult,
} from '../verify-key-management-consolidation';

describe('checkConsolidationServicePresent', () => {
  it('accepts a single FileMap argument and returns a VerificationResult', () => {
    const files: FileMap = {};
    const result: VerificationResult = checkConsolidationServicePresent(files);
    expect(result).toBeDefined();
  });

  it('returns the expected error for an empty FileMap', () => {
    const result = checkConsolidationServicePresent({});
    expect(result).toEqual({
      ok: false,
      errors: [
        'Consolidation service file not found: src/services/consolidationService.ts',
      ],
    });
  });

  it('returns the expected error when the consolidation service is unauthorized', () => {
    const files: FileMap = {
      'src/services/consolidationService.ts':
        'export function consolidate() { return null; }',
    };
    const result = checkConsolidationServicePresent(files);
    expect(result).toEqual({
      ok: false,
      errors: [
        'Consolidation service is missing required authorization guard',
      ],
    });
  });
});
