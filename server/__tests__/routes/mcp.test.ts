import express from "express";
import request from "supertest";
import type { Trip } from "@itinly/shared";
import { createMcpRouter } from "../../src/mcp/router";
import { InMemoryStorage } from "../../src/services/storage";
import { ShareRegistry } from "../../src/services/share-registry";
import { configureAuth, requireAuth, _resetAuthForTests } from "../../src/middleware/auth";
import type { SupabaseJwtValidator } from "../../src/services/supabase-auth";

const PUBLIC_URL = "https://api.example.test/mcp";

// Token format: "<kind>.<user>.x" — shaped like a JWT for requireAuth.
const validateToken: SupabaseJwtValidator = async (token) => {
  const [kind, user] = token.split(".");
  if (kind !== "oauth" && kind !== "session") throw new Error("bad token");
  return {
    sub: user,
    email: `${user}@example.com`,
    clientId: kind === "oauth" ? "claude-client" : undefined,
  };
};

function makeTrip(): Trip {
  return {
    id: "trip-1",
    title: "Tokyo",
    startDate: "2027-06-01",
    endDate: "2027-06-01",
    status: "planning",
    days: [
      {
        date: "2027-06-01",
        dayOfWeek: "Tue",
        city: "Tokyo",
        segments: [
          {
            id: "seg-1",
            type: "hotel",
            title: "Park Hotel",
            confirmationCode: "ABC123",
            cost: { amount: 300, currency: "USD" },
            calendarEventId: "secret-event",
            sourceEmailId: "secret-email",
            source: "email_auto",
            needsReview: false,
            sortOrder: 0,
          },
        ],
      },
    ],
    todos: [{ id: "todo-1", text: "Book sushi", isCompleted: false, sortOrder: 0 }],
    shares: [
      {
        id: "share-1",
        sharedWithEmail: "bob@example.com",
        permission: "view",
        shareToken: "secret-token",
        showCosts: false,
        showTodos: false,
        createdAt: "2027-01-01T00:00:00Z",
      },
    ],
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
  } as unknown as Trip;
}

describe("MCP connector", () => {
  let app: express.Express;
  let storages: Record<string, InMemoryStorage>;

  beforeEach(async () => {
    storages = { alice: new InMemoryStorage(), bob: new InMemoryStorage(), eve: new InMemoryStorage() };
    await storages.alice.saveTrip(makeTrip());
    const registry = new ShareRegistry(null);
    registry.register({
      shareToken: "secret-token",
      ownerUserId: "alice",
      ownerEmail: "alice@example.com",
      tripId: "trip-1",
      sharedWithEmail: "bob@example.com",
      permission: "view",
      showCosts: false,
      showTodos: false,
    });
    app = express();
    app.use(express.json());
    app.use(
      createMcpRouter({
        publicUrl: PUBLIC_URL,
        supabaseUrl: "https://proj.supabase.co/",
        validateToken,
        resolveStorageForUser: (id) => storages[id],
        shareRegistry: registry,
        resolveOwnerStorage: async (id) => storages[id],
      }),
    );
  });

  afterEach(() => _resetAuthForTests());

  function rpc(user: string, method: string, params: object = {}) {
    return request(app)
      .post("/mcp")
      .set("Authorization", `Bearer oauth.${user}.x`)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 1, method, params });
  }

  async function call(user: string, name: string, args: object = {}) {
    const res = await rpc(user, "tools/call", { name, arguments: args });
    expect(res.status).toBe(200);
    const text: string = res.body.result.content[0].text;
    return { isError: res.body.result.isError, text };
  }

  it("publishes protected resource metadata", async () => {
    const res = await request(app).get("/.well-known/oauth-protected-resource/mcp");
    expect(res.body.resource).toBe(PUBLIC_URL);
    expect(res.body.authorization_servers).toEqual(["https://proj.supabase.co/auth/v1"]);
  });

  it.each([undefined, "Bearer junk", "Bearer session.alice.x"])(
    "rejects %s with a pointer to the metadata",
    async (header) => {
      const req = request(app).post("/mcp");
      if (header) req.set("Authorization", header);
      const res = await req.send({});
      expect(res.status).toBe(401);
      expect(res.headers["www-authenticate"]).toContain(
        'resource_metadata="https://api.example.test/.well-known/oauth-protected-resource/mcp"',
      );
    },
  );

  it("answers 405 to GET", async () => {
    const res = await request(app).get("/mcp").set("Authorization", "Bearer oauth.alice.x");
    expect(res.status).toBe(405);
  });

  it("offers only read-only tools", async () => {
    const res = await rpc("alice", "tools/list");
    const tools = res.body.result.tools;
    expect(tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "get_costs",
      "get_todos",
      "get_trip",
      "list_trips",
    ]);
    for (const tool of tools) expect(tool.annotations.readOnlyHint).toBe(true);
  });

  it("gives the owner the itinerary without internal fields or share tokens", async () => {
    const { text } = await call("alice", "get_trip", { tripId: "trip-1" });
    expect(text).toContain("ABC123");
    expect(text).toContain('"amount":300');
    expect(text).not.toContain("secret-");
    expect((await call("alice", "get_todos", { tripId: "trip-1" })).text).toContain("Book sushi");
    expect((await call("alice", "get_costs", { tripId: "trip-1" })).text).toContain('"totalUsd":300');
  });

  it("honours a share's hidden costs and to-dos", async () => {
    expect((await call("bob", "list_trips")).text).toContain('"sharedBy":"alice@example.com"');
    const trip = await call("bob", "get_trip", { tripId: "trip-1" });
    expect(trip.text).toContain("ABC123");
    expect(trip.text).not.toContain('"amount"');
    expect((await call("bob", "get_costs", { tripId: "trip-1" })).text).not.toContain("300");
    expect((await call("bob", "get_todos", { tripId: "trip-1" })).text).not.toContain("sushi");
  });

  it("hides the trip from everyone else", async () => {
    expect((await call("eve", "list_trips")).text).toContain('"trips":[]');
    expect((await call("eve", "get_trip", { tripId: "trip-1" })).isError).toBe(true);
  });

  it("keeps OAuth tokens off the REST API", async () => {
    configureAuth({ supabaseValidator: validateToken });
    const rest = express();
    rest.get("/x", requireAuth, (_req, res) => void res.json({}));
    const oauth = await request(rest).get("/x").set("Authorization", "Bearer oauth.alice.x");
    const session = await request(rest).get("/x").set("Authorization", "Bearer session.alice.x");
    expect(oauth.status).toBe(403);
    expect(session.status).toBe(200);
  });
});
