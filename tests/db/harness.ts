import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const ROOT = join(__dirname, "..", "..");
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");

export type Tx = Transaction;

export interface TestDb {
  db: PGlite;
  /** Insert a row into auth.users (fires the new-user trigger). Returns the id. */
  createUser(email?: string): Promise<string>;
  /** Run queries as a signed-in user, with RLS applied, inside a transaction. */
  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Run queries as a signed-out visitor. */
  asAnon<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Run queries as the service role (bypasses RLS), like scheduled jobs. */
  asService<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

let emailCounter = 0;

/** Supabase's permissive defaults; some projects are created without them. */
const DEFAULT_GRANTS = `
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

/**
 * A fresh database with every migration applied. `defaultGrants: false`
 * imitates a Supabase project whose new tables aren't exposed to the API
 * roles automatically, so only our explicit GRANTs apply. Run the whole
 * suite that way with DB_DEFAULT_GRANTS=0 (CI does both).
 */
export async function createTestDb({
  defaultGrants = process.env.DB_DEFAULT_GRANTS !== "0",
}: { defaultGrants?: boolean } = {}): Promise<TestDb> {
  const db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  if (defaultGrants) await db.exec(DEFAULT_GRANTS);

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }

  async function asRole<T>(role: string, claims: Record<string, unknown> | null, fn: (tx: Tx) => Promise<T>) {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        claims ? JSON.stringify(claims) : "",
      ]);
      await tx.exec(`set local role ${role}`);
      return fn(tx);
    });
  }

  return {
    db,
    async createUser(email) {
      const address = email ?? `user${++emailCounter}@example.test`;
      const result = await db.query<{ id: string }>(
        `insert into auth.users (email) values ($1) returning id`,
        [address],
      );
      return result.rows[0].id;
    },
    asUser: (userId, fn) => asRole("authenticated", { sub: userId, role: "authenticated" }, fn),
    asAnon: (fn) => asRole("anon", { role: "anon" }, fn),
    asService: (fn) => asRole("service_role", { role: "service_role" }, fn),
    close: () => db.close(),
  };
}

/** Assert that a promise rejects (e.g. a permission or RLS error). */
export async function expectDbError(promise: Promise<unknown>, match?: RegExp): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const message = (error as Error).message;
    if (match && !match.test(message)) {
      throw new Error(`Expected error matching ${match}, got: ${message}`);
    }
    return message;
  }
  throw new Error("Expected the database to reject this query, but it succeeded");
}
