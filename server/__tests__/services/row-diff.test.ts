import { diffRows } from "../../src/services/row-diff";

describe("diffRows", () => {
  it("returns new rows as upserts and missing rows as deletes", () => {
    const { upserts, deleteIds } = diffRows(
      [{ id: "a", v: 1 }, { id: "b", v: 2 }],
      [{ id: "b", v: 2 }, { id: "c", v: 3 }],
    );
    expect(upserts).toEqual([{ id: "c", v: 3 }]);
    expect(deleteIds).toEqual(["a"]);
  });

  it("skips rows whose values are unchanged after normalisation", () => {
    const stored = {
      id: "a",
      ts: new Date("2026-05-09T10:00:00.000Z"),
      note: null,
      data: { b: 1, a: { y: 2, x: 1 } },
      extra: "db-only column",
    };
    const { upserts, deleteIds } = diffRows(
      [stored],
      [
        {
          id: "a",
          ts: new Date("2026-05-09T10:00:00.000Z"),
          note: undefined,
          data: { a: { x: 1, y: 2 }, b: 1, dropped: undefined },
        },
      ],
    );
    expect(upserts).toEqual([]);
    expect(deleteIds).toEqual([]);
  });

  it("detects a changed value, a cleared value and a changed jsonb member", () => {
    const stored = [
      { id: "a", title: "Old", data: {} },
      { id: "b", title: "Same", note: "keep me", data: {} },
      { id: "c", title: "Same", data: { venue: "Bistro" } },
    ];
    const { upserts } = diffRows(stored, [
      { id: "a", title: "New", data: {} },
      { id: "b", title: "Same", note: null, data: {} },
      { id: "c", title: "Same", data: {} },
    ]);
    expect(upserts.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("ignores the listed keys when comparing", () => {
    const { upserts } = diffRows(
      [{ id: "a", text: "x", updatedAt: new Date("2026-01-01") }],
      [{ id: "a", text: "x", updatedAt: new Date("2026-12-16") }],
      ["updatedAt"],
    );
    expect(upserts).toEqual([]);
  });

  it("keeps the last row when the desired set repeats an id", () => {
    const { upserts } = diffRows([], [
      { id: "a", v: 1 },
      { id: "a", v: 2 },
    ]);
    expect(upserts).toEqual([{ id: "a", v: 2 }]);
  });
});
