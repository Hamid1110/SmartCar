// Drops and rebuilds the database: schema → triggers → views → indexes → roles → seed
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initDb, applySchema, dropAll, closeDb, dbMode, DATA_DIR } from './db.js';
import { seed } from './seed.js';
import { seedExtras, seedTrackers } from './seedExtras.js';

export async function rebuild(log = console.log) {
  log('• applying schema files…');
  const files = await applySchema();
  log(`  ✓ ${files.join(', ')}`);
  log('• seeding demo data…');
  await seed(log);
  await seedExtras(log);
  await seedTrackers(log);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.env.DATABASE_URL) fs.rmSync(path.join(DATA_DIR, 'pgdata'), { recursive: true, force: true });
  await initDb();
  console.log(`Database: ${dbMode()}`);
  if (process.env.DATABASE_URL) await dropAll();
  await rebuild();
  await closeDb();
}
