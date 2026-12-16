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
 * In-memory only. This used to write through to an Upstash Redis hash,
 * but those credentials were removed in the Oct 2026 key rotation, so
 * production has been running it in memory since. It isn't worth a
 * Postgres table: the legacy Google sign-in flow it serves is being
 * deleted in phase 6 of `docs/backend-migration-plan.md`. A restart
 * simply means a legacy user signs in again.
 */

import { google } from "googleapis";
import { config } from "../config/env";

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

  /** Internal: write `entry` to the in-memory map. */
  private persist(entry: TokenEntry): void {
    this.tokens.set(entry.userId, entry);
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
  }

  /** Clear all tokens (for testing). */
  clear(): void {
    this.tokens.clear();
  }
}
