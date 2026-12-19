import 'reflect-metadata';
import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  OPTIONAL_DEPS_METADATA,
  PARAMTYPES_METADATA,
  SELF_DECLARED_DEPS_METADATA,
} from '@nestjs/common/constants';
import {
  CURRENT_KEY_VERSION,
  KeyRotationErrorCode,
  KEY_ROTATION_ENABLED_ENV,
  ROTATION_REPLAY_WINDOW_MS,
  SUPPORTED_KEY_VERSIONS,
} from './key-rotation.model';
import type { KeyRotationActor, KeyRotationResult } from './key-rotation.model';
import type { MetricsService } from '../common/metrics/metrics.service';
import {
  KEY_ENVELOPE_PROVIDER,
  KeyRotationService,
  WALLET_KEY_STORE,
  type KeyEnvelopeProvider,
  type WalletKeyRecord,
  type WalletKeyStore,
} from './key-rotation.service';

const OWNER: KeyRotationActor = {
  subjectId: 'owner-1',
  role: 'owner',
  correlationId: 'corr-1',
};

const ENVELOPE_V1 = 'opaque-envelope-v1';
const ENVELOPE_V2 = 'opaque-envelope-v2';

function walletRecord(
  overrides: Partial<WalletKeyRecord> = {},
): WalletKeyRecord {
  return {
    id: 'wallet-1',
    userId: 'owner-1',
    keyVersion: 1,
    encryptionVersion: 1,
    secretVersion: 3,
    network: 'testnet',
    encryptedSecret: ENVELOPE_V1,
    ...overrides,
  };
}

function provider(
  reEncrypt: KeyEnvelopeProvider['reEncrypt'] = jest
    .fn()
    .mockResolvedValue({ encryptedSecret: ENVELOPE_V2, encryptionVersion: 2 }),
): KeyEnvelopeProvider {
  return { reEncrypt };
}

function buildService(
  options: {
    wallet?: WalletKeyRecord | null;
    envelopes?: KeyEnvelopeProvider;
  } = {},
) {
  const stored = options.wallet === undefined ? walletRecord() : options.wallet;
  const store: WalletKeyStore = {
    wallet: {
      findUnique: jest.fn(() => Promise.resolve(stored)),
      update: jest.fn(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...stored, ...data }),
      ),
    },
  };
  const metrics = { incrementCounter: jest.fn() } as unknown as MetricsService;
  const service = new KeyRotationService(store, options.envelopes, metrics);
  return { service, store, metrics };
}

function rotationLogOf(
  service: KeyRotationService,
): Map<string, KeyRotationResult> {
  return (service as unknown as { rotationLog: Map<string, KeyRotationResult> })
    .rotationLog;
}

/**
 * The exact shape `findReplay` is pinned to. `idempotencyKey` is optional and
 * the return is synchronous — widening either is a signature change.
 */
type FindReplaySignature = (
  walletId: string,
  targetKeyVersion: number,
  idempotencyKey?: string,
) => KeyRotationResult | null;

function findReplayOf(
  service: KeyRotationService,
  walletId: string,
  targetKeyVersion: number,
  idempotencyKey?: string,
): KeyRotationResult | null {
  const findReplay = (
    service as unknown as { findReplay: FindReplaySignature }
  ).findReplay;
  return findReplay.call(service, walletId, targetKeyVersion, idempotencyKey);
}

/**
 * The exact shape `replayKey` is pinned to: two required strings in, one
 * string out, synchronous. Widening or reordering it is a signature change.
 */
type ReplayKeySignature = (walletId: string, idempotencyKey: string) => string;

function replayKeyOf(
  service: KeyRotationService,
  walletId: string,
  idempotencyKey: string,
): string {
  const replayKey = (
    service as unknown as { replayKey: ReplayKeySignature }
  ).replayKey;
  return replayKey.call(service, walletId, idempotencyKey);
}

function assertRotationAuthorizedOf(
  service: KeyRotationService,
): (wallet: WalletKeyRecord, actor: KeyRotationActor) => void {
  return (
    service as unknown as {
      assertRotationAuthorized(
        wallet: WalletKeyRecord,
        actor: KeyRotationActor,
      ): void;
    }
  ).assertRotationAuthorized.bind(service);
}

function setRotationEnabled(enabled: boolean): void {
  if (enabled) {
    process.env[KEY_ROTATION_ENABLED_ENV] = 'true';
  } else {
    delete process.env[KEY_ROTATION_ENABLED_ENV];
  }
}

function rotationResult(
  rotatedAt: Date,
  overrides: Partial<KeyRotationResult> = {},
): KeyRotationResult {
  return {
    walletId: 'wallet-1',
    previousKeyVersion: 1,
    keyVersion: 2,
    secretVersion: 4,
    rotatedAt,
    applied: true,
    ...overrides,
  };
}

const initialFlag = process.env[KEY_ROTATION_ENABLED_ENV];
beforeEach(() => setRotationEnabled(false));
afterAll(() => {
  if (initialFlag === undefined) {
    delete process.env[KEY_ROTATION_ENABLED_ENV];
  } else {
    process.env[KEY_ROTATION_ENABLED_ENV] = initialFlag;
  }
});

describe('KeyRotationService.reEncrypt delegation (KeyEnvelopeProvider contract)', () => {
  it('re-encrypts the same opaque envelope under the new derivation scheme and persists only the returned envelope', async () => {
    setRotationEnabled(true);
    const reEncrypt = jest.fn().mockResolvedValue({
      encryptedSecret: ENVELOPE_V2,
      encryptionVersion: 2,
    });
    const { service, store } = buildService({ envelopes: { reEncrypt } });

    const result = await service.rotateKeyVersion(
      'wallet-1',
      2,
      OWNER,
      'idem-encrypt',
    );

    // The service hands the envelope through opaquely; it never derives key
    // material itself and never sees plaintext.
    expect(reEncrypt).toHaveBeenCalledTimes(1);
    expect(reEncrypt).toHaveBeenCalledWith({
      encryptedSecret: ENVELOPE_V1,
      fromKeyVersion: 1,
      toKeyVersion: 2,
    });
    expect(store.wallet.update).toHaveBeenCalledWith({
      where: { id: 'wallet-1' },
      data: expect.objectContaining({
        keyVersion: 2,
        encryptionVersion: 2,
        secretVersion: 4,
        encryptedSecret: ENVELOPE_V2,
      }),
    });
    expect(result).toEqual({
      walletId: 'wallet-1',
      previousKeyVersion: 1,
      keyVersion: 2,
      secretVersion: 4,
      rotatedAt: expect.any(Date),
      applied: true,
    });
    expect(JSON.stringify(result)).not.toContain('opaque-envelope');
  });

  it('fails closed when the provider refuses an envelope it cannot decrypt', async () => {
    setRotationEnabled(true);
    const reEncrypt = jest
      .fn()
      .mockRejectedValue(new Error('ciphertext authentication failed'));
    const { service, store, metrics } = buildService({
      envelopes: { reEncrypt },
    });

    const rotation = service.rotateKeyVersion(
      'wallet-1',
      2,
      OWNER,
      'idem-decrypt-fail',
    );

    await expect(rotation).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(rotation).rejects.toMatchObject({
      response: expect.objectContaining({
        code: KeyRotationErrorCode.DECRYPT_FAILED,
        // The provider's crypto detail must not leak to the caller.
        message: expect.not.stringContaining(
          'ciphertext authentication failed',
        ),
      }),
    });
    expect(store.wallet.update).not.toHaveBeenCalled();
    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'key_rotation_decrypt_failed',
    );
  });
});

describe('KeyRotationService.rotationLog (completed rotations Map)', () => {
  it('keys completed rotations by idempotency key', async () => {
    setRotationEnabled(true);
    const { service } = buildService({ envelopes: provider() });

    await service.rotateKeyVersion('wallet-1', 2, OWNER, 'idem-a');
    await service.rotateKeyVersion('wallet-1', 2, OWNER, 'idem-b');

    const log = rotationLogOf(service);
    expect([...log.keys()]).toEqual(['wallet-1:idem-a', 'wallet-1:idem-b']);
    expect(log.get('wallet-1:idem-a')).toMatchObject({
      walletId: 'wallet-1',
      keyVersion: 2,
      applied: true,
    });
  });

  it('treats an entry older than the replay window as absent and removes it', async () => {
    setRotationEnabled(true);
    const reEncrypt = jest.fn().mockResolvedValue({
      encryptedSecret: ENVELOPE_V2,
      encryptionVersion: 2,
    });
    const { service } = buildService({ envelopes: { reEncrypt } });
    const log = rotationLogOf(service);
    log.set(
      'wallet-1:idem-expired',
      rotationResult(new Date(Date.now() - ROTATION_REPLAY_WINDOW_MS - 1000)),
    );

    const replay = findReplayOf(service, 'wallet-1', 2, 'idem-expired');

    expect(replay).toBeNull();
    expect(log.has('wallet-1:idem-expired')).toBe(false);
  });

  it('prunes expired entries on write without losing live replays', async () => {
    setRotationEnabled(true);
    const reEncrypt = jest.fn().mockResolvedValue({
      encryptedSecret: ENVELOPE_V2,
      encryptionVersion: 2,
    });
    const { service } = buildService({ envelopes: { reEncrypt } });
    const log = rotationLogOf(service);
    log.set(
      'wallet-1:idem-expired',
      rotationResult(new Date(Date.now() - ROTATION_REPLAY_WINDOW_MS - 1000)),
    );
    const live = rotationResult(new Date());
    log.set('wallet-1:idem-live', live);

    await service.rotateKeyVersion('wallet-1', 2, OWNER, 'idem-new');

    expect(log.has('wallet-1:idem-expired')).toBe(false);
    expect(log.get('wallet-1:idem-live')).toEqual(live);
    expect(log.has('wallet-1:idem-new')).toBe(true);
    expect(log.size).toBe(2);

    const replay = await service.rotateKeyVersion(
      'wallet-1',
      2,
      OWNER,
      'idem-live',
    );
    expect(replay).toEqual({ ...live, applied: false });
    expect(reEncrypt).toHaveBeenCalledTimes(1);
  });
});

describe('KeyRotationService.findReplay (pinned signature and guard)', () => {
  it('keeps the (walletId, targetKeyVersion, idempotencyKey?) signature', () => {
    const findReplay = (
      KeyRotationService.prototype as unknown as {
        findReplay: FindReplaySignature;
      }
    ).findReplay;

    expect(typeof findReplay).toBe('function');
    // Three declared parameters: the third is optional, never required.
    expect(findReplay).toHaveLength(2);
  });

  it('returns null for an empty idempotency key without touching the log', () => {
    const { service } = buildService();
    const log = rotationLogOf(service);
    const live = rotationResult(new Date());
    log.set('wallet-1:idem-live', live);

    // The guard short-circuits before any lookup, so even a live entry for the
    // same wallet is not replayed when the caller supplies no key.
    expect(findReplayOf(service, 'wallet-1', 2)).toBeNull();
    expect(findReplayOf(service, 'wallet-1', 2, '')).toBeNull();
    expect(findReplayOf(service, 'wallet-1', 2, undefined)).toBeNull();
    expect(log.get('wallet-1:idem-live')).toEqual(live);
  });

  it('returns null for an unauthorized wallet id and never reads another wallet entry', () => {
    const { service } = buildService();
    const log = rotationLogOf(service);
    const live = rotationResult(new Date());
    log.set('wallet-1:idem-live', live);

    // A caller cannot replay wallet-1's rotation by presenting its idempotency
    // key under a wallet id they do not own.
    expect(findReplayOf(service, 'wallet-2', 2, 'idem-live')).toBeNull();
    expect(findReplayOf(service, 'wallet-1', 3, 'idem-live')).toBeNull();
    expect(log.get('wallet-1:idem-live')).toEqual(live);
  });

  it('returns the recorded result only for an exact (wallet, key, version) match', () => {
    const { service } = buildService();
    const log = rotationLogOf(service);
    const live = rotationResult(new Date());
    log.set('wallet-1:idem-live', live);

    expect(findReplayOf(service, 'wallet-1', 2, 'idem-live')).toEqual(live);
  });
});

describe('KeyRotationService.replayKey (pinned signature and guard)', () => {
  it('keeps the (walletId, idempotencyKey) signature', () => {
    const replayKey = (
      KeyRotationService.prototype as unknown as {
        replayKey: ReplayKeySignature;
      }
    ).replayKey;

    expect(typeof replayKey).toBe('function');
    // Two declared parameters, both required: no optional or extra arguments.
    expect(replayKey).toHaveLength(2);
  });

  it('namespaces the idempotency key by wallet id', () => {
    const { service } = buildService();

    expect(replayKeyOf(service, 'wallet-1', 'idem-a')).toBe('wallet-1:idem-a');
    expect(replayKeyOf(service, 'wallet-2', 'idem-a')).toBe('wallet-2:idem-a');
  });

  it('rejects an empty wallet id or idempotency key', () => {
    const { service } = buildService();

    expect(() => replayKeyOf(service, '', 'idem-a')).toThrow(
      BadRequestException,
    );
    expect(() => replayKeyOf(service, 'wallet-1', '')).toThrow(
      BadRequestException,
    );
  });

  it('rejects an unauthorized wallet id', () => {
    const { service } = buildService();

    expect(() => replayKeyOf(service, 'wallet-2', 'idem-a')).toThrow(
      ForbiddenException,
    );
  });
});

describe('KeyRotationService optional envelope provider (@Optional())', () => {
  it('marks only the envelope provider parameter as optional at DI level', () => {
    const optional = Reflect.getMetadata(
      OPTIONAL_DEPS_METADATA,
      KeyRotationService,
    ) as number[];
    expect(optional).toContain(1);
    expect(optional).not.toContain(0);
    expect(optional).not.toContain(2);

    const injections = Reflect.getMetadata(
      SELF_DECLARED_DEPS_METADATA,
      KeyRotationService,
    ) as Array<{ index: number; param: string }>;
    expect(injections).toEqual(
      expect.arrayContaining([
        { index: 0, param: WALLET_KEY_STORE },
        { index: 1, param: KEY_ENVELOPE_PROVIDER },
      ]),
    );
    // The required `metrics` parameter still follows the optional one.
    const paramTypes = Reflect.getMetadata(
      PARAMTYPES_METADATA,
      KeyRotationService,
    ) as unknown[];
    expect(paramTypes).toHaveLength(3);
  });

  it('still serves reads and the kill-switch gate when the provider is unbound', async () => {
    const { service } = buildService({ envelopes: undefined });

    expect(service.isKeyRotationEnabled()).toBe(false);
    await expect(
      service.getKeyMetadata('wallet-1', OWNER),
    ).resolves.toMatchObject({ walletId: 'wallet-1', keyVersion: 1 });

    setRotationEnabled(true);
    expect(service.isKeyRotationEnabled()).toBe(true);
  });

  it('refuses to rotate when the custody provider is unbound', async () => {
    setRotationEnabled(true);
    const { service, store, metrics } = buildService({
      envelopes: undefined,
    });

    const rotation = service.rotateKeyVersion(
      'wallet-1',
      2,
      OWNER,
      'idem-unbound',
    );

    await expect(rotation).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(rotation).rejects.toMatchObject({
      response: expect.objectContaining({
        code: KeyRotationErrorCode.DEPENDENCY_UNAVAILABLE,
      }),
    });
    expect(store.wallet.update).not.toHaveBeenCalled();
    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'key_rotation_envelope_provider_unbound',
    );
  });
});

describe('KeyRotationService.assertRotationAuthorized (signature + guard)', () => {
  it('keeps the (wallet: WalletKeyRecord, actor: KeyRotationActor) => void signature', () => {
    const { service } = buildService();
    const guard = assertRotationAuthorizedOf(service);

    expect(typeof guard).toBe('function');
    expect(guard.length).toBe(2);
    expect(guard(walletRecord(), OWNER)).toBeUndefined();
  });

  it('returns void for an authorized owner and for a guardian', () => {
    const { service } = buildService();
    const guard = assertRotationAuthorizedOf(service);

    expect(
      guard(walletRecord(), {
        subjectId: 'owner-1',
        role: 'owner',
        correlationId: 'corr-1',
      }),
    ).toBeUndefined();
    expect(
      guard(walletRecord(), {
        subjectId: 'guardian-1',
        role: 'guardian',
        correlationId: 'corr-2',
      }),
    ).toBeUndefined();
  });

  it('refuses an empty actor with a ForbiddenException', () => {
    const { service } = buildService();
    const guard = assertRotationAuthorizedOf(service);

    expect(() =>
      guard(walletRecord(), {} as unknown as KeyRotationActor),
    ).toThrow(ForbiddenException);
  });

  it('refuses an unauthorized owner and a delegate with the guard error code', () => {
    const { service, metrics } = buildService();
    const guard = assertRotationAuthorizedOf(service);

    expect(() =>
      guard(walletRecord(), {
        subjectId: 'intruder-1',
        role: 'owner',
        correlationId: 'corr-3',
      }),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: KeyRotationErrorCode.NOT_AUTHORIZED,
          correlationId: 'corr-3',
        }),
      }),
    );

    expect(() =>
      guard(walletRecord(), {
        subjectId: 'delegate-1',
        role: 'delegate',
        correlationId: 'corr-4',
      }),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: KeyRotationErrorCode.INSUFFICIENT_ROLE,
          correlationId: 'corr-4',
        }),
      }),
    );

    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'key_rotation_authz_denied',
    );
  });
});

describe('KeyRotationService.getKeyMetadata', () => {
  it('returns versions and network only — no field can carry key material', async () => {
    const { service, store } = buildService();

    const metadata = await service.getKeyMetadata('wallet-1', OWNER);

    expect(metadata).toEqual({
      walletId: 'wallet-1',
      keyVersion: 1,
      encryptionVersion: 1,
      secretVersion: 3,
      network: 'testnet',
      supported: SUPPORTED_KEY_VERSIONS.includes(1),
      upToDate: CURRENT_KEY_VERSION === 1,
    });
    expect(Object.keys(metadata).sort()).toEqual([
      'encryptionVersion',
      'keyVersion',
      'network',
      'secretVersion',
      'supported',
      'upToDate',
      'walletId',
    ]);
    expect(JSON.stringify(metadata)).not.toContain('opaque-envelope');
    expect(store.wallet.findUnique).toHaveBeenCalledWith({
      where: { id: 'wallet-1' },
    });
  });

  const readers: Array<[string, KeyRotationActor]> = [
    [
      'delegate',
      { subjectId: 'delegate-1', role: 'delegate', correlationId: 'c' },
    ],
    [
      'guardian',
      { subjectId: 'guardian-1', role: 'guardian', correlationId: 'c' },
    ],
    [
      'api-key',
      { subjectId: 'api-key-1', role: 'api-key', correlationId: 'c' },
    ],
    ['jwt', { subjectId: 'jwt-1', role: 'jwt', correlationId: 'c' }],
  ];

  it.each(readers)(
    'allows a %s principal to read metadata',
    async (_label, actor) => {
      const { service } = buildService();

      await expect(
        service.getKeyMetadata('wallet-1', actor),
      ).resolves.toMatchObject({ walletId: 'wallet-1', keyVersion: 1 });
    },
  );

  it('refuses a caller claiming ownership of a wallet they do not own', async () => {
    const { service } = buildService();
    const intruder: KeyRotationActor = {
      subjectId: 'intruder-1',
      role: 'owner',
      correlationId: 'c',
    };

    await expect(
      service.getKeyMetadata('wallet-1', intruder),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a missing wallet', async () => {
    const { service } = buildService({ wallet: null });

    await expect(
      service.getKeyMetadata('wallet-1', OWNER),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: KeyRotationErrorCode.WALLET_NOT_FOUND,
      }),
    });
  });

  it('refuses an invalid wallet id', async () => {
    const { service } = buildService();

    await expect(
      service.getKeyMetadata('../etc/passwd', OWNER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('KeyRotationService.assertReadAuthorized (private guard contract)', () => {
  type AssertReadAuthorized = (
    wallet: WalletKeyRecord,
    actor: KeyRotationActor,
  ) => void;

  function assertReadAuthorizedOf(service: KeyRotationService) {
    return (
      service as unknown as { assertReadAuthorized: AssertReadAuthorized }
    ).assertReadAuthorized.bind(service);
  }

  it('keeps the (wallet: WalletKeyRecord, actor: KeyRotationActor) => void signature', () => {
    const assertReadAuthorized = assertReadAuthorizedOf(buildService().service);

    expect(assertReadAuthorized).toBeInstanceOf(Function);
    expect(assertReadAuthorized.length).toBe(2);
    expect(assertReadAuthorized.name).toBe('bound assertReadAuthorized');
  });

  it('returns void for an authorized owner', () => {
    const { service, metrics } = buildService();

    const result = assertReadAuthorizedOf(service)(walletRecord(), OWNER);

    expect(result).toBeUndefined();
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('returns void for a non-owner principal', () => {
    const { service, metrics } = buildService();
    const delegate: KeyRotationActor = {
      subjectId: 'delegate-1',
      role: 'delegate',
      correlationId: 'c',
    };

    const result = assertReadAuthorizedOf(service)(walletRecord(), delegate);

    expect(result).toBeUndefined();
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('throws ForbiddenException NOT_AUTHORIZED for an unauthorized owner claim', () => {
    const { service, metrics } = buildService();
    const intruder: KeyRotationActor = {
      subjectId: 'intruder-1',
      role: 'owner',
      correlationId: 'corr-intruder',
    };

    let thrown: unknown;
    try {
      assertReadAuthorizedOf(service)(walletRecord(), intruder);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ForbiddenException);
    expect((thrown as ForbiddenException).getResponse()).toEqual({
      code: KeyRotationErrorCode.NOT_AUTHORIZED,
      message: 'You are not allowed to read this wallet key metadata',
      correlationId: 'corr-intruder',
    });
    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'key_metadata_authz_denied',
    );
  });

  it('throws for an empty actor subject claiming ownership', () => {
    const { service } = buildService();
    const emptyActor: KeyRotationActor = {
      subjectId: '',
      role: 'owner',
      correlationId: '',
    };

    expect(() =>
      assertReadAuthorizedOf(service)(walletRecord(), emptyActor),
    ).toThrow(ForbiddenException);
  });
});
