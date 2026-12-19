import { describe, expect, it } from 'vitest';

import {
  collectOperations,
  sortKeys,
  stableStringify,
} from './check-openapi-drift';

describe('check-openapi-drift helpers', () => {
  describe('stableStringify', () => {
    it('keeps the (value: unknown) => string call shape', () => {
      const fn: (value: unknown) => string = stableStringify;
      expect(fn.length).toBe(1);
    });

    it('returns the JSON representation for empty and unauthorized inputs', () => {
      expect(stableStringify({})).toBe('{}');
      expect(stableStringify(undefined)).toBe(undefined as unknown as string);
      expect(stableStringify(null)).toBe('null');
      expect(stableStringify('')).toBe('""');
      expect(stableStringify(401)).toBe('401');
    });

    it('orders nested object keys deterministically', () => {
      expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(
        '{"a":{"c":3,"d":2},"b":1}',
      );
      expect(stableStringify({ z: [{ b: 1, a: 2 }], a: 0 })).toBe(
        '{"a":0,"z":[{"a":2,"b":1}]}',
      );
    });
  });

  describe('sortKeys', () => {
    it('keeps the (value: unknown) => unknown call shape', () => {
      const fn: (value: unknown) => unknown = sortKeys;
      expect(fn.length).toBe(1);
    });

    it('returns exact values for empty, primitive, null and array inputs', () => {
      expect(sortKeys({})).toEqual({});
      expect(sortKeys(null)).toBe(null);
      expect(sortKeys(undefined)).toBe(undefined);
      expect(sortKeys('text')).toBe('text');
      expect(sortKeys(42)).toBe(42);
      expect(sortKeys(true)).toBe(true);
      expect(sortKeys([3, 1, 2])).toEqual([3, 1, 2]);
    });

    it('sorts nested object keys', () => {
      expect(sortKeys({ b: 1, a: { d: 2, c: 3 } })).toEqual({
        a: { c: 3, d: 2 },
        b: 1,
      });
      expect(Object.keys(sortKeys({ b: 1, a: 2 }) as Record<string, unknown>)).toEqual([
        'a',
        'b',
      ]);
    });
  });

  describe('collectOperations', () => {
    it('keeps the (doc: Record<string, unknown>) => Set<string> call shape', () => {
      const fn: (doc: Record<string, unknown>) => Set<string> = collectOperations;
      expect(fn.length).toBe(1);
    });

    it('returns an empty Set for empty or pathless documents', () => {
      const empty = collectOperations({});
      expect(empty).toBeInstanceOf(Set);
      expect(empty.size).toBe(0);

      const noPaths = collectOperations({ openapi: '3.0.0', info: {} });
      expect(noPaths).toBeInstanceOf(Set);
      expect(noPaths.size).toBe(0);
    });

    it('collects METHOD /path entries and skips x- extension keys', () => {
      const doc = {
        paths: {
          '/items': {
            get: {},
            post: {},
            'x-internal': {},
          },
          '/items/{id}': {
            delete: {},
            parameters: [],
          },
        },
      };

      const operations = collectOperations(doc);
      expect(operations).toBeInstanceOf(Set);
      expect([...operations].sort()).toEqual([
        'DELETE /items/{id}',
        'GET /items',
        'POST /items',
      ]);
      expect([...operations].some((op) => op.includes('x-internal'))).toBe(false);
    });
  });
});