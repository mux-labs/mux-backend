import { MetricsService } from '../common/metrics/metrics.service';
import {
  ROTATION_REPLAY_WINDOW_MS,
  type KeyRotationResult,
} from './key-rotation.model';
import { KeyRotationService } from './key-rotation.service';

describe('KeyRotationService.pruneRotationLog', () => {
  const buildService = () => {
    const store = {
      wallet: { findUnique: jest.fn(), update: jest.fn() },
    };
    const envelopes = { reEncrypt: jest.fn() };
    const service = new KeyRotationService(store, envelopes, {
      incrementCounter: jest.fn(),
    } as unknown as MetricsService);
    return {
      rotationLog: (
        service as unknown as { rotationLog: Map<string, KeyRotationResult> }
      ).rotationLog,
      prune: () =>
        (service as unknown as { pruneRotationLog(): void }).pruneRotationLog(),
    };
  };

  const result = (rotatedAt: Date): KeyRotationResult => ({
    walletId: 'wallet-1',
    previousKeyVersion: 1,
    keyVersion: 2,
    secretVersion: 3,
    rotatedAt,
    applied: true,
  });

  it('drops expired replay entries without touching unexpired ones', () => {
    const { rotationLog, prune } = buildService();
    const now = Date.now();
    const expired = result(new Date(now - ROTATION_REPLAY_WINDOW_MS - 1000));
    const fresh = result(new Date(now - 1000));
    rotationLog.set('expired', expired);
    rotationLog.set('fresh', fresh);

    prune();

    expect(rotationLog.has('expired')).toBe(false);
    expect(rotationLog.get('fresh')).toBe(fresh);
  });

  it('keeps the log bounded by removing every stale entry', () => {
    const { rotationLog, prune } = buildService();
    const now = Date.now();
    for (let i = 0; i < 5; i += 1) {
      rotationLog.set(
        `stale-${i}`,
        result(new Date(now - ROTATION_REPLAY_WINDOW_MS - i)),
      );
    }

    prune();

    expect(rotationLog.size).toBe(0);
  });
});
