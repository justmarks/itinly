/**
 * Helpers for the `/oauth/consent` screen, where a user lets Claude read
 * their trips (see docs/claude-connector.md).
 */

const RETURN_KEY = "post-login-return";
const RETURN_TTL_MS = 10 * 60 * 1000;
const CONSENT_PREFIX = "/oauth/consent?";

/**
 * Only Claude may be approved. Supabase lets any app register itself
 * (Claude needs that), so without this list a look-alike app named
 * "Claude" could send a user here and get a token. Loopback covers
 * Claude Code on the user's own machine.
 */
export function isAllowedOAuthRedirect(redirectUri: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return false;
  }
  if (url.protocol === "http:") {
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  }
  return (
    url.protocol === "https:" &&
    (url.host === "claude.ai" || url.host === "claude.com") &&
    url.pathname === "/api/mcp/auth_callback"
  );
}

/** Remember the consent URL so the sign-in round-trip can come back to it. */
export function rememberConsentReturn(path: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // Storage disabled: the user re-starts the connect flow from Claude.
  }
}

/** Read and clear the saved consent URL. Ignores stale or foreign paths. */
export function consumeConsentReturn(): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RETURN_KEY);
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== "string" || typeof at !== "number") return null;
    if (!path.startsWith(CONSENT_PREFIX) || Date.now() - at > RETURN_TTL_MS) return null;
    return path;
  } catch {
    return null;
  }
}
