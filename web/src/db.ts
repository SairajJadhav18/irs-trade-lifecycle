import { PGlite } from '@electric-sql/pglite';
import schemaSql from '../../db/schema.sql?raw';
import seedSql from '../../db/seed.sql?raw';

// Bump when schema or seed change so returning visitors get fresh data.
const DATA_VERSION = '2026-12-16.1';
const STORE = 'idb://irs-trade-lifecycle';
const VERSION_KEY = 'irs-demo-data-version';

const parsers = {
  1082: (v: string) => v, // date
  1114: (v: string) => v, // timestamp
  1184: (v: string) => v, // timestamptz
};

export let db: PGlite;

async function loadData(onStatus: (s: string) => void) {
  onStatus('Creating schema, functions and triggers…');
  await db.exec(schemaSql);
  onStatus('Loading reference data and simulating 2021–2026 trade history…');
  await db.exec(seedSql);
  await db.exec('SET search_path TO irs, public');
  localStorage.setItem(VERSION_KEY, DATA_VERSION);
}

export async function initDb(onStatus: (s: string) => void): Promise<void> {
  onStatus('Starting PostgreSQL (WebAssembly)…');
  try {
    db = new PGlite(STORE, { parsers });
    await db.waitReady;
  } catch {
    db = new PGlite({ parsers }); // private mode / no IndexedDB: in-memory only
    await db.waitReady;
  }
  await db.exec("SET TIME ZONE 'America/Toronto'");
  const has = await db.query<{ ok: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='irs' AND table_name='system_date') AS ok");
  if (!has.rows[0].ok || localStorage.getItem(VERSION_KEY) !== DATA_VERSION) {
    await loadData(onStatus);
  }
  await db.exec('SET search_path TO irs, public');
}

export async function resetDb(onStatus: (s: string) => void) {
  await loadData(onStatus);
}

export async function q<T = Record<string, any>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}
