// A D1-shaped database for tests: bun:sqlite in memory, with the given
// migration files run, answering prepare().bind().all()/first()/run().
// Like D1, it refuses a statement with more than 100 bound values.
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";

const MAX_BOUND_VALUES = 100;

const testD1 = (...migrationPaths) => {
  const sqlite = new Database(":memory:");
  for (const path of migrationPaths) {
    sqlite.exec(readFileSync(new URL(path, import.meta.url), "utf8"));
  }
  const statement = (sql, values = []) => ({
    bind: (...bound) => {
      if (bound.length > MAX_BOUND_VALUES) {
        throw new Error(`D1_ERROR: too many SQL variables (${bound.length})`);
      }
      return statement(sql, bound);
    },
    all: async () => ({ results: sqlite.query(sql).all(...values) }),
    first: async () => sqlite.query(sql).get(...values) ?? null,
    run: async () => sqlite.query(sql).run(...values),
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      const results = [];
      for (const stmt of statements) {
        results.push({ results: await stmt.run() });
      }
      return results;
    },
    sqlite,
  };
};

export { testD1 };
