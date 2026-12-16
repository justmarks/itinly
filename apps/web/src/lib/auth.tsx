"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";
import { CACHE_STORAGE_KEY } from "./query-client";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

interface AuthState {
  user: AuthUser | null;
  /** Supabase access token (JWT), sent as `Authorization: Bearer …`. */
  accessToken: string | null;
}

interface AuthContextValue extends AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  /**
   * Exchange an authorization code from the *Gmail* OAuth client for a
   * server-side Gmail `connections` row. The Gmail client is separate
   * from Supabase sign-in so the sign-in client stays off Google's
   * CASA-restricted path (see `lib/oauth.ts`). The user must already be
   * signed in.
   */
  linkGmail: (googleAuthCode: string, redirectUri?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STORAGE_KEY = "itinly-auth";
/** Predecessor key from before the `@travel-app/*` → `@itinly/*` rename.
 *  Only ever held legacy Google-flow sessions; `loadAuth` deletes it. */
const LEGACY_STORAGE_KEY = "travel-app-auth";

const EMPTY_AUTH: AuthState = {
  user: null,
  accessToken: null,
};

/**
 * Supabase access tokens are JWTs (three base64url segments). The
 * legacy custom Google flow removed in Phase 6 stored an opaque Google
 * access token (`ya29.…`) plus a `refreshToken` under the same key —
 * the API now rejects those, so treat such an entry as signed out
 * rather than rendering a "signed in" UI where every request 401s.
 */
function isSupabaseAccessToken(token: unknown): token is string {
  if (typeof token !== "string") return false;
  const parts = token.split(".");
  return (
    parts.length === 3 &&
    parts.every((p) => p.length > 0 && /^[A-Za-z0-9_-]+$/.test(p))
  );
}

function loadAuth(): AuthState {
  if (typeof window === "undefined") return EMPTY_AUTH;
  try {
    // Pre-rename key from the legacy Google flow era — never holds a
    // usable Supabase session, so just drop it.
    localStorage.removeItem(LEGACY_STORAGE_KEY);

    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_AUTH;
    const parsed = JSON.parse(raw) as Partial<AuthState> & {
      refreshToken?: unknown;
    };
    if (
      !parsed.user ||
      !isSupabaseAccessToken(parsed.accessToken) ||
      parsed.refreshToken
    ) {
      localStorage.removeItem(STORAGE_KEY);
      return EMPTY_AUTH;
    }
    return { user: parsed.user, accessToken: parsed.accessToken };
  } catch {
    return EMPTY_AUTH;
  }
}

function saveAuth(state: AuthState) {
  if (typeof window === "undefined") return;
  if (state.user) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

/**
 * Build an AuthState from a Supabase session. Which mailboxes and
 * calendars the user has linked lives server-side in `connections`
 * (read via `useConnections`), not here.
 *
 * Microsoft accounts: Supabase's OIDC userinfo for Azure AD doesn't
 * include `avatar_url` (Microsoft doesn't surface the profile photo
 * via standard OIDC claims). We patch the photo in asynchronously via
 * `fetchMicrosoftAvatar` below, reading from
 * `https://graph.microsoft.com/v1.0/me/photo/$value` with the
 * provider_token and caching the resulting data URL to localStorage
 * so subsequent loads render the photo instantly without another
 * Graph round-trip.
 */
const MS_AVATAR_CACHE_PREFIX = "ms-avatar:";

function getCachedMicrosoftAvatar(userId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(`${MS_AVATAR_CACHE_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

function setCachedMicrosoftAvatar(userId: string, dataUrl: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${MS_AVATAR_CACHE_PREFIX}${userId}`, dataUrl);
  } catch {
    // localStorage full / disabled — non-fatal, we'll just re-fetch next
    // session.
  }
}

/**
 * Fetches the signed-in Microsoft user's profile photo via Microsoft
 * Graph and returns it as a data URL. Uses the provider_token surfaced
 * by Supabase on the OAuth callback (`session.provider_token`), which
 * is the underlying Microsoft access token with `User.Read` delegated
 * permission — automatically granted by the `openid profile` scopes the
 * login page requests.
 *
 * Returns null when:
 * - The user has no photo set (`/me/photo/$value` returns 404)
 * - The provider_token expired (1h lifetime; after the first Supabase
 *   session refresh it's no longer exposed)
 * - The Graph request fails for any other reason (network, CORS, etc.)
 *
 * All failure modes are non-fatal — the auth state just keeps its
 * undefined `picture` and the user-menu's fallback icon renders.
 */
async function fetchMicrosoftAvatar(providerToken: string): Promise<string | null> {
  try {
    const res = await fetch(
      "https://graph.microsoft.com/v1.0/me/photo/$value",
      { headers: { Authorization: `Bearer ${providerToken}` } },
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function authStateFromSupabaseSession(session: Session): AuthState {
  const user = session.user;
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    typeof metadata.full_name === "string"
      ? metadata.full_name
      : typeof metadata.name === "string"
        ? metadata.name
        : (user.email ?? "");
  // Prefer whatever Supabase surfaced from the provider (Google: yes;
  // Microsoft: no). If neither is present and we have a cached Graph
  // photo for this user, use that. Asynchronous Graph fetches that
  // come after sign-in patch this in via setState — the cache is what
  // makes a returning user's photo show up before the Graph round-trip
  // completes (or at all, when the provider_token has already
  // expired).
  const providerPicture =
    typeof metadata.avatar_url === "string"
      ? metadata.avatar_url
      : typeof metadata.picture === "string"
        ? metadata.picture
        : undefined;
  const picture = providerPicture ?? getCachedMicrosoftAvatar(user.id) ?? undefined;
  return {
    user: {
      id: user.id,
      email: user.email ?? "",
      name,
      picture,
    },
    // The API client sends this as `Authorization: Bearer ...`; the
    // server's `requireAuth` validates it against the project's JWKS.
    // Supabase refreshes it internally (`autoRefreshToken: true`) and
    // `onAuthStateChange` pushes the new one into state.
    accessToken: session.access_token,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [state, setState] = useState<AuthState>(EMPTY_AUTH);
  const [isLoading, setIsLoading] = useState(true);

  // Load from localStorage on mount
  useEffect(() => {
    const stored = loadAuth();
    setState(stored);
    setIsLoading(false);
  }, []);

  // Subscribe to Supabase auth state changes. The localStorage copy
  // loaded above only exists so a returning user renders signed-in on
  // first paint; the live Supabase session overwrites it as soon as
  // `getSession()` resolves.
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let cancelled = false;

    // Fire-and-forget Graph fetch for Microsoft users. The first time a
    // Microsoft user signs in, Supabase exposes the underlying Azure
    // access token as `session.provider_token` — short-lived (~1h) and
    // only available immediately post-sign-in. We use it to GET the
    // user's profile photo from `/me/photo/$value` and cache the
    // resulting data URL to localStorage. On future page loads, the
    // cached value flows through `authStateFromSupabaseSession` and
    // the photo renders without any Graph round-trip.
    //
    // Skips itself when:
    // - The user already has an avatar URL from the provider (Google).
    // - The user already has a cached Graph photo (returning user on
    //   the same device).
    // - `provider_token` isn't present (session was refreshed, the
    //   provider token was discarded and we never cached the photo —
    //   user-menu just shows the fallback icon until they sign in
    //   again, which is rare enough not to be worth a re-fetch flow).
    const maybeFetchMicrosoftAvatar = (session: Session): void => {
      if (cancelled) return;
      const provider = session.user.app_metadata?.provider;
      if (provider !== "azure") return;
      if (getCachedMicrosoftAvatar(session.user.id)) return;
      const metadata = session.user.user_metadata ?? {};
      if (
        typeof (metadata as Record<string, unknown>).avatar_url === "string" ||
        typeof (metadata as Record<string, unknown>).picture === "string"
      ) {
        return;
      }
      const providerToken = session.provider_token;
      if (!providerToken) return;
      void fetchMicrosoftAvatar(providerToken).then((dataUrl) => {
        if (cancelled || !dataUrl) return;
        setCachedMicrosoftAvatar(session.user.id, dataUrl);
        setState((prev) =>
          prev.user
            ? { ...prev, user: { ...prev.user, picture: dataUrl } }
            : prev,
        );
      });
    };

    // Pull the existing session on mount so a page reload keeps the
    // Supabase auth path active without waiting for a state change.
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled || !data.session) return;
      setState(authStateFromSupabaseSession(data.session));
      maybeFetchMicrosoftAvatar(data.session);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (cancelled) return;
        if (session) {
          setState(authStateFromSupabaseSession(session));
          maybeFetchMicrosoftAvatar(session);
        } else if (event === "SIGNED_OUT") {
          // Sign-out (here, in another tab, or by Supabase's own
          // session expiry) lands the user in a clean signed-out UI.
          setState(EMPTY_AUTH);
          // Wipe the React-Query persistence cache — same reason as in
          // logout() above. Catches sign-outs that originate from
          // another tab or from Supabase's own session-expiry path.
          if (typeof window !== "undefined") {
            try {
              localStorage.removeItem(CACHE_STORAGE_KEY);
            } catch {
              // ignore
            }
          }
        }
      },
    );

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  // Persist state changes
  useEffect(() => {
    if (!isLoading) {
      saveAuth(state);
    }
  }, [state, isLoading]);

  const linkGmail = useCallback(
    async (googleAuthCode: string, redirectUri?: string) => {
      // `linkGmail` runs from the OAuth callback page, which can
      // render before the Supabase session has hydrated React state —
      // so ask Supabase for the current session directly.
      const supabase = getSupabaseClient();
      const { data } = supabase
        ? await supabase.auth.getSession()
        : { data: { session: null } };
      const accessToken = data.session?.access_token ?? null;
      if (!accessToken) {
        throw new Error("Sign in first, then link Gmail.");
      }
      const res = await fetch(`${API_BASE_URL}/auth/google/gmail`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ code: googleAuthCode, redirectUri }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Linking Gmail failed");
      }
    },
    [],
  );

  const logout = useCallback(() => {
    setState(EMPTY_AUTH);
    // Wipe the React-Query persistence cache so the next user of this
    // browser doesn't see the previous user's cached trips on first
    // paint (and so the bare localStorage entry isn't readable by
    // anyone with dev-tools access between sessions).
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(CACHE_STORAGE_KEY);
      } catch {
        // Safari private mode etc. — nothing useful to do here.
      }
    }
    // Sign out of Supabase too. No-op when Supabase isn't configured
    // or there's no active session.
    const supabase = getSupabaseClient();
    if (supabase) {
      void supabase.auth.signOut().catch(() => {
        // Best-effort — local state is already cleared above, the
        // worst case is a stale Supabase session sitting in
        // localStorage until the next visit.
      });
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      isAuthenticated: !!state.user && !!state.accessToken,
      isLoading,
      linkGmail,
      logout,
    }),
    [state, isLoading, linkGmail, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
