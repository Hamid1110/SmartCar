// Database adapter.
//  - DATABASE_URL set  → real PostgreSQL server via node-postgres pool
//  - otherwise         → embedded PostgreSQL (PGlite) persisted in server/data/pgdata
// Both expose the same API: query(), exec(), tx(fn, userId)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../data');
export const SQL_DIR = path.resolve(__dirname, '../sql');

const NUMERIC = 1700, INT8 = 20;
const parsers = { [NUMERIC]: (v) => (v === null ? null : parseFloat(v)), [INT8]: (v) => (v === null ? null : Number(v)) };

let mode = null;
export const TIMEZONE = process.env.DB_TIMEZONE || 'Asia/Karachi';
let lite = null;
let pool = null;

export function dbMode() { return mode; }

export async function initDb() {
  if (process.env.DATABASE_URL) {
    pg.types.setTypeParser(NUMERIC, parsers[NUMERIC]);
    pg.types.setTypeParser(INT8, parsers[INT8]);
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20, options: `-c timezone=${TIMEZONE}` });
    await pool.query('select 1');
    mode = 'postgres';
  } else {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    lite = await PGlite.create(path.join(DATA_DIR, 'pgdata'), { parsers });
    await lite.exec(`SET TIME ZONE '${TIMEZONE}'`);
    mode = 'pglite';
  }
  return mode;
}

export async function closeDb() {
  if (lite) await lite.close();
  if (pool) await pool.end();
}

function norm(r) {
  return { rows: r.rows, rowCount: r.rowCount ?? r.affectedRows ?? r.rows.length, fields: r.fields };
}

/** Single statement with $1..$n params (auto-commit). */
export async function query(sql, params = []) {
  if (pool) return norm(await pool.query(sql, params));
  return norm(await lite.query(sql, params));
}

export async function one(sql, params = []) { return (await query(sql, params)).rows[0] || null; }
export async function many(sql, params = []) { return (await query(sql, params)).rows; }

/** Multi-statement script without params (DDL files). */
export async function exec(sqlText) {
  if (pool) return pool.query(sqlText);
  return lite.exec(sqlText);
}

/**
 * Run fn inside a single ACID transaction. The acting user is published to
 * triggers through set_config('app.user_id') so audit rows know who did it.
 * Any thrown error → ROLLBACK.
 */
export async function tx(fn, userId = null, opts = {}) {
  const setup = async (q) => {
    await q("select set_config('app.user_id', $1, true)", [userId ? String(userId) : '']);
    if (opts.seeding) await q("select set_config('app.seeding', 'on', true)");
    if (opts.isolation) await q(`SET TRANSACTION ISOLATION LEVEL ${opts.isolation}`);
  };
  if (pool) {
    const client = await pool.connect();
    const q = async (sql, params = []) => norm(await client.query(sql, params));
    try {
      await client.query('BEGIN');
      await setup(q);
      const res = await fn(wrap(q));
      await client.query('COMMIT');
      return res;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  return lite.transaction(async (t) => {
    const q = async (sql, params = []) => norm(await t.query(sql, params));
    await setup(q);
    return fn(wrap(q));
  });
}

function wrap(q) {
  q.one = async (sql, params) => (await q(sql, params)).rows[0] || null;
  q.many = async (sql, params) => (await q(sql, params)).rows;
  return q;
}

export async function schemaExists() {
  const r = await one("select to_regclass('public.branches') is not null as ok");
  return r?.ok;
}

const sqlFiles = () => fs.readdirSync(SQL_DIR).filter((f) => f.endsWith('.sql')).sort();

/** Fresh build: run every SQL file and record it as applied. */
export async function applySchema() {
  await exec('CREATE TABLE IF NOT EXISTS schema_migrations (file TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const files = sqlFiles();
  for (const f of files) {
    await exec(fs.readFileSync(path.join(SQL_DIR, f), 'utf8'));
    await query('INSERT INTO schema_migrations(file) VALUES ($1) ON CONFLICT DO NOTHING', [f]);
  }
  return files;
}

/** Existing database: apply only SQL files that have not been applied yet. */
export async function migrate() {
  await exec('CREATE TABLE IF NOT EXISTS schema_migrations (file TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await many('SELECT file FROM schema_migrations')).map((r) => r.file));
  if (!done.size) for (const f of ['01_schema.sql', '02_functions_triggers.sql', '03_views.sql', '04_indexes.sql', '05_db_roles.sql']) {
    await query('INSERT INTO schema_migrations(file) VALUES ($1) ON CONFLICT DO NOTHING', [f]); done.add(f);
  }
  const applied = [];
  for (const f of sqlFiles()) {
    if (done.has(f)) continue;
    await exec(fs.readFileSync(path.join(SQL_DIR, f), 'utf8'));
    await query('INSERT INTO schema_migrations(file) VALUES ($1)', [f]);
    applied.push(f);
  }
  return applied;
}

export async function dropAll() {
  await exec(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
}
