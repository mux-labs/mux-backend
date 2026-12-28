import {
  checkDenyByDefaultAuthz,
  checkEnvelopeAtRest,
  checkNoCommittedSecretMaterial,
  checkNoDirectCryptoKeyGeneration,
  checkNoStellarKeypairInMoneyPath,
  detectBypassOverride,
  ENVELOPE_AT_REST_FIELDS,
  runVerifier,
  scanLines,
  verifyConsolidation,
  type FileMap,
  type VerificationResult,
  loadFileMap,
  printHuman,
  type VerifySummary,
  checkCorrelationIdSupport,
  checkMainnetFlagFailClosed,
  summarize,
  checkRequiredDocs,
  checkResponseRedaction,
  walk,
} from './verify-key-management-consolidation';

describe('runVerifier', () => {
  it('has the expected call shape (argv: string[], env: Record<string, string | undefined>, rootDir?: string) => number', () => {
    const fn: (
      argv: string[],
      env: Record<string, string | undefined>,
      rootDir?: string,
    ) => number = runVerifier;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(2);
  });

  it('returns a non-zero exit code for an empty argv', () => {
    const exitCode = runVerifier([], {});
    expect(typeof exitCode).toBe('number');
    expect(exitCode).not.toBe(0);
  });

  it('returns a non-zero exit code for an unauthorized input', () => {
    const exitCode = runVerifier(['--unknown-flag'], { NODE_ENV: 'production' });
    expect(typeof exitCode).toBe('number');
    expect(exitCode).not.toBe(0);
  });
});

describe('detectBypassOverride', () => {
  it('has the expected call shape (env: Record<string, string | undefined>) => string | undefined', () => {
    const fn: (env: Record<string, string | undefined>) => string | undefined = detectBypassOverride;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('returns undefined for an empty env', () => {
    expect(detectBypassOverride({})).toBeUndefined();
  });

  it('returns undefined for an unauthorized env', () => {
    expect(detectBypassOverride({ NODE_ENV: 'production', BYPASS_AUTH: 'true' })).toBeUndefined();
  });
});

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
  });

  it('exposes the expected envelope-at-rest fields', () => {
    expect(ENVELOPE_AT_REST_FIELDS.length).toBeGreaterThan(0);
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
});

describe('verifyConsolidation', () => {
  it('has the expected call shape (files: FileMap) => VerificationResult[]', () => {
    const fn: (files: FileMap) => VerificationResult[] = verifyConsolidation;
    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('returns a list of verification results for an empty file map', () => {
    const results = verifyConsolidation({});
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
  });

  it('returns a non-empty list of results for an empty file map', () => {
    const results = verifyConsolidation({});
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
  });
});

describe('verifyConsolidation signature and guard', () => {
  it('accepts a FileMap and returns VerificationResult[]', () => {
    const files: FileMap = {};
    const results: VerificationResult[] = verifyConsolidation(files);

    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(typeof result.id).toBe('string');
      expect(typeof result.name).toBe('string');
      expect(['error', 'warning']).toContain(result.severity);
      expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
      expect(typeof result.message).toBe('string');
      expect(Array.isArray(result.locations)).toBe(true);
    }
  });

  it('fails closed on empty input with the current guard finding', () => {
    const results = verifyConsolidation({});
    const guard = results.find((r) => r.status === 'fail');

    expect(guard).toBeDefined();
    expect(guard?.severity).toBe('error');
    expect(guard?.id).toBe('KMV-000');
    expect(guard?.locations).toEqual([]);
  });
});

describe('loadFileMap signature and guard', () => {
  it('accepts a single rootDir: string and returns a FileMap', () => {
    const rootDir: string = '';
    const files: FileMap = loadFileMap(rootDir);

    expect(typeof files).toBe('object');
    expect(files).not.toBeNull();
  });

  it('fails closed on empty or unauthorized input with the current guard error', () => {
    expect(() => loadFileMap('')).toThrow();
  });
});

describe('printHuman signature and guard', () => {
  it('accepts (results, summary, rootDir) and returns void', () => {
    const results: VerificationResult[] = [];
    const summary: VerifySummary = {
      total: 0,
      passed: 0,
      failed: 0,
      warnings: 0,
      skipped: 0,
    };
    const rootDir: string = '';

    const output: void = printHuman(results, summary, rootDir);

    expect(output).toBeUndefined();
  });

  it('fails closed on empty or unauthorized input with the current guard error', () => {
    const results: VerificationResult[] = [];
    const summary: VerifySummary = {
      total: 0,
      passed: 0,
      failed: 0,
      warnings: 0,
      skipped: 0,
    };

    expect(() => printHuman(results, summary, '')).toThrow();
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

describe('checkResponseRedaction', () => {
  it('accepts a FileMap and returns a VerificationResult', () => {
    const files: FileMap = {};
    const result: VerificationResult = checkResponseRedaction(files);

    expect(typeof result.id).toBe('string');
    expect(typeof result.name).toBe('string');
    expect(['error', 'warning']).toContain(result.severity);
    expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
    expect(typeof result.message).toBe('string');
    expect(Array.isArray(result.locations)).toBe(true);
  });

  it('passes for an empty file map', () => {
    const result = checkResponseRedaction({});

    expect(result.status).toBe('pass');
    expect(result.locations).toEqual([]);
  });

  it('fails when a money-path response leaks an unauthorized/secret value', () => {
    const files: FileMap = {
      'src/wallets/wallet.service.ts': [
        'export class WalletService {',
        '  async getWallet() {',
        '    return { secretKey: this.custodyKey.secret };',
        '  }',
        '}',
      ].join('\n'),
    };

    const result = checkResponseRedaction(files);

    expect(result.status).toBe('fail');
    expect(result.severity).toBe('error');
    expect(result.locations).toEqual(['src/wallets/wallet.service.ts:3']);
  });
});

describe('checkRequiredDocs', () => {
  it('accepts a FileMap and returns a VerificationResult', () => {
    const files: FileMap = {};
    const result: VerificationResult = checkRequiredDocs(files);

    expect(typeof result.id).toBe('string');
    expect(typeof result.name).toBe('string');
    expect(['error', 'warning']).toContain(result.severity);
    expect(['pass', 'fail', 'warn', 'skip']).toContain(result.status);
    expect(typeof result.message).toBe('string');
    expect(Array.isArray(result.locations)).toBe(true);
  });

  it('fails for an empty file map (missing required docs guard)', () => {
    const result = checkRequiredDocs({});

    expect(result.status).toBe('fail');
    expect(result.severity).toBe('error');
    expect(result.locations).toEqual([]);
  });
});

describe('walk', () => {
  it('accepts (rootAbsolute: string, relativeDir: string) and returns string[]', () => {
    const rootAbsolute: string = '/tmp/does-not-exist';
    const relativeDir: string = '';
    const result: string[] = walk(rootAbsolute, relativeDir);

    expect(Array.isArray(result)).toBe(true);
  });

  it('returns an empty array for an empty or unauthorized input', () => {
    const result = walk('/tmp/does-not-exist', '');

    expect(result).toEqual([]);
  });
});
