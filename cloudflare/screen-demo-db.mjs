// The browser demo uses the same statement and batch interface as the D1-bound CRM.
export function applyDemoMigrations(database, migrations) {
  database.run('PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS local_migrations (filename TEXT PRIMARY KEY)');
  const applied = new Set(database.exec('SELECT filename FROM local_migrations')[0]?.values.flat() ?? []);
  let changed = false;
  for (const { filename, sql } of migrations) {
    if (applied.has(filename)) continue;
    database.run('BEGIN');
    try {
      database.exec(sql);
      database.run('INSERT INTO local_migrations VALUES (?)', [filename]);
      database.run('COMMIT');
      changed = true;
    } catch (error) {
      database.run('ROLLBACK');
      throw error;
    }
  }
  return changed;
}

export function browserD1(database) {
  function prepare(sql, parameters = []) {
    function read(maximum) {
      const statement = database.prepare(sql);
      try {
        statement.bind(parameters);
        const results = [];
        while (results.length < maximum && statement.step()) results.push(statement.getAsObject());
        return { results, meta: { changes: database.getRowsModified() } };
      } finally {
        statement.free();
      }
    }
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => read(1).results[0] ?? null,
      run: async () => read(Infinity),
    };
  }

  return {
    prepare,
    async batch(statements) {
      database.run('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        database.run('COMMIT');
        return results;
      } catch (error) {
        database.run('ROLLBACK');
        throw error;
      }
    },
  };
}
