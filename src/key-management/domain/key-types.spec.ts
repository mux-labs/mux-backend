import { BadRequestException } from '@nestjs/common';
import {
  AUDIT_LOG_QUERY_ERROR_CODES,
  DEFAULT_AUDIT_LOG_LIMIT,
  MAX_AUDIT_LOG_LIMIT,
  normalizeAuditLogQueryParams,
} from './key-types';

function errorCodeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof BadRequestException) {
      const response = error.getResponse() as { code?: string };
      return response?.code;
    }
    throw error;
  }
  return undefined;
}

describe('normalizeAuditLogQueryParams', () => {
  describe('limit', () => {
    it('applies the documented default limit when omitted', () => {
      expect(normalizeAuditLogQueryParams({}).limit).toBe(
        DEFAULT_AUDIT_LOG_LIMIT,
      );
      expect(normalizeAuditLogQueryParams().limit).toBe(
        DEFAULT_AUDIT_LOG_LIMIT,
      );
    });

    it('keeps a valid limit', () => {
      expect(normalizeAuditLogQueryParams({ limit: 50 }).limit).toBe(50);
      expect(normalizeAuditLogQueryParams({ limit: MAX_AUDIT_LOG_LIMIT }).limit).toBe(
        MAX_AUDIT_LOG_LIMIT,
      );
    });

    it.each([0, -1, MAX_AUDIT_LOG_LIMIT + 1, 1.5, Number.NaN])(
      'rejects invalid limit %p with a stable error code',
      (limit) => {
        expect(() => normalizeAuditLogQueryParams({ limit })).toThrow(
          BadRequestException,
        );
        expect(errorCodeOf(() => normalizeAuditLogQueryParams({ limit }))).toBe(
          AUDIT_LOG_QUERY_ERROR_CODES.INVALID_LIMIT,
        );
      },
    );
  });

  describe('date range', () => {
    it('accepts valid ISO-8601 timestamps with startDate <= endDate', () => {
      const params = {
        startDate: '2024-01-01T00:00:00.000Z',
        endDate: '2024-06-01T00:00:00.000Z',
      };
      expect(normalizeAuditLogQueryParams(params)).toEqual({
        ...params,
        limit: DEFAULT_AUDIT_LOG_LIMIT,
      });
    });

    it('accepts equal startDate and endDate', () => {
      const params = {
        startDate: '2024-01-01T00:00:00.000Z',
        endDate: '2024-01-01T00:00:00.000Z',
      };
      expect(normalizeAuditLogQueryParams(params)).toEqual({
        ...params,
        limit: DEFAULT_AUDIT_LOG_LIMIT,
      });
    });

    it('rejects a startDate later than endDate with a stable error code', () => {
      const params = {
        startDate: '2024-06-01T00:00:00.000Z',
        endDate: '2024-01-01T00:00:00.000Z',
      };
      expect(() => normalizeAuditLogQueryParams(params)).toThrow(
        BadRequestException,
      );
      expect(errorCodeOf(() => normalizeAuditLogQueryParams(params))).toBe(
        AUDIT_LOG_QUERY_ERROR_CODES.INVALID_DATE_RANGE,
      );
    });

    it.each(['yesterday', '', '2024-13-45', '01/01/2024'])(
      'rejects non-ISO startDate %p with a stable error code',
      (startDate) => {
        expect(() => normalizeAuditLogQueryParams({ startDate })).toThrow(
          BadRequestException,
        );
        expect(errorCodeOf(() => normalizeAuditLogQueryParams({ startDate }))).toBe(
          AUDIT_LOG_QUERY_ERROR_CODES.INVALID_DATE_RANGE,
        );
      },
    );

    it('rejects a non-ISO endDate with a stable error code', () => {
      expect(() =>
        normalizeAuditLogQueryParams({ endDate: 'not-a-date' }),
      ).toThrow(BadRequestException);
      expect(
        errorCodeOf(() =>
          normalizeAuditLogQueryParams({ endDate: 'not-a-date' }),
        ),
      ).toBe(AUDIT_LOG_QUERY_ERROR_CODES.INVALID_DATE_RANGE);
    });
  });
});
