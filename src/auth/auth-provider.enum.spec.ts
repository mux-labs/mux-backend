import {
  AuthProvider,
  getValidProviderNames,
  isValidAuthProvider,
} from './auth-provider.enum';

/**
 * Pins the public contract of `isValidAuthProvider` (issue #1422):
 *
 *  - the declaration stays `(provider: string): provider is AuthProvider`
 *    (a single string parameter, used as a type guard);
 *  - the body keeps guarding on the `AuthProvider` enum values, so empty and
 *    unauthorized input is rejected.
 */

type IsValidAuthProvider = typeof isValidAuthProvider;

// Compile-time pin: the signature must not be widened or narrowed.
const signaturePin: IsValidAuthProvider = (
  provider: string,
): provider is AuthProvider => isValidAuthProvider(provider);
void signaturePin;

describe('isValidAuthProvider', () => {
  it('declares exactly one string parameter', () => {
    expect(isValidAuthProvider.length).toBe(1);
  });

  it.each(Object.values(AuthProvider))('accepts %s', (provider) => {
    expect(isValidAuthProvider(provider)).toBe(true);
  });

  it('rejects an empty string', () => {
    expect(isValidAuthProvider('')).toBe(false);
  });

  it('rejects an unauthorized provider', () => {
    expect(isValidAuthProvider('UNAUTHORIZED_PROVIDER')).toBe(false);
  });

  it('rejects a provider that only differs by case', () => {
    expect(isValidAuthProvider('clerk')).toBe(false);
  });

  it('narrows the type to AuthProvider when it returns true', () => {
    const candidate: string = AuthProvider.CLERK;
    if (isValidAuthProvider(candidate)) {
      const narrowed: AuthProvider = candidate;
      expect(narrowed).toBe(AuthProvider.CLERK);
    } else {
      throw new Error('expected AuthProvider.CLERK to be a valid provider');
    }
  });
});

/**
 * Pins the public contract of `getValidProviderNames` (issue #1423):
 *
 *  - the declaration stays `(): string[]` (zero arguments, string[] result);
 *  - the body keeps deriving the names from the `AuthProvider` enum, so the
 *    guard cannot be replaced by a hardcoded or widened list.
 */

type GetValidProviderNames = typeof getValidProviderNames;

// Compile-time pin: the signature must not be widened or narrowed.
const getValidProviderNamesSignaturePin: GetValidProviderNames = (): string[] =>
  getValidProviderNames();
void getValidProviderNamesSignaturePin;

describe('getValidProviderNames', () => {
  it('declares zero parameters', () => {
    expect(getValidProviderNames.length).toBe(0);
  });

  it('returns the AuthProvider enum values', () => {
    expect(getValidProviderNames()).toEqual(Object.values(AuthProvider));
  });

  it('returns a fresh array on every call', () => {
    const first = getValidProviderNames();
    const second = getValidProviderNames();
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });

  it('never returns empty or unauthorized provider names', () => {
    const names = getValidProviderNames();
    expect(names).not.toHaveLength(0);
    expect(names).not.toContain('');
    expect(names).not.toContain('UNAUTHORIZED_PROVIDER');
    expect(names).not.toContain('clerk');
  });

  it('throws when called with an argument', () => {
    const callWithArgument = getValidProviderNames as unknown as (
      provider: string,
    ) => string[];
    expect(() => callWithArgument('UNAUTHORIZED_PROVIDER')).toThrow(TypeError);
  });
});
