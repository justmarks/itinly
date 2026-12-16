/**
 * TokenStore against real Postgres (`legacy_google_tokens`): write-
 * through, hydrate on restart, and refresh-token encryption at rest.
 * In-memory behaviour is covered by `__tests__/services/token-store.test.ts`.
 */
import path from "path";
import { randomBytes } from "crypto";
import { Client } from "pg";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDbClient, type DbClient } from "../../src/db/client";
import { TokenStore } from "../../src/services/token-store";
import { encryptToken, isEncrypted } from "../../src/services/token-crypto";

const DATABASE_URL = process.env.DATABASE_URL;
const MIGRATIONS_FOLDER = path.resolve(__dirname, "../../drizzle");

async function applyMigrations(): Promise<void> {
  const setup = new Client({ connectionString: DATABASE_URL });
  await setup.connect();
  try {
    await setup.query("DROP SCHEMA IF EXISTS public CASCADE");
    await setup.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await setup.query("CREATE SCHEMA public");
    await setup.query("GRANT ALL ON SCHEMA public TO public");
    await migrate(drizzle(setup), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await setup.end();
  }
}

async function settle(ms = 50): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

interface Row {
  user_id: string;
  email: string;
  refresh_token: string;
  scopes: string[];
  gmail_refresh_token: string | null;
  gmail_scopes: string[] | null;
}

describe("TokenStore (Postgres persistence)", () => {
  let dbClient: DbClient;

  async function rows(): Promise<Row[]> {
    const res = await dbClient.db.execute(sql`
      SELECT user_id, email, refresh_token, scopes, gmail_refresh_token, gmail_scopes
      FROM legacy_google_tokens ORDER BY user_id
    `);
    return res.rows as unknown as Row[];
  }

  async function seed(row: {
    userId: string;
    refreshToken: string;
    gmailRefreshToken?: string;
  }): Promise<void> {
    await dbClient.db.execute(sql`
      INSERT INTO legacy_google_tokens (user_id, email, refresh_token, scopes, gmail_refresh_token, gmail_scopes)
      VALUES (${row.userId}, ${`${row.userId}@example.com`}, ${row.refreshToken},
              ARRAY['openid']::text[], ${row.gmailRefreshToken ?? null},
              ${row.gmailRefreshToken ? sql`ARRAY['gmail.readonly']::text[]` : sql`NULL`})
    `);
  }

  beforeAll(async () => {
    if (!DATABASE_URL) {
      throw new Error("DATABASE_URL is required for integration tests.");
    }
    await applyMigrations();
    dbClient = createDbClient(DATABASE_URL);
  });

  afterAll(async () => {
    if (dbClient) await dbClient.close();
  });

  beforeEach(async () => {
    await dbClient.db.execute(sql`TRUNCATE TABLE legacy_google_tokens`);
  });

  it("encrypts the refresh token before writing, keeps plaintext in memory", async () => {
    const key = randomBytes(32);
    const store = new TokenStore(dbClient, key);
    store.set("user-1", "secret-refresh-token", "user@example.com", ["openid"]);
    await settle();

    const [row] = await rows();
    expect(row.user_id).toBe("user-1");
    expect(row.email).toBe("user@example.com");
    expect(row.scopes).toEqual(["openid"]);
    expect(row.refresh_token).not.toBe("secret-refresh-token");
    expect(isEncrypted(row.refresh_token)).toBe(true);
    expect(store.get("user-1")!.refreshToken).toBe("secret-refresh-token");
  });

  it("writes plaintext when no key is configured", async () => {
    const store = new TokenStore(dbClient, null);
    store.set("user-1", "plain-token", "user@example.com");
    await settle();

    const [row] = await rows();
    expect(row.refresh_token).toBe("plain-token");
    expect(row.scopes).toEqual([]);
  });

  it("encrypts the gmail refresh token and clearGmail removes it", async () => {
    const key = randomBytes(32);
    const store = new TokenStore(dbClient, key);
    store.set("user-1", "primary", "user@example.com");
    store.setGmail("user-1", "secret-gmail", ["gmail.readonly"]);
    await settle();

    let [row] = await rows();
    expect(row.gmail_refresh_token).not.toBeNull();
    expect(isEncrypted(row.gmail_refresh_token!)).toBe(true);
    expect(row.gmail_scopes).toEqual(["gmail.readonly"]);
    expect(store.get("user-1")!.gmailRefreshToken).toBe("secret-gmail");

    store.clearGmail("user-1");
    await settle();
    [row] = await rows();
    expect(row.gmail_refresh_token).toBeNull();
    expect(row.gmail_scopes).toBeNull();
  });

  it("hydrate: a fresh instance decrypts persisted entries", async () => {
    const key = randomBytes(32);
    const writer = new TokenStore(dbClient, key);
    writer.set("user-1", "primary-hidden", "u1@example.com", ["openid"]);
    writer.setGmail("user-1", "gmail-hidden", ["gmail.readonly"]);
    await settle();

    const reader = new TokenStore(dbClient, key);
    await reader.hydrate();
    const entry = reader.get("user-1")!;
    expect(entry.refreshToken).toBe("primary-hidden");
    expect(entry.email).toBe("u1@example.com");
    expect(entry.scopes).toEqual(["openid"]);
    expect(entry.gmailRefreshToken).toBe("gmail-hidden");
    expect(entry.gmailScopes).toEqual(["gmail.readonly"]);
    expect(entry.gmailUpdatedAt).toEqual(expect.any(String));
  });

  it("hydrate keeps legacy plaintext rows readable", async () => {
    await seed({ userId: "legacy", refreshToken: "plaintext-token" });
    const store = new TokenStore(dbClient, randomBytes(32));
    await store.hydrate();
    expect(store.get("legacy")!.refreshToken).toBe("plaintext-token");
    expect(store.get("legacy")!.gmailRefreshToken).toBeUndefined();
  });

  it("hydrate skips rows it can't decrypt and keeps the rest", async () => {
    const oldKey = randomBytes(32);
    const newKey = randomBytes(32);
    await seed({ userId: "old-key", refreshToken: encryptToken("t", oldKey) });
    await seed({ userId: "good", refreshToken: encryptToken("t-good", newKey) });

    const store = new TokenStore(dbClient, newKey);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await store.hydrate();
    warn.mockRestore();

    expect(store.get("old-key")).toBeUndefined();
    expect(store.get("good")!.refreshToken).toBe("t-good");
  });

  it("hydrate skips encrypted rows when no key is configured", async () => {
    await seed({ userId: "u", refreshToken: encryptToken("t", randomBytes(32)) });
    const store = new TokenStore(dbClient, null);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await store.hydrate();
    warn.mockRestore();
    expect(store.get("u")).toBeUndefined();
  });

  it("remove deletes the row", async () => {
    const store = new TokenStore(dbClient, null);
    store.set("user-1", "t", "user@example.com");
    await settle();
    store.remove("user-1");
    await settle();
    expect(await rows()).toEqual([]);
  });
});
