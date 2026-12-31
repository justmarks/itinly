/**
 * ShareSnapshotStore against real Postgres (`share_snapshots`). The
 * in-memory fallback is covered by the unit suite at
 * `__tests__/services/share-snapshot-store.test.ts`.
 */
import path from "path";
import { Client } from "pg";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDbClient, type DbClient } from "../../src/db/client";
import { ShareSnapshotStore } from "../../src/services/share-snapshot-store";
import { eventually } from "./eventually";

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

const sample = {
  title: "Iceland Ring Road",
  startDate: "2025-06-01",
  endDate: "2025-06-10",
  dayCount: 10,
};

describe("ShareSnapshotStore (Postgres persistence)", () => {
  let dbClient: DbClient;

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
    await dbClient.db.execute(sql`TRUNCATE TABLE share_snapshots`);
  });

  /** Wait until snapshots for these tokens have been written. */
  async function waitForRows(...tokens: string[]): Promise<void> {
    await eventually(async () => {
      const rows = await dbClient.db.execute<{ share_token: string }>(
        sql`SELECT share_token FROM share_snapshots`,
      );
      expect(rows.rows.map((r) => r.share_token)).toEqual(
        expect.arrayContaining(tokens),
      );
    });
  }

  it("reports that it is persistent", () => {
    expect(new ShareSnapshotStore(dbClient).isPersistent).toBe(true);
  });

  it("set lands in Postgres and get reads it back", async () => {
    const store = new ShareSnapshotStore(dbClient);
    store.set("tok-1", "owner-1", sample);
    await eventually(async () => {
      const rows = await dbClient.db.execute(sql`
        SELECT share_token, owner_user_id, title, start_date::text AS start_date,
               end_date::text AS end_date, day_count
        FROM share_snapshots
      `);
      expect(rows.rows).toEqual([
        {
          share_token: "tok-1",
          owner_user_id: "owner-1",
          title: "Iceland Ring Road",
          start_date: "2025-06-01",
          end_date: "2025-06-10",
          day_count: 10,
        },
      ]);
    });

    // A fresh instance (server restart) reads the same row.
    await expect(new ShareSnapshotStore(dbClient).get("tok-1")).resolves.toEqual(
      sample,
    );
  });

  it("set on an existing token updates it in place", async () => {
    const store = new ShareSnapshotStore(dbClient);
    store.set("tok-1", "owner-1", sample);
    await waitForRows("tok-1");
    store.set("tok-1", "owner-1", { ...sample, title: "Renamed", dayCount: 3 });
    await eventually(async () => {
      await expect(store.get("tok-1")).resolves.toMatchObject({
        title: "Renamed",
        dayCount: 3,
      });
    });
  });

  it("get returns null for an unknown token", async () => {
    await expect(new ShareSnapshotStore(dbClient).get("nope")).resolves.toBeNull();
  });

  it("delete and deleteMany remove rows", async () => {
    const store = new ShareSnapshotStore(dbClient);
    store.set("a", "owner-1", sample);
    store.set("b", "owner-1", sample);
    store.set("c", "owner-1", sample);
    await waitForRows("a", "b", "c");

    store.delete("a");
    store.deleteMany(["b"]);
    await eventually(async () => {
      await expect(store.get("a")).resolves.toBeNull();
      await expect(store.get("b")).resolves.toBeNull();
    });
    await expect(store.get("c")).resolves.toEqual(sample);
  });
});
