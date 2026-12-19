import { AuthProvider, isValidAuthProvider } from './auth-provider.enum';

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
