import {
  checkDenyByDefaultAuthz,
  checkEnvelopeAtRest,
  checkNoCommittedSecretMaterial,
  checkNoDirectCryptoKeyGeneration,
  checkNoStellarKeypairInMoneyPath,
  ENVELOPE_AT_REST_FIELDS,
  scanLines,
  verifyConsolidation,
  type FileMap,
  type VerificationResult,
} from './verify-key-management-consolidation';

describe('scanLines', () => {
  it('has the expected call shape (files: FileMap, predicate: (rel: string, line: string, lineNo: number) => boolean) => string[]', () => {
    const fn: (
      files: FileMap,
      predicate: (rel: string, line: string, lineNo: number) => boolean,
    ) => string[] = scanLines;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(2);
  });

  it('returns an empty array for an empty file map', () => {
    const predicate = jest.fn(() => true);
    const result = scanLines({}, predicate);
    expect(result).toEqual([]);
    expect(predicate).not.toHaveBeenCalled();
  });

  it('passes (rel, line, lineNo) to the predicate and collects matching locations', () => {
    const files: FileMap = {
      'src/a.ts': 'first\nsecond\nthird\n',
    };
    const seen: Array<[string, string, number]> = [];
    const result = scanLines(files, (rel, line, lineNo) => {
      seen.push([rel, line, lineNo]);
      return line === 'second';
    });
    expect(seen).toEqual([
      ['src/a.ts', 'first', 1],
      ['src/a.ts', 'second', 2],
      ['src/a.ts', 'third', 3],
    ]);
    expect(result).toEqual(['src/a.ts:2']);
  });

  it('returns an empty array when no line matches', () => {
    const files: FileMap = {
      'src/a.ts': 'alpha\nbeta\n',
    };
    expect(scanLines(files, () => false)).toEqual([]);
  });
});

describe('checkNoDirectCryptoKeyGeneration', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkNoDirectCryptoKeyGeneration;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('passes for an empty file map', () => {
    const result = checkNoDirectCryptoKeyGeneration({});
    expect(result.id).toBe('KMV-001');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('fails when a money-path service generates keys directly', () => {
    const files: FileMap = {
      'src/wallets/wallet.service.ts':
        "export class WalletService {\n  generate() { return generateKeyPairSync('ed25519'); }\n}\n",
    };
    const result = checkNoDirectCryptoKeyGeneration(files);
    expect(result.id).toBe('KMV-001');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual(['src/wallets/wallet.service.ts:2']);
  });
});

describe('checkNoCommittedSecretMaterial', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkNoCommittedSecretMaterial;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('passes for an empty file map', () => {
    const result = checkNoCommittedSecretMaterial({});
    expect(result.id).toBe('KMV-003');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('fails when committed secret material is present', () => {
    const files: FileMap = {
      'src/config/secrets.ts': "export const SECRET = 'SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';\n",
    };
    const result = checkNoCommittedSecretMaterial(files);
    expect(result.id).toBe('KMV-003');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual(['src/config/secrets.ts:1']);
  });
});

describe('checkDenyByDefaultAuthz', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkDenyByDefaultAuthz;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('fails closed for an empty file map', () => {
    const result = checkDenyByDefaultAuthz({});
    expect(result.id).toBe('KMV-004');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([]);
    expect(result.message).toMatch(/deny-by-default/i);
  });

  it('fails when a controller lacks an explicit authz guard', () => {
    const files: FileMap = {
      'src/wallets/wallets.controller.ts':
        "@Controller('wallets')\nexport class WalletsController {\n  @Get()\n  list() { return []; }\n}\n",
    };
    const result = checkDenyByDefaultAuthz(files);
    expect(result.status).toBe('fail');
    expect(result.locations).toContain('src/wallets/wallets.controller.ts:1');
  });

  describe('documented deny-by-default behavior', () => {
    const FILTER = 'src/common/filters/http-exception.filter.ts';
    const WALLET = 'src/wallets/wallet.service.ts';

    const compliantFiles = (): FileMap => ({
      [FILTER]: [
        'export const PUBLIC_ENDPOINT_ALLOWLIST: readonly string[] = [',
        "  '/health',",
        '];',
        'export function isPublic(path: string): boolean {',
        '  return PUBLIC_ENDPOINT_ALLOWLIST.some((entry) => entry === path);',
        '}',
      ].join('\n'),
      [WALLET]: [
        'export class WalletService {',
        '  register(actor: Actor) {',
        "    if (actor.role !== 'owner') {",
        "      throw new ForbiddenException('wallet.register denied');",
        '    }',
        '  }',
        '  setSuccessor(actor: Actor) {',
        "    if (!['owner', 'delegate', 'guardian'].includes(actor.role)) {",
        "      throw new ForbiddenException('successor.set denied');",
        '    }',
        '  }',
        '}',
      ].join('\n'),
    });

    it('passes when the public allowlist gate and owner/delegate/guardian authz are present', () => {
      const result = checkDenyByDefaultAuthz(compliantFiles());
      expect(result.id).toBe('KMV-008');
      expect(result.severity).toBe('error');
      expect(result.status).toBe('pass');
      expect(result.message).toMatch(/deny by default/i);
      expect(result.locations).toEqual([FILTER, WALLET]);
    });

    it('fails when the PUBLIC_ENDPOINT_ALLOWLIST deny-by-default gate is missing', () => {
      const files = compliantFiles();
      files[FILTER] = [
        'export function isPublic(path: string): boolean {',
        "  return path === '/health';",
        '}',
      ].join('\n');

      const result = checkDenyByDefaultAuthz(files);
      expect(result.status).toBe('fail');
      expect(result.message).toContain(
        `${FILTER} does not define the PUBLIC_ENDPOINT_ALLOWLIST deny-by-default gate`,
      );
      expect(result.locations).toEqual([FILTER, WALLET]);
    });

    it('fails when owner-only authorization for custody-key mutations is missing', () => {
      const files = compliantFiles();
      files[WALLET] = [
        'export class WalletService {',
        '  register(actor: Actor) {',
        '    return actor;',
        '  }',
        '  setSuccessor(actor: Actor) {',
        "    if (!['owner', 'delegate', 'guardian'].includes(actor.role)) {",
        "      throw new ForbiddenException('successor.set denied');",
        '    }',
        '  }',
        '}',
      ].join('\n');

      const result = checkDenyByDefaultAuthz(files);
      expect(result.status).toBe('fail');
      expect(result.message).toContain(
        `${WALLET} does not enforce owner-only authorization for custody-key mutations`,
      );
    });

    it('fails when the owner/delegate/guardian role whitelist is missing', () => {
      const files = compliantFiles();
      files[WALLET] = [
        'export class WalletService {',
        '  register(actor: Actor) {',
        "    if (actor.role !== 'owner') {",
        "      throw new ForbiddenException('wallet.register denied');",
        '    }',
        '  }',
        '  setSuccessor(actor: Actor) {',
        "    if (actor.role !== 'owner') {",
        "      throw new ForbiddenException('successor.set denied');",
        '    }',
        '  }',
        '}',
      ].join('\n');

      const result = checkDenyByDefaultAuthz(files);
      expect(result.status).toBe('fail');
      expect(result.message).toContain(
        `${WALLET} does not whitelist owner/delegate/guardian roles for authorized mutations`,
      );
    });

    it('reports every missing invariant at once and never passes on a partial allowlist', () => {
      const result = checkDenyByDefaultAuthz({
        [FILTER]: 'export const PUBLIC_ENDPOINT_ALLOWLIST = [];',
        [WALLET]: 'export class WalletService {}',
      });
      expect(result.status).toBe('fail');
      expect(result.message).toContain('PUBLIC_ENDPOINT_ALLOWLIST deny-by-default gate');
      expect(result.message).toContain('owner-only authorization');
      expect(result.message).toContain('owner/delegate/guardian roles');
    });
  });
});

describe('checkNoStellarKeypairInMoneyPath', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkNoStellarKeypairInMoneyPath;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('passes for an empty file map', () => {
    const result = checkNoStellarKeypairInMoneyPath({});
    expect(result.id).toBe('KMV-002');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('passes when money-path services do not construct Stellar keypairs', () => {
    const files: FileMap = {
      'src/wallets/wallets.service.ts':
        'export class WalletsService {\n  constructor(private readonly keys: KeyManagementService) {}\n}\n',
      'src/key-management/key-management.service.ts':
        'const kp = Keypair.random();\nconst other = Keypair.fromSecret(secret);\n',
    };
    const result = checkNoStellarKeypairInMoneyPath(files);
    expect(result.id).toBe('KMV-002');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('fails when a money-path service constructs a Stellar keypair', () => {
    const files: FileMap = {
      'src/payments/payments.service.ts':
        'export class PaymentsService {\n  create() {\n    return Keypair.random();\n  }\n}\n',
      'src/wallets/wallets.service.ts': 'const kp = Keypair.fromSecret(secret);\n',
      'src/orchestration/orchestration.service.ts': 'const kp = new Keypair(publicKey);\n',
    };
    const result = checkNoStellarKeypairInMoneyPath(files);
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([
      'src/orchestration/orchestration.service.ts:1',
      'src/payments/payments.service.ts:3',
      'src/wallets/wallets.service.ts:1',
    ]);
    expect(result.message).toMatch(/custody-key layer/i);
  });

  it('ignores spec files and commented-out keypair construction', () => {
    const files: FileMap = {
      'src/wallets/wallets.service.spec.ts': 'const kp = Keypair.random();\n',
      'src/wallets/wallets.service.ts': '// const kp = Keypair.random();\n',
    };
    const result = checkNoStellarKeypairInMoneyPath(files);
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });
});

describe('checkEnvelopeAtRest', () => {
  const SCHEMA = 'prisma/schema.prisma';

  const walletSchema = (fields: string[]): FileMap => ({
    [SCHEMA]: [
      'model Wallet {',
      '  id String @id',
      ...fields.map((field) => `  ${field}`),
      '}',
      '',
      'model Payment {',
      '  id String @id',
      '}',
    ].join('\n'),
  });

  const envelopeFields = [
    'encryptedSecret String',
    'encryptionVersion Int',
    'keyVersion Int',
  ];

  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkEnvelopeAtRest;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('passes when the Wallet model carries the versioned envelope fields', () => {
    const result = checkEnvelopeAtRest(walletSchema(envelopeFields));
    expect(result.id).toBe('KMV-004');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
    expect(result.message).toMatch(/versioned envelope/i);
    expect(result.message).toMatch(/never be stored in plaintext/i);
  });

  it('fails closed when prisma/schema.prisma is missing', () => {
    const result = checkEnvelopeAtRest({});
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([SCHEMA]);
    expect(result.message).toMatch(/not found/i);
  });

  it('fails when the Wallet model stores key material in plaintext only', () => {
    const result = checkEnvelopeAtRest(walletSchema(['secretKey String']));
    expect(result.status).toBe('fail');
    expect(result.message).toContain('Key material must never be stored in plaintext.');
    expect(result.locations).toEqual(
      ENVELOPE_AT_REST_FIELDS.map((field) => `${SCHEMA}:model Wallet (${field})`),
    );
  });

  it('fails when any single envelope field is missing from the Wallet model', () => {
    for (const field of ENVELOPE_AT_REST_FIELDS) {
      const partial = envelopeFields.filter((line) => !line.startsWith(field));
      const result = checkEnvelopeAtRest(walletSchema(partial));
      expect(result.status).toBe('fail');
      expect(result.message).toContain(field);
      expect(result.locations).toEqual([`${SCHEMA}:model Wallet (${field})`]);
    }
  });

  it('ignores envelope fields declared on a model other than Wallet', () => {
    const files: FileMap = {
      [SCHEMA]: [
        'model Wallet {',
        '  id String @id',
        '}',
        '',
        'model CustodyKey {',
        ...envelopeFields.map((field) => `  ${field}`),
        '}',
      ].join('\n'),
    };
    const result = checkEnvelopeAtRest(files);
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual(
      ENVELOPE_AT_REST_FIELDS.map((field) => `${SCHEMA}:model Wallet (${field})`),
    );
  });
});

describe('verifyConsolidation', () => {
  const EXPECTED_CHECK_IDS = [
    'KMV-001',
    'KMV-002',
    'KMV-003',
    'KMV-004',
    'KMV-005',
    'KMV-006',
    'KMV-007',
    'KMV-008',
    'KMV-009',
    'KMV-010',
    'KMV-011',
    'KMV-012',
  ];

  const sampleFiles: FileMap = {
    'src/wallets/wallet.service.ts':
      "export class WalletService {\n  generate() { return generateKeyPairSync('ed25519'); }\n}\n",
    'src/common/dto/error-envelope.dto.ts': 'export enum ErrorCode { X = 1 }\n',
  };

  it('runs every check over the file map', () => {
    const results = verifyConsolidation(sampleFiles);
    expect(results).toHaveLength(EXPECTED_CHECK_IDS.length);
    expect(results.map((r) => r.id)).toEqual(EXPECTED_CHECK_IDS);
    for (const result of results) {
      expect(typeof result.name).toBe('string');
      expect(['error', 'warning']).toContain(result.severity);
      expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
      expect(typeof result.message).toBe('string');
      expect(Array.isArray(result.locations)).toBe(true);
    }
  });

  it('is pure and deterministic: same input yields same results sorted by check id', () => {
    const first = verifyConsolidation(sampleFiles);
    const second = verifyConsolidation(sampleFiles);
    expect(second).toEqual(first);
    expect(first.map((r) => r.id)).toEqual([...first.map((r) => r.id)].sort());
    expect(sampleFiles).toEqual({
      'src/wallets/wallet.service.ts':
        "export class WalletService {\n  generate() { return generateKeyPairSync('ed25519'); }\n}\n",
      'src/common/dto/error-envelope.dto.ts': 'export enum ErrorCode { X = 1 }\n',
    });
  });

  it('is safe for concurrent or replayed invocations', async () => {
    const baseline = verifyConsolidation(sampleFiles);
    const runs = await Promise.all(
      Array.from({ length: 5 }, () => Promise.resolve(verifyConsolidation(sampleFiles))),
    );
    for (const run of runs) {
      expect(run).toEqual(baseline);
    }
    expect(verifyConsolidation(sampleFiles)).toEqual(baseline);
  });

  it('reports the failure path for an empty file map', () => {
    const results = verifyConsolidation({});
    expect(results.map((r) => r.id)).toEqual(EXPECTED_CHECK_IDS);
    const byId = new Map(results.map((r) => [r.id, r]));
    expect(byId.get('KMV-001')?.status).toBe('pass');
    expect(byId.get('KMV-004')?.status).toBe('fail');
    expect(byId.get('KMV-004')?.locations).toContain('prisma/schema.prisma');
    expect(byId.get('KMV-005')?.status).toBe('fail');
    expect(byId.get('KMV-011')?.status).toBe('fail');
    expect(byId.get('KMV-012')?.status).toBe('warn');
  });
});
