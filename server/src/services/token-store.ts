/**
 * Stores user refresh tokens server-side.
 *
 * Populated when users authenticate via POST /auth/google. Used by the
 * shared route to mint access tokens for trip owners on behalf of
 * recipients.
 *
 * Only legacy (pre-Supabase) Google sessions use this store; users who
 * sign in through Supabase Auth keep their tokens in `connections`.
 *
 * Two-layer design:
 *   1. In-memory `Map<userId, TokenEntry>` — primary read path; sync.
 *      Holds plaintext refresh tokens.
 *   2. Optional Postgres `legacy_google_tokens` table — write-through
 *      persistence. When present, `hydrate()` rebuilds the in-memory
 *      cache with one full-table read on startup; after that, the only
 *      database traffic is an upsert on a legacy sign-in. When absent,
 *      the store behaves as pure in-memory (dev / test behaviour).
 *      (This was an Upstash Redis hash until Dec 2026.)
 *
 * Writes to Postgres are best-effort (logged on failure). The in-memory
 * map is the authoritative source for the running process; Postgres is
 * the durable shadow that lets a fresh process bootstrap.
 *
 * Encryption at rest: when an encryption key is supplied, the
 * `refreshToken` field of each entry is AES-256-GCM-encrypted before
 * being written to Postgres. Other fields (userId, email, updatedAt) stay
 * plaintext for debuggability. On hydrate, the reader detects the
 * `v1:` prefix and decrypts; entries that pre-date encryption (no
 * prefix) are loaded as-is and re-encrypted on the user's next login.
 * If decryption fails for an entry (key mismatch / corruption), the
 * entry is logged and skipped — a single bad row doesn't block boot.
 */

import { google } from "googleapis";
import { config } from "../config/env";
import { eq } from "drizzle-orm";
import type { Db, DbClient } from "../db/client";
import { legacyGoogleTokens } from "../db/schema";
import { decryptToken, encryptToken, isEncrypted } from "./token-crypto";

export interface TokenEntry {
  userId: string;
  refreshToken: string;
  email: string;
  updatedAt: string;
  /**
   * OAuth scopes Google reported as granted at the most recent login.
   * Empty array on legacy entries written before scope tracking landed
   * — those users will repopulate their scope list on next sign-in.
   */
  scopes: string[];
  /**
   * Refresh token issued by the *Gmail* OAuth client (separate from the
   * primary client whose token lives in `refreshToken`). Present iff
   * the user has linked Gmail via POST /auth/google/gmail. Encrypted at
   * rest with the same key as `refreshToken` when an encryption key is
   * configured. Absent for users who haven't opted into email scanning
   * — the vast majority — and for legacy entries that pre-date the
   * split.
   */
  gmailRefreshToken?: string;
  /**
   * Scopes granted on the Gmail OAuth client. Typically `[gmail.readonly,
   * openid, email, profile]` for users who've linked. Empty / absent for
   * users without a Gmail link.
   */
  gmailScopes?: string[];
  /** ISO timestamp of the most recent Gmail-client login. */
  gmailUpdatedAt?: string;
}

export class TokenStore {
  private tokens: Map<string, TokenEntry> = new Map();
  private db: Db | null;
  private encryptionKey: Buffer | null;

  constructor(dbClient: DbClient | null = null, encryptionKey: Buffer | null = null) {
    this.db = dbClient?.db ?? null;
    this.encryptionKey = encryptionKey;
  }

  /**
   * Build the at-rest representation of an entry: same shape as the
   * in-memory entry, but with refresh tokens encrypted when a key is
   * configured. Returned object is safe to persist.
   */
  private toStoredEntry(entry: TokenEntry): TokenEntry {
    if (!this.encryptionKey) return entry;
    return {
      ...entry,
      refreshToken: encryptToken(entry.refreshToken, this.encryptionKey),
      ...(entry.gmailRefreshToken
        ? {
            gmailRefreshToken: encryptToken(
              entry.gmailRefreshToken,
              this.encryptionKey,
            ),
          }
        : {}),
    };
  }

  /**
   * Pull every persisted entry into the in-memory cache. No-op when
   * Postgres isn't configured. Call once at server startup.
   */
  async hydrate(): Promise<void> {
    if (!this.db) return;
    try {
      const rows = await this.db.select().from(legacyGoogleTokens);
      let skipped = 0;
      for (const row of rows) {
        const stored: TokenEntry = {
          userId: row.userId,
          refreshToken: row.refreshToken,
          email: row.email,
          updatedAt: row.updatedAt.toISOString(),
          scopes: row.scopes ?? [],
          ...(row.gmailRefreshToken
            ? {
                gmailRefreshToken: row.gmailRefreshToken,
                gmailScopes: row.gmailScopes ?? [],
                gmailUpdatedAt: row.gmailUpdatedAt?.toISOString(),
              }
            : {}),
        };
        const decrypted = this.decryptEntry(stored);
        if (!decrypted) {
          skipped += 1;
          continue;
        }
        this.tokens.set(decrypted.userId, decrypted);
      }
      console.log(
        `[token-store] hydrated ${this.tokens.size} entr${this.tokens.size === 1 ? "y" : "ies"} from Postgres${skipped ? ` (skipped ${skipped} undecryptable)` : ""}`,
      );
    } catch (err) {
      console.warn(
        "[token-store] hydrate failed, continuing without persisted tokens:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  /**
   * Convert a stored (possibly encrypted) entry into the in-memory form. Returns null
   * when the refresh token is encrypted but no key is configured, or
   * when decryption fails (wrong key, corrupted ciphertext, rotated
   * key). Callers should treat null as "skip this entry"; the user will
   * have to sign in again, and the new entry will overwrite the bad
   * one on their next login.
   */
  private decryptEntry(entry: TokenEntry): TokenEntry | null {
    const primaryEncrypted = isEncrypted(entry.refreshToken);
    const gmailEncrypted =
      entry.gmailRefreshToken !== undefined &&
      isEncrypted(entry.gmailRefreshToken);

    if (!primaryEncrypted && !gmailEncrypted) {
      // Pre-encryption legacy entry. Keep as-is — it'll get rewritten
      // as encrypted on this user's next login.
      return entry;
    }
    if (!this.encryptionKey) {
      console.warn(
        `[token-store] encrypted entry for ${entry.userId} but no TOKEN_ENCRYPTION_KEY configured — skipping`,
      );
      return null;
    }
    try {
      const decrypted: TokenEntry = {
        ...entry,
        refreshToken: primaryEncrypted
          ? decryptToken(entry.refreshToken, this.encryptionKey)
          : entry.refreshToken,
      };
      if (gmailEncrypted && entry.gmailRefreshToken) {
        decrypted.gmailRefreshToken = decryptToken(
          entry.gmailRefreshToken,
          this.encryptionKey,
        );
      }
      return decrypted;
    } catch (err) {
      console.warn(
        `[token-store] failed to decrypt entry for ${entry.userId} — skipping:`,
        err instanceof Error ? err.message : err,
      );
      return null;
    }
  }

  /**
   * Store a user's primary-client refresh token after login. Preserves
   * any previously stored Gmail-client fields — the primary login flow
   * never touches the Gmail link, and vice versa, so the two halves of
   * the entry can be updated independently.
   */
  set(
    userId: string,
    refreshToken: string,
    email: string,
    scopes: string[] = [],
  ): void {
    const existing = this.tokens.get(userId);
    const entry: TokenEntry = {
      userId,
      refreshToken,
      email,
      updatedAt: new Date().toISOString(),
      scopes,
      // Carry forward Gmail link if the user already had one.
      ...(existing?.gmailRefreshToken
        ? {
            gmailRefreshToken: existing.gmailRefreshToken,
            gmailScopes: existing.gmailScopes,
            gmailUpdatedAt: existing.gmailUpdatedAt,
          }
        : {}),
    };
    this.persist(entry);
  }

  /**
   * Store a user's Gmail-client refresh token after they opt into email
   * scanning. The primary entry MUST already exist — this is purely an
   * additive update. Returns false if there's no primary entry yet (the
   * caller should treat this as "user must sign in first").
   */
  setGmail(
    userId: string,
    gmailRefreshToken: string,
    gmailScopes: string[] = [],
  ): boolean {
    const existing = this.tokens.get(userId);
    if (!existing) return false;
    const entry: TokenEntry = {
      ...existing,
      gmailRefreshToken,
      gmailScopes,
      gmailUpdatedAt: new Date().toISOString(),
    };
    this.persist(entry);
    return true;
  }

  /** Drop just the Gmail half of an entry. Leaves the primary half intact. */
  clearGmail(userId: string): void {
    const existing = this.tokens.get(userId);
    if (!existing || !existing.gmailRefreshToken) return;
    const entry: TokenEntry = {
      userId: existing.userId,
      refreshToken: existing.refreshToken,
      email: existing.email,
      updatedAt: existing.updatedAt,
      scopes: existing.scopes,
    };
    this.persist(entry);
  }

  /**
   * Internal: write `entry` to the in-memory map and fire-and-forget
   * upsert to Postgres. Centralised here so `set` / `setGmail` /
   * `clearGmail` stay short and consistent. We log but don't block the
   * caller on database latency — the in-memory map is the authoritative
   * copy for the running process. The stored copy holds the encrypted
   * form when a key is configured; in-memory stays plaintext.
   */
  private persist(entry: TokenEntry): void {
    this.tokens.set(entry.userId, entry);
    if (!this.db) return;
    const stored = this.toStoredEntry(entry);
    const values = {
      email: stored.email,
      refreshToken: stored.refreshToken,
      scopes: stored.scopes,
      gmailRefreshToken: stored.gmailRefreshToken ?? null,
      gmailScopes: stored.gmailRefreshToken ? (stored.gmailScopes ?? []) : null,
      gmailUpdatedAt:
        stored.gmailRefreshToken && stored.gmailUpdatedAt
          ? new Date(stored.gmailUpdatedAt)
          : null,
      updatedAt: new Date(stored.updatedAt),
    };
    this.db
      .insert(legacyGoogleTokens)
      .values({ userId: stored.userId, ...values })
      .onConflictDoUpdate({ target: legacyGoogleTokens.userId, set: values })
      .catch((err) =>
        console.warn(
          `[token-store] db upsert failed for ${entry.userId}:`,
          err instanceof Error ? err.message : err,
        ),
      );
  }

  /** Get a stored refresh token by user ID. */
  get(userId: string): TokenEntry | undefined {
    return this.tokens.get(userId);
  }

  /** List every userId we currently have a refresh token for. */
  listUserIds(): string[] {
    return Array.from(this.tokens.keys());
  }

  /**
   * Get a fresh access token for a user from the *primary* OAuth client
   * (Drive + Calendar + identity). Returns null when the user has no
   * primary entry, or when the refresh fails (revoked / network error).
   */
  async getAccessToken(userId: string): Promise<string | null> {
    const entry = this.get(userId);
    if (!entry) return null;

    try {
      const oauth2Client = new google.auth.OAuth2(
        config.google.clientId,
        config.google.clientSecret,
      );
      oauth2Client.setCredentials({ refresh_token: entry.refreshToken });

      const { credentials } = await oauth2Client.refreshAccessToken();
      return credentials.access_token ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Get a fresh access token for a user from the *Gmail* OAuth client
   * (gmail.readonly + identity). Returns null when:
   *   - the Gmail OAuth client isn't configured (returns "not-configured"
   *     to distinguish from "user hasn't linked"),
   *   - the user has no Gmail link,
   *   - or refresh fails (revoked / network).
   *
   * The middleware translates these states into HTTP responses
   * (`GMAIL_CLIENT_NOT_CONFIGURED` = 503, `GMAIL_SCOPE_REQUIRED` = 403).
   */
  async getGmailAccessToken(
    userId: string,
  ): Promise<
    | { accessToken: string }
    | { error: "not-configured" | "not-linked" | "refresh-failed" }
  > {
    if (!config.googleGmail.clientId || !config.googleGmail.clientSecret) {
      return { error: "not-configured" };
    }
    const entry = this.get(userId);
    if (!entry || !entry.gmailRefreshToken) {
      return { error: "not-linked" };
    }
    try {
      const oauth2Client = new google.auth.OAuth2(
        config.googleGmail.clientId,
        config.googleGmail.clientSecret,
      );
      oauth2Client.setCredentials({
        refresh_token: entry.gmailRefreshToken,
      });
      const { credentials } = await oauth2Client.refreshAccessToken();
      if (!credentials.access_token) {
        return { error: "refresh-failed" };
      }
      return { accessToken: credentials.access_token };
    } catch {
      return { error: "refresh-failed" };
    }
  }

  /** Remove a user's token. */
  remove(userId: string): void {
    this.tokens.delete(userId);
    if (!this.db) return;
    this.db
      .delete(legacyGoogleTokens)
      .where(eq(legacyGoogleTokens.userId, userId))
      .catch((err) =>
        console.warn(
          `[token-store] db delete failed for ${userId}:`,
          err instanceof Error ? err.message : err,
        ),
      );
  }

  /** Clear all tokens (for testing). Does NOT touch Postgres. */
  clear(): void {
    this.tokens.clear();
  }
}
