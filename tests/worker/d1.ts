/**
 * Test stand-in for Cloudflare D1, on Node's built-in SQLite (node:sqlite). It mirrors the D1 behaviour
 * the Worker relies on: `?` binds, ArrayBuffer binds stored as BLOBs, BLOBs read back as arrays of
 * numbers (as D1 returns them), foreign keys enforced, and batch() as one all-or-nothing transaction.
 * It applies the real migration file, so the tests run against the real schema.
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { D1Database, D1PreparedStatement, D1Result } from '../../src/worker/types.ts';

function toSql(value: unknown): SQLInputValue {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array || value === null || typeof value === 'number' || typeof value === 'string') return value;
  throw new Error(`d1 stand-in: cannot bind ${typeof value}`);
}

function fromSql(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Uint8Array ? Array.from(v) : v;
  return out;
}

class Statement implements D1PreparedStatement {
  constructor(private db: DatabaseSync, private sql: string, private values: SQLInputValue[] = []) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new Statement(this.db, this.sql, values.map(toSql));
  }
  async first<T>(): Promise<T | null> {
    return this.firstSync<T>();
  }
  firstSync<T>(): T | null {
    const row = this.db.prepare(this.sql).get(...this.values) as Record<string, unknown> | undefined;
    return row ? (fromSql(row) as T) : null;
  }
  async run(): Promise<D1Result> {
    return this.runSync();
  }
  runSync(): D1Result {
    const r = this.db.prepare(this.sql).run(...this.values);
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
  async all<T>(): Promise<D1Result<T>> {
    const rows = this.db.prepare(this.sql).all(...this.values) as Record<string, unknown>[];
    return { results: rows.map(fromSql) as T[], success: true, meta: { changes: 0 } };
  }
}

export interface TestDb extends D1Database {
  /** Every row of every table, for checks on what the server stores. */
  dump(): Record<string, Record<string, unknown>[]>;
  count(table: string): number;
  raw: DatabaseSync;
}

export function testDb(): TestDb {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(readFileSync(new URL('../../migrations/0001_init.sql', import.meta.url), 'utf8'));
  return {
    raw: db,
    prepare: (sql) => new Statement(db, sql),
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((s) => (s as Statement).runSync());
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    dump() {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
      return Object.fromEntries(tables.map(({ name }) => [name, (db.prepare(`SELECT * FROM ${name}`).all() as Record<string, unknown>[]).map(fromSql)]));
    },
    count: (table) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n),
  };
}
