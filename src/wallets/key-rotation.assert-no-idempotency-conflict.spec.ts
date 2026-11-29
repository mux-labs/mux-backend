import { ConflictException } from '@nestjs/common';
import { MetricsService } from '../common/metrics/metrics.service';
import { KeyRotationErrorCode } from './key-rotation.model';
import type { KeyRotationResult } from './key-rotation.model';
import { KeyRotationService } from './key-rotation.service';

describe('KeyRotationService.assertNoIdempotencyConflict', () => {
  const WALLET_ID = 'wallet-1';
  const IDEMPOTENCY_KEY = 'idem-key';

  const buildService = () => {
    const metrics = { incrementCounter: jest.fn() };
    const store = {
      wallet: { findUnique: jest.fn(), update: jest.fn() },
    };
    const envelopes = { reEncrypt: jest.fn() };
    const service = new KeyRotationService(
      store,
      envelopes,
      metrics as unknown as MetricsService,
    );
    return {
      rotationLog: (
        service as unknown as { rotationLog: Map<string, KeyRotationResult> }
      ).rotationLog,
      assertNoConflict: (targetKeyVersion: number, idempotencyKey?: string) =>
        (
          service as unknown as {
            assertNoIdempotencyConflict(
              walletId: string,
              targetKeyVersion: number,
              idempotencyKey?: string,
            ): void;
          }
        ).assertNoIdempotencyConflict(
          WALLET_ID,
          targetKeyVersion,
          idempotencyKey,
        ),
      metrics,
    };
  };

  const recordedResult = (keyVersion: number): KeyRotationResult => ({
    walletId: WALLET_ID,
    previousKeyVersion: 1,
    keyVersion,
    secretVersion: 3,
    rotatedAt: new Date(),
    applied: true,
  });

  it('accepts a fresh idempotency key (no recorded replay)', () => {
    const { assertNoConflict, metrics } = buildService();

    expect(assertNoConflict(2, IDEMPOTENCY_KEY)).toBeUndefined();
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('accepts a replay for the same target version', () => {
    const { assertNoConflict, rotationLog, metrics } = buildService();
    rotationLog.set(`${WALLET_ID}:${IDEMPOTENCY_KEY}`, recordedResult(2));

    expect(assertNoConflict(2, IDEMPOTENCY_KEY)).toBeUndefined();
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('refuses a changed target version with an idempotency conflict', () => {
    const { assertNoConflict, rotationLog, metrics } = buildService();
    rotationLog.set(`${WALLET_ID}:${IDEMPOTENCY_KEY}`, recordedResult(2));

    expect(() => assertNoConflict(3, IDEMPOTENCY_KEY)).toThrow(
      ConflictException,
    );
    try {
      assertNoConflict(3, IDEMPOTENCY_KEY);
    } catch (error) {
      expect((error as ConflictException).getResponse()).toMatchObject({
        code: KeyRotationErrorCode.IDEMPOTENCY_CONFLICT,
      });
    }
    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'key_rotation_idempotency_conflict',
    );
  });
});
