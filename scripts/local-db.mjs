import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const directory = new URL('../drizzle/', import.meta.url);

export function openLocalSqlite(path = ':memory:') {
  const database = new DatabaseSync(path);
  database.exec('PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS local_migrations (filename TEXT PRIMARY KEY)');
  const applied = database.prepare('SELECT 1 FROM local_migrations WHERE filename = ?');
  const mark = database.prepare('INSERT INTO local_migrations VALUES (?)');

  for (const filename of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    if (applied.get(filename)) continue;
    database.exec('BEGIN');
    try {
      database.exec(readFileSync(new URL(filename, directory), 'utf8'));
      mark.run(filename);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
  return database;
}

export function localDatabase(path = ':memory:') {
  const database = openLocalSqlite(path);

  function prepare(sql, parameters = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => database.prepare(sql).get(...parameters) ?? null,
      run: async () => {
        const query = database.prepare(sql);
        if (query.columns().length) return { results: query.all(...parameters) };
        return { meta: query.run(...parameters) };
      },
    };
  }

  let queue = Promise.resolve();
  return {
    prepare,
    close: () => database.close(),
    batch(statements) {
      const pending = queue.then(async () => {
        database.exec('BEGIN');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          database.exec('COMMIT');
          return results;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      });
      queue = pending.catch(() => {});
      return pending;
    },
  };
}
