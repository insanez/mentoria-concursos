// Adaptador mínimo do D1 sobre o SQLite embutido do Node, só para testes.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Db, DbStatement } from '../db';

class Statement implements DbStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly values: unknown[] = [],
  ) {}

  bind(...values: unknown[]): DbStatement {
    return new Statement(this.db, this.sql, values);
  }

  private params() {
    return this.values.map((v) => (v === undefined ? null : v)) as never[];
  }

  async all<T>(): Promise<{ results: T[] }> {
    const rows = this.db.prepare(this.sql).all(...this.params());
    return { results: rows.map((r) => ({ ...r })) as T[] };
  }

  async first<T>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params());
    return row ? ({ ...row } as T) : null;
  }

  async run(): Promise<unknown> {
    return this.db.prepare(this.sql).run(...this.params());
  }

  runSync() {
    return this.db.prepare(this.sql).run(...this.params());
  }
}

export function createTestDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  const dir = new URL('../../migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    raw.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  return {
    raw,
    prepare: (sql: string) => new Statement(raw, sql),
    async batch(statements: DbStatement[]) {
      raw.exec('BEGIN');
      try {
        const out = statements.map((s) => (s as Statement).runSync());
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
