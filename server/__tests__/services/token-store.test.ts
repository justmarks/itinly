import { TokenStore } from "../../src/services/token-store";

// Mock googleapis to avoid real network calls
jest.mock("googleapis", () => ({
  google: {
    auth: {
      OAuth2: jest.fn().mockImplementation(() => ({
        setCredentials: jest.fn(),
        refreshAccessToken: jest.fn().mockResolvedValue({
          credentials: { access_token: "fresh-token-123" },
        }),
      })),
    },
  },
}));

describe("TokenStore", () => {
  let store: TokenStore;

  beforeEach(() => {
    store = new TokenStore();
  });

  it("stores and retrieves a token entry", () => {
    store.set("user-1", "refresh-token-abc", "user@example.com");
    const entry = store.get("user-1");
    expect(entry).toBeDefined();
    expect(entry!.refreshToken).toBe("refresh-token-abc");
    expect(entry!.email).toBe("user@example.com");
    expect(entry!.scopes).toEqual([]);
  });

  it("persists granted scopes when provided", () => {
    store.set("user-1", "refresh-token-abc", "user@example.com", [
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);
    expect(store.get("user-1")!.scopes).toEqual([
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);
  });

  it("returns undefined for unknown users", () => {
    expect(store.get("nonexistent")).toBeUndefined();
  });

  it("removes a token", () => {
    store.set("user-1", "refresh-token-abc", "user@example.com");
    store.remove("user-1");
    expect(store.get("user-1")).toBeUndefined();
  });

  it("clears all tokens", () => {
    store.set("user-1", "token-1", "a@example.com");
    store.set("user-2", "token-2", "b@example.com");
    store.clear();
    expect(store.get("user-1")).toBeUndefined();
    expect(store.get("user-2")).toBeUndefined();
  });

  it("gets a fresh access token via refresh", async () => {
    store.set("user-1", "refresh-token-abc", "user@example.com");
    const accessToken = await store.getAccessToken("user-1");
    expect(accessToken).toBe("fresh-token-123");
  });

  it("returns null for unknown user when getting access token", async () => {
    const accessToken = await store.getAccessToken("nonexistent");
    expect(accessToken).toBeNull();
  });
});

describe("TokenStore — Gmail link", () => {
  let store: TokenStore;

  beforeEach(() => {
    store = new TokenStore();
  });

  it("setGmail attaches gmail fields to an existing primary entry", () => {
    store.set("user-1", "primary-refresh", "user@example.com", [
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);

    const ok = store.setGmail("user-1", "gmail-refresh", [
      "openid",
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);

    expect(ok).toBe(true);
    const entry = store.get("user-1")!;
    expect(entry.refreshToken).toBe("primary-refresh");
    expect(entry.gmailRefreshToken).toBe("gmail-refresh");
    expect(entry.gmailScopes).toEqual([
      "openid",
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);
    expect(entry.gmailUpdatedAt).toEqual(expect.any(String));
    // Primary scopes should be untouched.
    expect(entry.scopes).toEqual([
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);
  });

  it("setGmail returns false when there's no primary entry", () => {
    expect(store.setGmail("ghost-user", "any-token", [])).toBe(false);
    expect(store.get("ghost-user")).toBeUndefined();
  });

  it("set() preserves existing gmail link when re-storing the primary", () => {
    store.set("user-1", "primary-v1", "user@example.com", ["openid"]);
    store.setGmail("user-1", "gmail-refresh", [
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);
    // Simulate the user re-running primary OAuth (e.g. they refreshed
    // tokens or re-consented to Calendar). The gmail half must survive.
    store.set("user-1", "primary-v2", "user@example.com", [
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);

    const entry = store.get("user-1")!;
    expect(entry.refreshToken).toBe("primary-v2");
    expect(entry.scopes).toEqual([
      "openid",
      "https://www.googleapis.com/auth/calendar",
    ]);
    expect(entry.gmailRefreshToken).toBe("gmail-refresh");
    expect(entry.gmailScopes).toEqual([
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);
  });

  it("clearGmail drops gmail fields and leaves the primary intact", () => {
    store.set("user-1", "primary-refresh", "user@example.com", ["openid"]);
    store.setGmail("user-1", "gmail-refresh", [
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);

    store.clearGmail("user-1");

    const entry = store.get("user-1")!;
    expect(entry.refreshToken).toBe("primary-refresh");
    expect(entry.scopes).toEqual(["openid"]);
    expect(entry.gmailRefreshToken).toBeUndefined();
    expect(entry.gmailScopes).toBeUndefined();
    expect(entry.gmailUpdatedAt).toBeUndefined();
  });

  it("clearGmail is a no-op when the user has no gmail link", () => {
    store.set("user-1", "primary-refresh", "user@example.com", ["openid"]);
    expect(() => store.clearGmail("user-1")).not.toThrow();
    expect(store.get("user-1")!.refreshToken).toBe("primary-refresh");
  });

  it("getGmailAccessToken returns 'not-configured' when env vars are unset", async () => {
    // No GOOGLE_GMAIL_CLIENT_* set in this file → config.googleGmail
    // resolves to empty strings. Even with a stored gmail link, the
    // store should refuse to mint a token when the OAuth client isn't
    // wired up.
    delete process.env.GOOGLE_GMAIL_CLIENT_ID;
    delete process.env.GOOGLE_GMAIL_CLIENT_SECRET;
    await jest.isolateModulesAsync(async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { TokenStore: FreshStore } = require("../../src/services/token-store");
      const fresh = new FreshStore() as TokenStore;
      fresh.set("user-1", "primary-refresh", "user@example.com", []);
      fresh.setGmail("user-1", "gmail-refresh", []);
      const result = await fresh.getGmailAccessToken("user-1");
      expect(result).toEqual({ error: "not-configured" });
    });
  });

  it("getGmailAccessToken returns 'not-linked' when the user has no gmail half", async () => {
    process.env.GOOGLE_GMAIL_CLIENT_ID = "gmail-id";
    process.env.GOOGLE_GMAIL_CLIENT_SECRET = "gmail-secret";
    try {
      await jest.isolateModulesAsync(async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { TokenStore: FreshStore } = require("../../src/services/token-store");
        const fresh = new FreshStore() as TokenStore;
        fresh.set("user-1", "primary-refresh", "user@example.com", []);
        const result = await fresh.getGmailAccessToken("user-1");
        expect(result).toEqual({ error: "not-linked" });
      });
    } finally {
      delete process.env.GOOGLE_GMAIL_CLIENT_ID;
      delete process.env.GOOGLE_GMAIL_CLIENT_SECRET;
    }
  });

  it("getGmailAccessToken mints a fresh access token when configured + linked", async () => {
    process.env.GOOGLE_GMAIL_CLIENT_ID = "gmail-id";
    process.env.GOOGLE_GMAIL_CLIENT_SECRET = "gmail-secret";
    try {
      await jest.isolateModulesAsync(async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { TokenStore: FreshStore } = require("../../src/services/token-store");
        const fresh = new FreshStore() as TokenStore;
        fresh.set("user-1", "primary-refresh", "user@example.com", []);
        fresh.setGmail("user-1", "gmail-refresh", []);
        const result = await fresh.getGmailAccessToken("user-1");
        // The googleapis mock at the top of this file resolves
        // refreshAccessToken with a fixed access_token.
        expect(result).toEqual({ accessToken: "fresh-token-123" });
      });
    } finally {
      delete process.env.GOOGLE_GMAIL_CLIENT_ID;
      delete process.env.GOOGLE_GMAIL_CLIENT_SECRET;
    }
  });
});
