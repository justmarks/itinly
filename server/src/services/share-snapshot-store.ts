/**
 * Persists displayable share metadata so the public share page can render
 * a useful unfurl preview (Open Graph / Twitter card). The web app's
 * `generateMetadata` for `/shared/[token]` calls
 * `GET /api/v1/shared/:token/preview`, which reads from this store.
 *
 * Backed by the Postgres `share_snapshots` table (one row per share
 * token, primary-key reads only). Before this it lived in an Upstash
 * Redis hash that the web app read directly.
 *
 * Lifecycle (write-side):
 *   - share created → set(token, ownerUserId, snapshot)
 *   - share revoked → delete(token)
 *   - trip deleted  → deleteMany(tokens) for every token that lived on it
 *
 * No in-memory mirror: reads only happen when a crawler or a person
 * opens a share link, so a cache would mostly hold entries nobody asks
 * for. One primary-key lookup per unfurl is cheap.
 *
 * Without a database (dev / tests) the store keeps snapshots in a plain
 * Map so the preview endpoint still works locally.
 */

import { eq, inArray } from "drizzle-orm";
import type { Db, DbClient } from "../db/client";
import { shareSnapshots } from "../db/schema";

export interface ShareSnapshot {
  /** Trip title — used as the unfurl card title. */
  title: string;
  /** ISO YYYY-MM-DD; the unfurl description renders a date range from these. */
  startDate: string;
  endDate: string;
  /** Number of days in the trip — surfaced in the unfurl description. */
  dayCount: number;
}

function tokenLabel(token: string): string {
  return `${token.slice(0, 6)}…`;
}

export class ShareSnapshotStore {
  private db: Db | null;
  private memory: Map<string, ShareSnapshot> = new Map();

  constructor(dbClient: DbClient | null = null) {
    this.db = dbClient?.db ?? null;
  }

  /** True when snapshots live in Postgres rather than the dev-only Map. */
  get isPersistent(): boolean {
    return this.db !== null;
  }

  /** Write or overwrite the snapshot for a token. Fire-and-forget. */
  set(token: string, ownerUserId: string, snapshot: ShareSnapshot): void {
    if (!this.db) {
      this.memory.set(token, { ...snapshot });
      return;
    }
    const values = {
      title: snapshot.title,
      startDate: snapshot.startDate,
      endDate: snapshot.endDate,
      dayCount: snapshot.dayCount,
    };
    this.db
      .insert(shareSnapshots)
      .values({ shareToken: token, ownerUserId, ...values })
      .onConflictDoUpdate({ target: shareSnapshots.shareToken, set: values })
      .catch((err) => {
        console.warn(
          `[share-snapshot-store] upsert failed for ${tokenLabel(token)}:`,
          err instanceof Error ? err.message : err,
        );
      });
  }

  /**
   * Read the snapshot for a token. Returns null when unknown. Throws on
   * database errors so the route can tell "missing" from "broken".
   */
  async get(token: string): Promise<ShareSnapshot | null> {
    if (!this.db) return this.memory.get(token) ?? null;
    const rows = await this.db
      .select({
        title: shareSnapshots.title,
        startDate: shareSnapshots.startDate,
        endDate: shareSnapshots.endDate,
        dayCount: shareSnapshots.dayCount,
      })
      .from(shareSnapshots)
      .where(eq(shareSnapshots.shareToken, token))
      .limit(1);
    return rows[0] ?? null;
  }

  /** Remove the snapshot for a token. Fire-and-forget. */
  delete(token: string): void {
    this.deleteMany([token]);
  }

  /**
   * Cascade-delete used when a trip is removed. One statement for the
   * whole batch rather than one round-trip per token.
   */
  deleteMany(tokens: string[]): void {
    if (tokens.length === 0) return;
    if (!this.db) {
      for (const token of tokens) this.memory.delete(token);
      return;
    }
    this.db
      .delete(shareSnapshots)
      .where(inArray(shareSnapshots.shareToken, tokens))
      .catch((err) => {
        console.warn(
          `[share-snapshot-store] delete failed for ${tokens.length} token(s):`,
          err instanceof Error ? err.message : err,
        );
      });
  }

  /** Clear the in-memory fallback (for testing). Does NOT touch Postgres. */
  clear(): void {
    this.memory.clear();
  }
}
