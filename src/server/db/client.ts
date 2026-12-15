import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool, type PoolClient } from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface QueryResult<T extends Record<string, unknown> = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface QueryExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

interface DbState {
  mode: "pg" | "pglite";
  pool?: Pool;
  pglite?: PGlite;
  initialized: boolean;
  initPromise?: Promise<void>;
}

const globalForDb = globalThis as unknown as { __cordialDb?: DbState };

function getDbState(): DbState {
  if (!globalForDb.__cordialDb) {
    const pgliteDir = process.env.PGLITE_DATA_DIR;
    const dbUrl = process.env.DATABASE_URL;
    const usePglite =
      Boolean(pgliteDir) ||
      (!dbUrl && process.env.NODE_ENV !== "production") ||
      (dbUrl?.startsWith("pglite://") ?? false);

    if (usePglite) {
      const resolvedDir = path.resolve(
        pgliteDir ||
          (dbUrl?.startsWith("pglite://") ? dbUrl.slice("pglite://".length) : ".pglite-data")
      );
      fs.mkdirSync(resolvedDir, { recursive: true });
      globalForDb.__cordialDb = {
        mode: "pglite",
        pglite: new PGlite(resolvedDir),
        initialized: false,
      };
    } else {
      if (!dbUrl) {
        throw new Error("DATABASE_URL must be configured in production");
      }
      globalForDb.__cordialDb = {
        mode: "pg",
        pool: new Pool({
          connectionString: dbUrl,
          max: 15,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
        }),
        initialized: true,
      };
    }
  }
  return globalForDb.__cordialDb;
}

async function ensurePgliteSchema(state: DbState): Promise<void> {
  if (state.initialized || !state.pglite) return;
  if (!state.initPromise) {
    state.initPromise = (async () => {
      const pglite = state.pglite!;
      await pglite.waitReady;
      const check = await pglite.query<{ exists: boolean }>(
        `SELECT EXISTS (
          SELECT FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'User'
        ) AS "exists"`
      );
      if (!check.rows[0]?.exists) {
        const migrationsDir = path.resolve(process.cwd(), "prisma/migrations");
        const migrationDirs = fs
          .readdirSync(migrationsDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const migrationDir of migrationDirs) {
          const migrationPath = path.join(migrationsDir, migrationDir.name, "migration.sql");
          await pglite.exec(fs.readFileSync(migrationPath, "utf8"));
        }
      } else {
        const columnCheck = await pglite.query<{ exists: boolean }>(
          `SELECT EXISTS (
            SELECT FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'Employee' AND column_name = 'employeeCode'
          ) AS "exists"`
        );
        if (!columnCheck.rows[0]?.exists) {
          const migrationPath = path.resolve(
            process.cwd(),
            "prisma/migrations/0002_employee_code/migration.sql"
          );
          await pglite.exec(fs.readFileSync(migrationPath, "utf8"));
        }
      }
      state.initialized = true;
    })();
  }
  await state.initPromise;
}

export async function getDb(): Promise<QueryExecutor> {
  const state = getDbState();
  if (state.mode === "pglite") {
    await ensurePgliteSchema(state);
    const pglite = state.pglite!;
    return {
      async query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await pglite.query<T>(sql, params);
        return {
          rows: res.rows,
          rowCount: res.affectedRows ?? res.rows.length,
        };
      },
    };
  }

  const pool = state.pool!;
  return {
    async query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await pool.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.rowCount ?? res.rows.length,
      };
    },
  };
}

export async function withTransaction<T>(
  fn: (tx: QueryExecutor) => Promise<T>
): Promise<T> {
  const state = getDbState();
  if (state.mode === "pglite") {
    await ensurePgliteSchema(state);
    const pglite = state.pglite!;
    return pglite.transaction(async (pgTx) => {
      const executor: QueryExecutor = {
        async query<R extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await pgTx.query<R>(sql, params);
          return {
            rows: res.rows,
            rowCount: res.affectedRows ?? res.rows.length,
          };
        },
      };
      return fn(executor);
    });
  }

  const pool = state.pool!;
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    const executor: QueryExecutor = {
      async query<R extends Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await client.query<R>(sql, params);
        return {
          rows: res.rows,
          rowCount: res.rowCount ?? res.rows.length,
        };
      },
    };
    const result = await fn(executor);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

export async function closeDb(): Promise<void> {
  const state = globalForDb.__cordialDb;
  if (!state) return;
  if (state.pool) {
    await state.pool.end();
  }
  if (state.pglite) {
    await state.pglite.close();
  }
  globalForDb.__cordialDb = undefined;
}
