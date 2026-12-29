import { readFile, readdir } from 'node:fs/promises';
import { applyDemoMigrations } from '../cloudflare/screen-demo-db.mjs';
import { seedProposal } from '../cloudflare/seed-proposal.mjs';

// Shared baseline for the public bundle and upgrades from the pre-report demo.
export async function createDemoBaseline(SQL) {
  const root = new URL('../',import.meta.url);
  const migrationDirectory = new URL('drizzle/', root);
  const migrations = await Promise.all((await readdir(migrationDirectory)).filter(name => name.endsWith('.sql')).sort()
    .map(async filename => ({ filename, sql: await readFile(new URL(filename, migrationDirectory), 'utf8') })));
  migrations.push({ filename: 'demo:field-sample-parts', sql: await readFile(new URL('cloudflare/seed-pack-demo.sql', root), 'utf8') });
  const database = new SQL.Database();
  applyDemoMigrations(database, migrations);
  seedProposal(database);
  return {database,migrations};
}
