/* eslint-env jest, node */
/**
 * expo-sqlite is native: in Jest it runs on the SQLite built into Node (`node:sqlite`, Node 24 in
 * the CI), so the queries of the app run against a real engine. Only the async API that the app
 * uses is covered. Each `jest.resetModules()` starts with empty databases.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

const databases = new Map();

// expo-sqlite binds booleans as integers and accepts the parameters as an array, as several
// arguments or as an object with `$name` keys.
function bindParams(params) {
  const values =
    params.length === 1 && (Array.isArray(params[0]) || typeof params[0] === 'object')
      ? params[0]
      : params;
  const toSql = (value) => (typeof value === 'boolean' ? Number(value) : value);
  if (values === null) return [null];
  if (Array.isArray(values)) return values.map(toSql);
  return [Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toSql(value)]))];
}

const plain = (row) => (row ? { ...row } : row);

class FakeSQLiteDatabase {
  constructor(databaseName) {
    this.databaseName = databaseName;
    this.db = new DatabaseSync(':memory:');
  }

  async execAsync(source) {
    this.db.exec(source);
  }

  async runAsync(source, ...params) {
    const result = this.db.prepare(source).run(...bindParams(params));
    return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
  }

  async getFirstAsync(source, ...params) {
    return plain(this.db.prepare(source).get(...bindParams(params))) ?? null;
  }

  async getAllAsync(source, ...params) {
    return this.db
      .prepare(source)
      .all(...bindParams(params))
      .map(plain);
  }

  async withTransactionAsync(task) {
    this.db.exec('BEGIN');
    try {
      await task();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  async withExclusiveTransactionAsync(task) {
    return this.withTransactionAsync(() => task(this));
  }

  async closeAsync() {
    databases.delete(this.databaseName);
    this.db.close();
  }
}

const openDatabaseAsync = jest.fn(async (databaseName) => {
  if (!databases.has(databaseName))
    databases.set(databaseName, new FakeSQLiteDatabase(databaseName));
  return databases.get(databaseName);
});

module.exports = { openDatabaseAsync };
