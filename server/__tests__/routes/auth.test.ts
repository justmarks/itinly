// Set env vars before any imports so config picks them up
process.env.GOOGLE_GMAIL_CLIENT_ID = "test-gmail-client-id";
process.env.GOOGLE_GMAIL_CLIENT_SECRET = "test-gmail-client-secret";

import request from "supertest";
import express from "express";
import { createAuthRoutes } from "../../src/routes/auth";
import {
  configureAuth,
  _resetAuthForTests,
} from "../../src/middleware/auth";
import type {
  Connection,
  ConnectionsStore,
} from "../../src/services/connections-store";

const mockGetToken = jest.fn();
const mockUserinfoGet = jest.fn();
const mockTokeninfo = jest.fn();
const mockSetCredentials = jest.fn();

jest.mock("googleapis", () => ({
  google: {
    auth: {
      OAuth2: jest.fn().mockImplementation(() => ({
        setCredentials: mockSetCredentials,
        getToken: mockGetToken,
      })),
    },
    oauth2: jest.fn().mockImplementation(() => ({
      userinfo: { get: (...args: unknown[]) => mockUserinfoGet(...args) },
      tokeninfo: (...args: unknown[]) => mockTokeninfo(...args),
    })),
  },
}));

// Any JWT-shaped string passes `looksLikeJwt`; the stub validator
// below decides who the caller is.
const BEARER =
  "Bearer eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.signature-here-as-base64url";

function fakeConnectionsStore() {
  const rows: Connection[] = [];
  const store = {
    findByKey: jest.fn(
      async (args: {
        userId: string;
        provider: string;
        capability: string;
        accountEmail: string;
      }) =>
        rows.find(
          (r) =>
            r.userId === args.userId &&
            r.provider === args.provider &&
            r.capability === args.capability &&
            r.accountEmail === args.accountEmail,
        ) ?? null,
    ),
    upsert: jest.fn(async (input: Record<string, unknown>) => {
      const now = new Date();
      const row = {
        ...input,
        status: "active",
        createdAt: now,
        updatedAt: now,
      } as unknown as Connection;
      const idx = rows.findIndex((r) => r.id === row.id);
      if (idx >= 0) rows[idx] = row;
      else rows.push(row);
      return row;
    }),
  };
  return { store: store as unknown as ConnectionsStore, rows, mocks: store };
}

function makeApp(connectionsStore?: ConnectionsStore) {
  const app = express();
  app.use(express.json());
  app.use("/auth", createAuthRoutes({ connectionsStore }));
  return app;
}

function mockGmailExchange(opts: {
  refreshToken?: string;
  email?: string;
} = {}) {
  mockGetToken.mockResolvedValueOnce({
    tokens: {
      access_token: "gmail-acc",
      ...(opts.refreshToken === undefined
        ? { refresh_token: "gmail-ref" }
        : opts.refreshToken
          ? { refresh_token: opts.refreshToken }
          : {}),
      expiry_date: 0,
      scope: "https://www.googleapis.com/auth/gmail.readonly",
    },
  });
  mockUserinfoGet.mockResolvedValueOnce({
    data: { id: "google-sub", email: opts.email ?? "mailbox@gmail.com" },
  });
  mockTokeninfo.mockResolvedValueOnce({
    data: {
      scope:
        "openid email profile https://www.googleapis.com/auth/gmail.readonly",
    },
  });
}

describe("removed legacy Google sign-in routes", () => {
  it.each([
    ["post", "/auth/google"],
    ["post", "/auth/refresh"],
    ["get", "/auth/scopes"],
    ["get", "/auth/google/gmail"],
    ["delete", "/auth/google/gmail"],
  ] as const)("%s %s is gone (404)", async (method, path) => {
    const res = await request(makeApp())[method](path).send({});
    expect(res.status).toBe(404);
  });
});

describe("POST /auth/google/gmail", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configureAuth({
      supabaseValidator: jest.fn().mockResolvedValue({
        sub: "supabase-user-1",
        email: "alice@outlook.com",
        provider: "azure",
      }),
    });
  });

  afterAll(() => _resetAuthForTests());

  it("returns 401 without a Bearer token (requireAuth gates the route)", async () => {
    const { store } = fakeConnectionsStore();
    const res = await request(makeApp(store))
      .post("/auth/google/gmail")
      .send({ code: "any" });
    expect(res.status).toBe(401);
  });

  it("returns 400 when code is missing", async () => {
    const { store } = fakeConnectionsStore();
    const res = await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Authorization code/i);
  });

  it("returns 503 when no connections store is wired up", async () => {
    const res = await request(makeApp())
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "gmail-code" });
    expect(res.status).toBe(503);
  });

  it("writes a Google email connection row for the mailbox account", async () => {
    const { store, rows } = fakeConnectionsStore();
    mockGmailExchange({ email: "mailbox@gmail.com" });

    const res = await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "gmail-code" });

    expect(res.status).toBe(200);
    expect(res.body.scopes).toEqual([
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);
    expect(res.body.linkedAt).toEqual(expect.any(String));

    expect(rows).toHaveLength(1);
    // Cross-provider: a Microsoft-primary user linking a Gmail mailbox
    // gets a row stamped with the mailbox's own email.
    expect(rows[0]).toMatchObject({
      userId: "supabase-user-1",
      provider: "google",
      capability: "email",
      accountEmail: "mailbox@gmail.com",
      refreshToken: "gmail-ref",
    });
  });

  it("keeps the existing row id when re-linking the same mailbox", async () => {
    const { store, rows } = fakeConnectionsStore();
    mockGmailExchange();
    await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "first" });
    const firstId = rows[0].id;

    mockGmailExchange({ refreshToken: "gmail-ref-2" });
    await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "second" });

    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(firstId);
    expect(rows[0].refreshToken).toBe("gmail-ref-2");
  });

  it("rejects with 400 GMAIL_REFRESH_TOKEN_MISSING when Google omits the refresh token", async () => {
    const { store, mocks } = fakeConnectionsStore();
    mockGmailExchange({ refreshToken: "" });

    const res = await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "gmail-code" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("GMAIL_REFRESH_TOKEN_MISSING");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("returns 401 with an actionable message when Google rejects the code", async () => {
    const { store } = fakeConnectionsStore();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    mockGetToken.mockRejectedValueOnce(new Error("invalid_grant: Bad Request"));

    const res = await request(makeApp(store))
      .post("/auth/google/gmail")
      .set("Authorization", BEARER)
      .send({ code: "stale" });

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/expired or has already been used/);
    (console.warn as jest.Mock).mockRestore();
  });

  it("returns 503 GMAIL_CLIENT_NOT_CONFIGURED when env vars are unset", async () => {
    delete process.env.GOOGLE_GMAIL_CLIENT_ID;
    delete process.env.GOOGLE_GMAIL_CLIENT_SECRET;
    try {
      await jest.isolateModulesAsync(async () => {
        /* eslint-disable @typescript-eslint/no-require-imports */
        const { createAuthRoutes: freshRoutes } = require("../../src/routes/auth");
        const { configureAuth: freshConfigure } = require("../../src/middleware/auth");
        /* eslint-enable @typescript-eslint/no-require-imports */
        freshConfigure({
          supabaseValidator: jest
            .fn()
            .mockResolvedValue({ sub: "u-1", email: "u-1@test.com" }),
        });
        const { store } = fakeConnectionsStore();
        const app = express();
        app.use(express.json());
        app.use("/auth", freshRoutes({ connectionsStore: store }));

        const res = await request(app)
          .post("/auth/google/gmail")
          .set("Authorization", BEARER)
          .send({ code: "gmail-code" });

        expect(res.status).toBe(503);
        expect(res.body.code).toBe("GMAIL_CLIENT_NOT_CONFIGURED");
      });
    } finally {
      process.env.GOOGLE_GMAIL_CLIENT_ID = "test-gmail-client-id";
      process.env.GOOGLE_GMAIL_CLIENT_SECRET = "test-gmail-client-secret";
    }
  });
});
