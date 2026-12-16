/**
 * Reusable behavioural contract for `StorageProvider`. Every backend
 * (`InMemoryStorage`, `SupabaseStorage`) is parameterised through this
 * suite so they're held to identical semantics.
 */
import {
  CURRENT_TRIP_SCHEMA_VERSION,
  type Trip,
  type TripShareRule,
  type UserSettings,
} from "@itinly/shared";
import type { StorageProvider } from "../../src/services/storage";
import type { ProcessedEmail } from "../../src/services/processed-email";

export interface ContractHarness {
  /**
   * Returns a fresh, empty `StorageProvider`. Called once per test —
   * the provider must not retain state between calls.
   */
  newStorage: () => Promise<StorageProvider> | StorageProvider;
  /**
   * Optional teardown hook. Called after each test. Useful for backends
   * that own external resources (DB connections, ephemeral schemas).
   */
  teardown?: (storage: StorageProvider) => Promise<void> | void;
}

const makeTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: "trip-1",
  title: "Test Trip",
  startDate: "2026-06-01",
  endDate: "2026-06-05",
  status: "planning",
  days: [],
  todos: [],
  places: [],
  shares: [],
  history: [],
  createdAt: "2026-05-09T10:00:00.000Z",
  updatedAt: "2026-05-09T10:00:00.000Z",
  schemaVersion: CURRENT_TRIP_SCHEMA_VERSION,
  ...overrides,
});

const makeRule = (overrides: Partial<TripShareRule> = {}): TripShareRule => ({
  id: "rule-1",
  ownerUserId: "owner-1",
  ownerEmail: "owner@example.com",
  sharedWithEmail: "guest@example.com",
  permission: "view",
  showCosts: true,
  showTodos: true,
  createdAt: "2026-05-09T10:00:00.000Z",
  updatedAt: "2026-05-09T10:00:00.000Z",
  ...overrides,
});

const makeEmail = (overrides: Partial<ProcessedEmail> = {}): ProcessedEmail => ({
  gmailMessageId: "msg-1",
  parseStatus: "parsed",
  // The Supabase storage layer always stamps provider + accountEmail
  // on writes (defaults at the schema level; explicit values for
  // multi-account / Microsoft scans). The contract fixture includes
  // them so round-trip equality holds against both InMemoryStorage
  // (which echoes the input verbatim) and SupabaseStorage (which
  // reads them back from the DB row).
  provider: "google",
  accountEmail: "test@example.com",
  createdAt: "2026-05-09T10:00:00.000Z",
  ...overrides,
});

export function runStorageProviderContract(harness: ContractHarness): void {
  let storage: StorageProvider;

  beforeEach(async () => {
    storage = await harness.newStorage();
  });

  afterEach(async () => {
    if (harness.teardown) await harness.teardown(storage);
  });

  describe("trips", () => {
    it("listTrips starts empty", async () => {
      expect(await storage.listTrips()).toEqual([]);
    });

    it("saves and retrieves a trip by id", async () => {
      await storage.saveTrip(makeTrip());
      const trip = await storage.getTrip("trip-1");
      expect(trip?.title).toBe("Test Trip");
    });

    it("getTrip returns null when missing", async () => {
      expect(await storage.getTrip("nope")).toBeNull();
    });

    it("listTrips returns trips sorted by startDate descending", async () => {
      await storage.saveTrip(
        makeTrip({ id: "old", startDate: "2025-01-01", endDate: "2025-01-05" }),
      );
      await storage.saveTrip(
        makeTrip({ id: "new", startDate: "2027-01-01", endDate: "2027-01-05" }),
      );
      await storage.saveTrip(
        makeTrip({ id: "mid", startDate: "2026-06-01", endDate: "2026-06-05" }),
      );
      const trips = await storage.listTrips();
      expect(trips.map((t) => t.id)).toEqual(["new", "mid", "old"]);
    });

    it("saveTrip overwrites by id", async () => {
      await storage.saveTrip(makeTrip({ title: "Original" }));
      await storage.saveTrip(makeTrip({ title: "Updated" }));
      expect((await storage.getTrip("trip-1"))?.title).toBe("Updated");
    });

    it("round-trips coverLocation and clears it when unset", async () => {
      await storage.saveTrip(makeTrip({ coverLocation: "Alhambra" }));
      expect((await storage.getTrip("trip-1"))?.coverLocation).toBe("Alhambra");
      expect((await storage.listTrips())[0]?.coverLocation).toBe("Alhambra");
      await storage.saveTrip(makeTrip());
      expect((await storage.getTrip("trip-1"))?.coverLocation).toBeUndefined();
    });

    it("saveTrip syncs child rows: edits, removals, additions and cleared fields", async () => {
      const base = makeTrip({
        days: [
          {
            date: "2026-06-01",
            dayOfWeek: "Mon",
            city: "Paris",
            segments: [
              {
                id: "seg-a",
                type: "dinner",
                title: "Dinner",
                startTime: "19:00",
                endTime: "21:00",
                venueName: "Bistro",
                source: "manual",
                needsReview: false,
                sortOrder: 0,
              },
              {
                id: "seg-b",
                type: "activity",
                title: "Museum",
                source: "manual",
                needsReview: false,
                sortOrder: 1,
              },
            ],
          },
          { date: "2026-06-02", dayOfWeek: "Tue", city: "", segments: [] },
          { date: "2026-06-03", dayOfWeek: "Wed", city: "", segments: [] },
          { date: "2026-06-04", dayOfWeek: "Thu", city: "", segments: [] },
          { date: "2026-06-05", dayOfWeek: "Fri", city: "", segments: [] },
        ],
        todos: [
          { id: "todo-1", text: "Pack", isCompleted: false, sortOrder: 0 },
          { id: "todo-2", text: "Book taxi", isCompleted: false, sortOrder: 1 },
        ],
        places: [
          { id: "place-1", name: "Louvre", sortOrder: 0, createdAt: "2026-05-09T10:00:00.000Z" },
        ],
        history: [
          {
            id: "h-1",
            timestamp: "2026-05-09T10:00:00.000Z",
            actor: { email: "owner@example.com" },
            kind: "trip.update",
            summary: "Created trip",
          },
        ],
      });
      await storage.saveTrip(base);

      const edited = structuredClone(base);
      // Edit one segment and clear an optional field on it.
      const dinner = edited.days[0].segments[0];
      dinner.title = "Late dinner";
      delete dinner.endTime;
      delete dinner.venueName;
      // Move the other segment to another day.
      const museum = edited.days[0].segments.splice(1, 1)[0];
      edited.days[1].segments.push({ ...museum, sortOrder: 0 });
      // Tick one todo, remove the other.
      edited.todos = [{ ...edited.todos[0], isCompleted: true }];
      // Add a place.
      edited.places.push({
        id: "place-2",
        name: "Orsay",
        sortOrder: 1,
        createdAt: "2026-05-09T11:00:00.000Z",
      });
      // Append history.
      edited.history.push({
        id: "h-2",
        timestamp: "2026-05-09T11:00:00.000Z",
        actor: { email: "owner@example.com" },
        kind: "trip.update",
        summary: "Edited trip",
      });
      await storage.saveTrip(edited);

      const fresh = (await storage.getTrip("trip-1"))!;
      expect(fresh.days[0].segments).toHaveLength(1);
      expect(fresh.days[0].segments[0].title).toBe("Late dinner");
      expect(fresh.days[0].segments[0].startTime).toBe("19:00");
      expect(fresh.days[0].segments[0].endTime).toBeUndefined();
      expect(fresh.days[0].segments[0].venueName).toBeUndefined();
      expect(fresh.days[1].segments.map((s) => s.id)).toEqual(["seg-b"]);
      expect(fresh.todos).toEqual([
        { id: "todo-1", text: "Pack", isCompleted: true, sortOrder: 0 },
      ]);
      expect(fresh.places.map((p) => p.id)).toEqual(["place-1", "place-2"]);
      expect(fresh.history.map((h) => h.id)).toEqual(["h-1", "h-2"]);

      // Clearing every child collection empties the tables.
      await storage.saveTrip({
        ...edited,
        days: edited.days.map((d) => ({ ...d, segments: [] })),
        todos: [],
        places: [],
        history: [],
      });
      const cleared = (await storage.getTrip("trip-1"))!;
      expect(cleared.days.flatMap((d) => d.segments)).toEqual([]);
      expect(cleared.todos).toEqual([]);
      expect(cleared.places).toEqual([]);
      expect(cleared.history).toEqual([]);
    });

    it("returns deep clones — mutating retrieved trip doesn't affect storage", async () => {
      await storage.saveTrip(makeTrip());
      const trip = (await storage.getTrip("trip-1"))!;
      trip.title = "Mutated";

      const fresh = await storage.getTrip("trip-1");
      expect(fresh?.title).toBe("Test Trip");
    });

    it("stores a deep clone — later mutation of input doesn't change stored value", async () => {
      const input = makeTrip({ title: "Initial" });
      await storage.saveTrip(input);
      input.title = "Mutated after save";

      const fresh = await storage.getTrip("trip-1");
      expect(fresh?.title).toBe("Initial");
    });

    it("deleteTrip returns true on hit, false on miss", async () => {
      await storage.saveTrip(makeTrip());
      expect(await storage.deleteTrip("trip-1")).toBe(true);
      expect(await storage.deleteTrip("trip-1")).toBe(false);
      expect(await storage.getTrip("trip-1")).toBeNull();
    });

    it("listTrips reflects deletion", async () => {
      await storage.saveTrip(makeTrip({ id: "a" }));
      await storage.saveTrip(makeTrip({ id: "b" }));
      await storage.deleteTrip("a");
      const trips = await storage.listTrips();
      expect(trips.map((t) => t.id)).toEqual(["b"]);
    });
  });

  describe("settings", () => {
    it("returns sensible defaults before any save", async () => {
      const settings = await storage.getSettings();
      expect(settings.emailScanIntervalMinutes).toBeGreaterThan(0);
      expect(typeof settings.notificationsEnabled).toBe("boolean");
    });

    it("persists and retrieves saved settings", async () => {
      const next: UserSettings = {
        emailScanIntervalMinutes: 60,
        notificationsEnabled: false,
        gmailLabelFilter: "Travel",
      };
      await storage.saveSettings(next);
      expect(await storage.getSettings()).toEqual(next);
    });

    it("saveSettings overwrites previous values", async () => {
      await storage.saveSettings({
        emailScanIntervalMinutes: 30,
        notificationsEnabled: true,
      });
      await storage.saveSettings({
        emailScanIntervalMinutes: 90,
        notificationsEnabled: false,
      });
      const settings = await storage.getSettings();
      expect(settings.emailScanIntervalMinutes).toBe(90);
      expect(settings.notificationsEnabled).toBe(false);
    });

    it("returns deep clone — mutation doesn't affect storage", async () => {
      await storage.saveSettings({
        emailScanIntervalMinutes: 60,
        notificationsEnabled: true,
      });
      const settings = await storage.getSettings();
      settings.emailScanIntervalMinutes = 999;

      const fresh = await storage.getSettings();
      expect(fresh.emailScanIntervalMinutes).toBe(60);
    });
  });

  describe("processed emails", () => {
    it("starts empty", async () => {
      expect(await storage.getProcessedEmails()).toEqual([]);
    });

    it("persists and retrieves emails", async () => {
      const emails = [
        makeEmail({ gmailMessageId: "a" }),
        makeEmail({ gmailMessageId: "b", parseStatus: "failed" }),
      ];
      await storage.saveProcessedEmails(emails);
      expect(await storage.getProcessedEmails()).toEqual(emails);
    });

    it("saveProcessedEmails replaces the previous list", async () => {
      await storage.saveProcessedEmails([makeEmail({ gmailMessageId: "a" })]);
      await storage.saveProcessedEmails([makeEmail({ gmailMessageId: "b" })]);
      const fresh = await storage.getProcessedEmails();
      expect(fresh.map((e) => e.gmailMessageId)).toEqual(["b"]);
    });

    it("saveProcessedEmails updates changed rows and keeps unchanged ones", async () => {
      await storage.saveProcessedEmails([
        makeEmail({ gmailMessageId: "a" }),
        makeEmail({
          gmailMessageId: "b",
          parseStatus: "failed",
          parseError: "boom",
          rawEmail: { subject: "S", from: "f@example.com", body: "x", receivedAt: "2026-05-09T10:00:00.000Z" },
        }),
      ]);
      await storage.saveProcessedEmails([
        makeEmail({ gmailMessageId: "a" }),
        makeEmail({ gmailMessageId: "b", parseStatus: "parsed", tripId: undefined }),
        makeEmail({ gmailMessageId: "c", parseStatus: "skipped" }),
      ]);
      const fresh = await storage.getProcessedEmails();
      expect(fresh.map((e) => [e.gmailMessageId, e.parseStatus])).toEqual([
        ["a", "parsed"],
        ["b", "parsed"],
        ["c", "skipped"],
      ]);
      const b = fresh.find((e) => e.gmailMessageId === "b")!;
      expect(b.parseError).toBeUndefined();
      expect(b.rawEmail).toBeUndefined();

      await storage.saveProcessedEmails([]);
      expect(await storage.getProcessedEmails()).toEqual([]);
    });

    it("returns deep clones — mutation doesn't affect storage", async () => {
      await storage.saveProcessedEmails([makeEmail()]);
      const list = await storage.getProcessedEmails();
      list[0].parseStatus = "failed";

      const fresh = await storage.getProcessedEmails();
      expect(fresh[0].parseStatus).toBe("parsed");
    });
  });

  describe("share rules", () => {
    it("listShareRules starts empty", async () => {
      expect(await storage.listShareRules()).toEqual([]);
    });

    it("saves and lists rules sorted by createdAt", async () => {
      // Distinct recipients so the persisted layer's
      // (owner, recipient) uniqueness invariant doesn't reject the
      // second insert. Earlier versions of this test reused the
      // default recipient — an InMemoryStorage hole that the
      // SupabaseStorage Postgres unique index correctly catches.
      await storage.saveShareRule(
        makeRule({
          id: "rule-b",
          sharedWithEmail: "guest-b@example.com",
          createdAt: "2026-05-09T11:00:00.000Z",
        }),
      );
      await storage.saveShareRule(
        makeRule({
          id: "rule-a",
          sharedWithEmail: "guest-a@example.com",
          createdAt: "2026-05-09T10:00:00.000Z",
        }),
      );
      const rules = await storage.listShareRules();
      expect(rules.map((r) => r.id)).toEqual(["rule-a", "rule-b"]);
    });

    it("getShareRule returns null when missing", async () => {
      expect(await storage.getShareRule("nope")).toBeNull();
    });

    it("getShareRule returns the saved rule", async () => {
      await storage.saveShareRule(makeRule());
      const rule = await storage.getShareRule("rule-1");
      expect(rule?.sharedWithEmail).toBe("guest@example.com");
    });

    it("returns deep clones — mutating retrieved rule doesn't affect storage", async () => {
      await storage.saveShareRule(makeRule());
      const rule = (await storage.getShareRule("rule-1"))!;
      rule.permission = "edit";

      const fresh = await storage.getShareRule("rule-1");
      expect(fresh?.permission).toBe("view");
    });

    it("saveShareRule overwrites by id", async () => {
      await storage.saveShareRule(makeRule({ permission: "view" }));
      await storage.saveShareRule(makeRule({ permission: "edit" }));
      expect((await storage.getShareRule("rule-1"))?.permission).toBe("edit");
    });

    it("deleteShareRule returns true on hit, false on miss", async () => {
      await storage.saveShareRule(makeRule());
      expect(await storage.deleteShareRule("rule-1")).toBe(true);
      expect(await storage.deleteShareRule("rule-1")).toBe(false);
      expect(await storage.getShareRule("rule-1")).toBeNull();
    });
  });
}
