import {
  checkDenyByDefaultAuthz,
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
