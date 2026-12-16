/**
 * Row-level diffing for `SupabaseStorage`'s "save the whole aggregate"
 * writes (`saveTrip`, `saveProcessedEmails`).
 *
 * The `StorageProvider` contract hands the storage layer a complete
 * desired state (every segment on a trip, every processed email for a
 * user). Writing that state as delete-all + re-insert-all is simple but
 * expensive on Postgres: every save rewrites every row, every index
 * entry, and the matching WAL, and leaves a dead tuple per row for
 * autovacuum to clean up. On a small Supabase compute tier that write
 * amplification is what burns through the Disk IO budget.
 *
 * `diffRows` compares the desired rows against what's already stored
 * and returns only the rows that are new or actually changed, plus the
 * ids that disappeared. The caller upserts the former and deletes the
 * latter, so a typical edit (tick one todo) touches one row instead of
 * hundreds.
 */
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

export interface RowDiff<R> {
  /** Rows that don't exist yet or whose compared columns changed. */
  upserts: R[];
  /** Ids of stored rows that are absent from the desired set. */
  deleteIds: string[];
}

/**
 * Normalises a column value so a freshly built insert row and a row
 * read back from Postgres compare equal when they hold the same data:
 * `undefined` and `null` collapse, `Date`s become ISO strings, and
 * object keys are sorted (jsonb doesn't preserve key order) with
 * `undefined` members dropped (JSON serialisation drops them too).
 *
 * Normalisation only ever merges values Postgres would store
 * identically, so a false "unchanged" can't hide a real edit. The
 * reverse (a false "changed") only costs one redundant UPDATE.
 */
function canonical(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] === undefined) continue;
      out[key] = canonical(obj[key]);
    }
    return out;
  }
  return value;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/**
 * @param existing   Rows currently stored (as returned by a drizzle select).
 * @param desired    Rows the caller wants stored (as built for an insert).
 * @param ignoreKeys Columns to leave out of the comparison, e.g. an
 *                   `updatedAt` the row builder stamps with `new Date()`
 *                   on every call. They're still written when the row
 *                   is upserted for another reason.
 */
export function diffRows<R extends { id: string }>(
  existing: ReadonlyArray<{ id: string } & Record<string, unknown>>,
  desired: ReadonlyArray<R>,
  ignoreKeys: ReadonlyArray<string> = [],
): RowDiff<R> {
  const existingById = new Map(existing.map((row) => [row.id, row]));
  // Last write wins on a duplicate id, matching what a sequence of
  // upserts would leave behind.
  const desiredById = new Map(desired.map((row) => [row.id, row]));
  const ignore = new Set(ignoreKeys);

  const upserts: R[] = [];
  for (const row of desiredById.values()) {
    const current = existingById.get(row.id);
    if (!current) {
      upserts.push(row);
      continue;
    }
    const changed = Object.keys(row).some(
      (key) =>
        !ignore.has(key) &&
        !sameValue((row as Record<string, unknown>)[key], current[key]),
    );
    if (changed) upserts.push(row);
  }

  const deleteIds = [...existingById.keys()].filter(
    (id) => !desiredById.has(id),
  );

  return { upserts, deleteIds };
}

/**
 * Builds the `SET` clause for `INSERT ... ON CONFLICT (id) DO UPDATE`
 * so every column the insert row carries is overwritten with the
 * incoming (`excluded`) value. `keys` are drizzle property names; they
 * get mapped to the underlying SQL column names.
 */
export function excludedSet(
  table: PgTable,
  keys: ReadonlyArray<string>,
): Record<string, SQL> {
  const columns = getTableColumns(table) as Record<string, PgColumn>;
  const set: Record<string, SQL> = {};
  for (const key of keys) {
    const column = columns[key];
    if (!column) throw new Error(`excludedSet: unknown column "${key}"`);
    set[key] = sql.raw(`excluded."${column.name}"`);
  }
  return set;
}
