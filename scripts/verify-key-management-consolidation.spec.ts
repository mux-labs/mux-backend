import {
  checkDenyByDefaultAuthz,
  checkEnvelopeAtRest,
  checkNoStellarKeypairInMoneyPath,
  ENVELOPE_AT_REST_FIELDS,
  type FileMap,
  type VerificationResult,
} from './verify-key-management-consolidation';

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
