import { ShareSnapshotStore } from "../../src/services/share-snapshot-store";

// Postgres-backed behaviour is covered by
// `__tests__/integration/share-snapshot-store.integration.test.ts`.
// This suite covers the in-memory fallback used in dev / tests.

const sampleSnapshot = {
  title: "Iceland Ring Road",
  startDate: "2025-06-01",
  endDate: "2025-06-10",
  dayCount: 10,
};

describe("ShareSnapshotStore (no database)", () => {
  let store: ShareSnapshotStore;

  beforeEach(() => {
    store = new ShareSnapshotStore(null);
  });

  it("reports that it is not persistent", () => {
    expect(store.isPersistent).toBe(false);
  });

  it("returns null for an unknown token", async () => {
    await expect(store.get("missing")).resolves.toBeNull();
  });

  it("set then get round-trips the snapshot", async () => {
    store.set("token-abc", "owner-1", sampleSnapshot);
    await expect(store.get("token-abc")).resolves.toEqual(sampleSnapshot);
  });

  it("set overwrites an existing snapshot", async () => {
    store.set("token-abc", "owner-1", sampleSnapshot);
    store.set("token-abc", "owner-1", { ...sampleSnapshot, title: "Renamed" });
    await expect(store.get("token-abc")).resolves.toMatchObject({
      title: "Renamed",
    });
  });

  it("delete removes the snapshot", async () => {
    store.set("token-abc", "owner-1", sampleSnapshot);
    store.delete("token-abc");
    await expect(store.get("token-abc")).resolves.toBeNull();
  });

  it("deleteMany removes every listed token and leaves others", async () => {
    store.set("a", "owner-1", sampleSnapshot);
    store.set("b", "owner-1", sampleSnapshot);
    store.set("c", "owner-1", sampleSnapshot);
    store.deleteMany(["a", "b"]);
    await expect(store.get("a")).resolves.toBeNull();
    await expect(store.get("b")).resolves.toBeNull();
    await expect(store.get("c")).resolves.toEqual(sampleSnapshot);
  });

  it("deleteMany with an empty list is a no-op", () => {
    expect(() => store.deleteMany([])).not.toThrow();
  });
});
