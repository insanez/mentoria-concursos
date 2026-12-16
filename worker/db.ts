// Subconjunto da API do D1 usado pelo Worker. Mantido mínimo para que os testes
// possam usar um adaptador sobre o SQLite do Node (test/d1-sqlite.ts).

export interface DbStatement {
  bind(...values: unknown[]): DbStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}

export interface Db {
  prepare(sql: string): DbStatement;
  /** Executa os comandos numa única transação (tudo ou nada). */
  batch(statements: DbStatement[]): Promise<unknown[]>;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}
