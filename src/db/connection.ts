export type SQLValue = string | number | null;
export interface SQLRunResult { changes: number; lastInsertRowId: number }
export interface SQLConnection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: SQLValue[]): Promise<SQLRunResult>;
  getFirstAsync<T>(sql: string, ...params: SQLValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: SQLValue[]): Promise<T[]>;
}
export interface LedgerDatabase extends SQLConnection {
  transactionAsync(work: (tx: SQLConnection) => Promise<void>): Promise<void>;
}

export interface NativeConnection extends SQLConnection {
  withTransactionAsync(work: () => Promise<void>): Promise<void>;
}

/** Owns one connection. Queue every operation so no external read/write can
 * enter a transaction. Foreign-key PRAGMAs stay on this same connection. */
export class SerializedDatabase implements LedgerDatabase {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(private connection: NativeConnection) {}
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.pending.then(work);
    this.pending = next.catch(() => undefined);
    return next;
  }
  execAsync(sql: string) { return this.enqueue(() => this.connection.execAsync(sql)); }
  runAsync(sql: string, ...params: SQLValue[]) { return this.enqueue(() => this.connection.runAsync(sql, ...params)); }
  getFirstAsync<T>(sql: string, ...params: SQLValue[]) { return this.enqueue(() => this.connection.getFirstAsync<T>(sql, ...params)); }
  getAllAsync<T>(sql: string, ...params: SQLValue[]) { return this.enqueue(() => this.connection.getAllAsync<T>(sql, ...params)); }
  transactionAsync(work: (tx: SQLConnection) => Promise<void>) {
    return this.enqueue(() => this.connection.withTransactionAsync(() => work(this.connection)));
  }
}
