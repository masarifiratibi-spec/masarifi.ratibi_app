type NativeDatabase = {
  close(): void;
  exec(sql: string): void;
  prepare(sql: string): {
    all(...values: unknown[]): unknown[];
    get(...values: unknown[]): unknown;
    run(...values: unknown[]): { changes: number | bigint };
  };
};

const { DatabaseSync } = jest.requireActual('node:sqlite') as {
  DatabaseSync: new (filename: string) => NativeDatabase;
};

export class TestDatabase {
  readonly native: NativeDatabase;

  constructor(filename = ':memory:') {
    this.native = new DatabaseSync(filename);
  }

  async execAsync(sql: string) {
    this.native.exec(sql);
  }

  async runAsync(sql: string, ...values: unknown[]) {
    const result = this.native.prepare(sql).run(...values);
    return { changes: Number(result.changes) };
  }

  async getAllAsync<T>(sql: string, ...values: unknown[]): Promise<T[]> {
    return this.native.prepare(sql).all(...values) as T[];
  }

  async getFirstAsync<T>(sql: string, ...values: unknown[]): Promise<T | null> {
    return (this.native.prepare(sql).get(...values) as T | undefined) ?? null;
  }

  async withExclusiveTransactionAsync(
    operation: (database: TestDatabase) => Promise<void>
  ) {
    this.native.exec('BEGIN');
    try {
      await operation(this);
      this.native.exec('COMMIT');
    } catch (error) {
      this.native.exec('ROLLBACK');
      throw error;
    }
  }

  async closeAsync() {
    this.native.close();
  }
}

