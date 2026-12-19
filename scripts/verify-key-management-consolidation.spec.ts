import {
  checkDenyByDefaultAuthz,
  checkNoStellarKeypairInMoneyPath,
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
