import {
  checkCorrelationIdSupport,
  checkDenyByDefaultAuthz,
  checkEnvelopeAtRest,
  checkMainnetFlagFailClosed,
  checkNoCommittedSecretMaterial,
  checkNoDirectCryptoKeyGeneration,
  checkNoStellarKeypairInMoneyPath,
  ENVELOPE_AT_REST_FIELDS,
  scanLines,
  summarize,
  verifyConsolidation,
  type FileMap,
  type VerificationResult,
  type VerifySummary,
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

describe('summarize', () => {
  it('has the expected call shape (results: VerificationResult[]) => VerifySummary', () => {
    const fn: (results: VerificationResult[]) => VerifySummary = summarize;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('returns a zeroed summary for an empty results array', () => {
    const summary = summarize([]);
    expect(summary).toEqual({
      total: 0,
      passed: 0,
      failed: 0,
      errors: 0,
      warnings: 0,
      ok: true,
    });
  });

  it('fails closed when an unauthorized result is present', () => {
    const unauthorized: VerificationResult = {
      id: 'KMV-004',
      title: 'Deny-by-default authz',
      severity: 'error',
      status: 'fail',
      message: 'unauthorized',
      locations: [],
    };
    const summary = summarize([unauthorized]);
    expect(summary.total).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.ok).toBe(false);
  });
});

describe('checkCorrelationIdSupport', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkCorrelationIdSupport;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('fails closed for an empty file map', () => {
    const result = checkCorrelationIdSupport({});
    expect(result.id).toBe('KMV-002');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([]);
    expect(result.message).toMatch(/correlation/i);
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
      expect(result.locations).toEqual([FILTER, WALLET]);
    });
  });
});

describe('checkEnvelopeAtRest', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkEnvelopeAtRest;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('fails closed for an empty file map', () => {
    const result = checkEnvelopeAtRest({});
    expect(result.id).toBe('KMV-005');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([]);
    expect(result.message).toMatch(/envelope/i);
  });

  it('exposes the expected envelope-at-rest fields', () => {
    expect(ENVELOPE_AT_REST_FIELDS).toEqual(
      expect.arrayContaining(['ciphertext', 'nonce', 'tag', 'keyId']),
    );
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
    expect(result.id).toBe('KMV-006');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });
});

describe('checkMainnetFlagFailClosed', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult', () => {
    const fn: (files: FileMap) => VerificationResult = checkMainnetFlagFailClosed;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('fails closed for an empty file map', () => {
    const result = checkMainnetFlagFailClosed({});
    expect(result.id).toBe('KMV-007');
    expect(result.severity).toBe('error');
    expect(result.status).toBe('fail');
    expect(result.locations).toEqual([]);
    expect(result.message).toMatch(/mainnet/i);
  });
});

describe('verifyConsolidation', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult[]', () => {
    const fn: (files: FileMap) => VerificationResult[] = verifyConsolidation;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('returns a non-empty list of results for an empty file map', () => {
    const results = verifyConsolidation({});
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
  });
});
