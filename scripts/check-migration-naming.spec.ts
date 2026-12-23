import { validateMigrationEntries, MigrationEntry } from './check-migration-naming';

describe('validateMigrationEntries', () => {
  it('accepts MigrationEntry[] and returns string[]', () => {
    const entries: MigrationEntry[] = [
      { name: 'migration_lock.toml', isDirectory: false, hasMigrationSql: false },
    ];
    const result: string[] = validateMigrationEntries(entries);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([]);
  });

  it('reports the missing lock file guard for empty input', () => {
    const result = validateMigrationEntries([]);
    expect(result).toEqual([
      'prisma/migrations/migration_lock.toml is missing. Prisma requires this lock file ' +
        'to pin the migration provider; commit it before merging.',
    ]);
  });

  it('reports unauthorized loose files', () => {
    const entries: MigrationEntry[] = [
      { name: 'migration_lock.toml', isDirectory: false, hasMigrationSql: false },
      { name: 'README.md', isDirectory: false, hasMigrationSql: false },
    ];
    const result = validateMigrationEntries(entries);
    expect(result).toEqual([
      '"README.md" is a loose file directly under prisma/migrations/. ' +
        'Every migration must live in its own "<timestamp>_<name>/migration.sql" folder.',
    ]);
  });
});
