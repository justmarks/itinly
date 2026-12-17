import { Router, type Request, type Response } from "express";
import { google } from "googleapis";
import { generateId as generateConnectionId } from "@itinly/shared";
import { config } from "../config/env";
import { requireAuth } from "../middleware/auth";
import { createAuthRateLimiter } from "../middleware/rate-limit";
import type { ConnectionsStore } from "../services/connections-store";

/**
 * Sanitise an upstream OAuth-provider error into a string that's safe
 * to return to the client. The raw `err.message` from googleapis often
 * contains provider URLs, request IDs, internal stack frames, or
 * verbose JSON dumps that we don't want surfacing in a 4xx body and
 * showing up in a browser console. Map a few known shapes to short,
 * actionable messages; fall back to a generic phrase for everything
 * else (the full error is already logged server-side at the call
 * site / in the global handler, so triage isn't blocked).
 */
function sanitiseProviderError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : "";
  // OAuth code-exchange + refresh failure modes we surface verbatim
  // (these are the ones the frontend branches on, e.g. to prompt for
  // re-consent). Match by token, not by substring of arbitrary text,
  // so a malicious provider response can't influence the dispatch.
  if (/invalid_grant\b/.test(raw)) {
    return "Sign-in could not be completed — the authorization is expired or has already been used.";
  }
  if (/invalid_client\b/.test(raw)) {
    return "Sign-in could not be completed — the server's OAuth client credentials are misconfigured.";
  }
  if (/invalid_scope\b/.test(raw)) {
    return "Sign-in could not be completed — the requested scopes were rejected.";
  }
  if (/redirect_uri_mismatch/.test(raw)) {
    return "Sign-in could not be completed — the redirect URI did not match the registered value.";
  }
  return fallback;
}

export interface AuthRoutesOptions {
  /**
   * Where the Gmail-link handler writes the resulting
   * `connections` row (provider=google, capability=email). Without
   * it (memory-mode dev / tests) the route returns 503.
   */
  connectionsStore?: ConnectionsStore;
}

/**
 * Returns the scopes a Google access token actually grants, using
 * Google's tokeninfo endpoint as the authoritative source. Falls back
 * to a caller-supplied `scopeFallback` (typically `tokens.scope` from
 * the code-exchange response) when introspection fails — better to
 * over-report than to leave the user without their scope list because
 * of a single failed sub-request.
 *
 * Returns the source so callers know whether to trust the result as
 * authoritative (`tokeninfo` — the cumulative set Google currently
 * recognises) or as a "may be incomplete" fallback (`fallback` — the
 * code-exchange response's `scope` field, which only includes scopes
 * granted in *this* authorization round, not earlier consents). The
 * distinction matters when reconciling against previously-stored
 * scopes: trust tokeninfo and overwrite, but union when we fell back.
 */
async function fetchTokenScopes(
  oauth2Client: InstanceType<typeof google.auth.OAuth2>,
  accessToken: string | null | undefined,
  scopeFallback: string | null | undefined,
): Promise<{ scopes: string[]; source: "tokeninfo" | "fallback" }> {
  if (!accessToken) {
    return {
      scopes:
        typeof scopeFallback === "string"
          ? scopeFallback.split(/\s+/).filter(Boolean)
          : [],
      source: "fallback",
    };
  }
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
    const info = await oauth2.tokeninfo({ access_token: accessToken });
    if (typeof info.data.scope === "string") {
      return {
        scopes: info.data.scope.split(/\s+/).filter(Boolean),
        source: "tokeninfo",
      };
    }
  } catch (err) {
    console.warn(
      "[auth] tokeninfo failed, falling back to code-exchange scope field:",
      err instanceof Error ? err.message : err,
    );
  }
  return {
    scopes:
      typeof scopeFallback === "string"
        ? scopeFallback.split(/\s+/).filter(Boolean)
        : [],
    source: "fallback",
  };
}

export function createAuthRoutes(options: AuthRoutesOptions = {}): Router {
  const { connectionsStore } = options;
  const router = Router();
  // Build the limiter once and apply per-route below; building it
  // in the route registration line would create a fresh in-memory
  // counter on every call.
  const authRateLimit = createAuthRateLimiter();

  /**
   * POST /auth/google/gmail
   * Exchange an authorization code from the *Gmail* OAuth client for a
   * refresh token, and store it as the caller's Google email
   * `connections` row.
   *
   * The Gmail OAuth client is a separate Google Cloud Console client
   * that holds the restricted `gmail.readonly` scope, kept off the
   * Supabase sign-in client so that one doesn't trigger CASA. Users who
   * opt into email scanning go through this second consent dance after
   * they've signed in.
   *
   * The Gmail account doesn't have to match the sign-in account: a
   * Microsoft-primary user can link a Gmail mailbox. The row records
   * the mailbox's own email, so the user can see (and disconnect) the
   * account they picked on the consent screen.
   */
  router.post(
    "/google/gmail",
    authRateLimit,
    requireAuth,
    async (req: Request, res: Response) => {
      if (!config.googleGmail.clientId || !config.googleGmail.clientSecret) {
        res.status(503).json({
          error: "Gmail integration is not configured on this server",
          code: "GMAIL_CLIENT_NOT_CONFIGURED",
        });
        return;
      }

      const { code, redirectUri, codeVerifier } = req.body as {
        code: unknown;
        redirectUri?: string;
        codeVerifier?: string;
      };
      if (!code) {
        res.status(400).json({ error: "Authorization code is required" });
        return;
      }
      if (!req.userId) {
        res.status(401).json({ error: "Primary auth is required" });
        return;
      }
      if (!connectionsStore) {
        res.status(503).json({
          error: "Token persistence is not configured on this server",
        });
        return;
      }

      const resolvedRedirectUri =
        typeof redirectUri === "string" && redirectUri
          ? redirectUri
          : "postmessage";

      try {
        const oauth2Client = new google.auth.OAuth2(
          config.googleGmail.clientId,
          config.googleGmail.clientSecret,
          resolvedRedirectUri,
        );

        const { tokens } = await oauth2Client.getToken({
          code: String(code),
          ...(codeVerifier ? { codeVerifier } : {}),
        });
        oauth2Client.setCredentials(tokens);

        const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
        const gmailUserInfo = await oauth2.userinfo.get();

        if (!tokens.refresh_token) {
          // Google omits a refresh token when the user has previously
          // granted these scopes and the request didn't force consent.
          // Frontend always sends `prompt=consent` for the Gmail flow,
          // but if the user revoked outside our app and re-granted
          // without consent prompt we'd land here. Surface a clear
          // error rather than silently storing a half-link.
          res.status(400).json({
            error:
              "Google did not return a refresh token. Try disconnecting in your Google Account and re-linking.",
            code: "GMAIL_REFRESH_TOKEN_MISSING",
          });
          return;
        }

        const gmailScopesResult = await fetchTokenScopes(
          oauth2Client,
          tokens.access_token,
          tokens.scope,
        );

        const accountEmail = gmailUserInfo.data.email ?? req.userEmail ?? "";
        const expiresAt = tokens.expiry_date
          ? new Date(tokens.expiry_date)
          : undefined;
        // Find an existing row to preserve its id across re-link.
        const existing = await connectionsStore.findByKey({
          userId: req.userId,
          provider: "google",
          capability: "email",
          accountEmail,
        });
        const upserted = await connectionsStore.upsert({
          id: existing?.id ?? generateConnectionId(),
          userId: req.userId,
          provider: "google",
          capability: "email",
          accountEmail,
          refreshToken: tokens.refresh_token,
          accessToken: tokens.access_token ?? undefined,
          expiresAt,
          scopes: gmailScopesResult.scopes,
        });

        res.json({
          scopes: gmailScopesResult.scopes,
          linkedAt: upserted.updatedAt.toISOString(),
        });
      } catch (err) {
        console.warn(
          "[auth] POST /google/gmail code-exchange failed:",
          err instanceof Error ? err.message : err,
        );
        const message = sanitiseProviderError(
          err,
          "Gmail authentication failed",
        );
        res.status(401).json({ error: message });
      }
    },
  );

  return router;
}
