import type { Request, Response, NextFunction } from "express";
import {
  looksLikeJwt,
  type SupabaseJwtValidator,
} from "../services/supabase-auth";
import { debugAuth } from "../utils/debug-log";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      userEmail?: string;
      /**
       * Dev / test-only Google access token. Production requests never
       * carry one: Supabase-authed users get provider tokens from the
       * `connections` table via `connectors/resolve.ts`. Memory-mode
       * tests set it directly to exercise the connector fallback path.
       */
      accessToken?: string;
      /** Dev / test-only Gmail access token; see `accessToken`. */
      gmailAccessToken?: string;
      /**
       * Authentication path that validated this request. Supabase Auth
       * is the only path since Phase 6 removed the legacy Google
       * access-token flow; the field stays so routes (and tests that
       * stub auth) can tell an authenticated request from a memory-mode
       * anonymous one.
       */
      authSource?: "supabase";
    }
  }
}

/**
 * Module-level Supabase validator, set by `configureAuth` at app boot
 * when SUPABASE_URL is configured.
 *
 * Module-level rather than per-middleware-factory because that's how
 * the existing code imports `requireAuth` directly. Tests that need
 * deterministic state can call `configureAuth({ ... })` themselves.
 */
let supabaseValidator: SupabaseJwtValidator | undefined;

export function configureAuth(opts: {
  supabaseValidator?: SupabaseJwtValidator;
}): void {
  supabaseValidator = opts.supabaseValidator;
}

/**
 * Test helper. Restore module state to "no Supabase validator" so
 * tests don't bleed into each other.
 */
export function _resetAuthForTests(): void {
  supabaseValidator = undefined;
}

/**
 * Middleware that authenticates a Bearer-token request against
 * Supabase Auth. On success sets `req.userId`, `req.userEmail` and
 * `req.authSource = "supabase"`.
 *
 *   1. No Authorization header → 401.
 *   2. No validator configured (SUPABASE_URL unset) → 401. There is no
 *      other sign-in path since Phase 6 removed the legacy Google
 *      access-token flow.
 *   3. Token isn't JWT-shaped, or fails validation → 401.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid Authorization header" });
    return;
  }

  const token = authHeader.slice(7);

  if (!supabaseValidator) {
    debugAuth("[auth] rejected request: Supabase Auth is not configured");
    res.status(401).json({ error: "Invalid or expired access token" });
    return;
  }

  if (!looksLikeJwt(token)) {
    // Most commonly a stale pre-Phase-6 Google access token still
    // sitting in an old client's localStorage. The client drops it
    // and sends the user to /login on 401.
    debugAuth("[auth] rejected non-JWT bearer token");
    res.status(401).json({ error: "Invalid or expired access token" });
    return;
  }

  try {
    const claims = await supabaseValidator(token);
    // Third-party OAuth tokens are read-only and limited to `/mcp`.
    // Without this check they'd have the user's full write access here.
    if (claims.clientId) {
      debugAuth("[auth] rejected OAuth app token on the REST API");
      res.status(403).json({ error: "Connected apps can't use this API" });
      return;
    }
    req.userId = claims.sub;
    req.userEmail = claims.email;
    req.authSource = "supabase";
    next();
  } catch (err) {
    // Expired JWTs waiting for the client SDK to refresh land here
    // routinely, so keep the log behind `DEBUG_AUTH=1`.
    debugAuth(
      "[auth] supabase token rejected:",
      err instanceof Error ? err.message : err,
    );
    res.status(401).json({ error: "Invalid or expired access token" });
  }
}
