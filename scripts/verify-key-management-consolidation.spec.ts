import {
  checkDenyByDefaultAuthz,
  verifyConsolidation,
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
