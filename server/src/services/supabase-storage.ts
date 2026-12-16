/**
 * Postgres-backed `StorageProvider` impl. The production backend
 * alongside `InMemoryStorage` (dev/test); both satisfy the same
 * contract test suite.
 *
 * Per-user scoping: this class is constructed with a `userId` and
 * filters every query by it, so the routing layer
 * (`resolveStorage(req)`) returns a fresh per-request instance scoped
 * to the authenticated user without changing route handlers.
 *
 * Reads use a 4-query batch strategy (one query per child table for
 * the trip set, grouped in JS). Writes wrap in a single transaction
 * so partial failure doesn't leave inconsistent state. Both choices
 * are documented inline at their call sites.
 *
 * Row-shape note: nested `Trip.days[].segments` are denormalised to a
 * flat `segments` table indexed by `(trip_id, day_date, sort_order)`.
 * Days themselves are derived from `start_date..end_date` plus the
 * trip's `day_cities` jsonb. `dayOfWeek` is computed from the date.
 */
import { eq, and, inArray, desc, asc, lt } from "drizzle-orm";
import {
  CURRENT_TRIP_SCHEMA_VERSION,
  type EmailScanRun,
  type EmailScanSchedule,
  type Place,
  type Trip,
  type TripDay,
  type TripShare,
  type TripShareRule,
  type TripUserCalendarSync,
  type Segment,
  type Todo,
  type TripHistoryEntry,
  type UserSettings,
} from "@itinly/shared";
import type { StorageProvider } from "./storage";
import type { ProcessedEmail } from "./processed-email";
import type { Db } from "../db/client";
import { diffRows, excludedSet } from "./row-diff";
import {
  trips as tripsTable,
  segments as segmentsTable,
  todos as todosTable,
  places as placesTable,
  tripHistory as historyTable,
  shareRules as shareRulesTable,
  processedEmails as processedEmailsTable,
  userSettings as settingsTable,
  emailScanSchedules as emailScanSchedulesTable,
  emailScanRuns as emailScanRunsTable,
  tripUserCalendarSyncs as tripUserCalendarSyncsTable,
} from "../db/schema";

const DEFAULT_SETTINGS: UserSettings = {
  emailScanIntervalMinutes: 1440,
  notificationsEnabled: true,
};

const DAY_OF_WEEK_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface SupabaseStorageOptions {
  db: Db;
  /** Owner of every row this instance reads or writes. */
  userId: string;
}

export class SupabaseStorage implements StorageProvider {
  private db: Db;
  private userId: string;

  constructor(opts: SupabaseStorageOptions) {
    this.db = opts.db;
    this.userId = opts.userId;
  }

  // ---- trips ----

  async listTrips(): Promise<Trip[]> {
    // Four queries total regardless of trip count: one for the trip
    // rows, one each for segments/todos/history filtered by
    // `trip_id IN (...)`. Then we group in JS. This keeps `listTrips`
    // O(1) round-trips instead of O(N) per-trip lookups, which matters
    // once a user has tens of trips and the API↔DB hop adds up.
    const tripRows = await this.db
      .select()
      .from(tripsTable)
      .where(eq(tripsTable.userId, this.userId))
      .orderBy(desc(tripsTable.startDate));

    if (tripRows.length === 0) return [];
    const ids = tripRows.map((t) => t.id);

    const [segmentRows, todoRows, placeRows, historyRows] = await Promise.all([
      this.db
        .select()
        .from(segmentsTable)
        .where(inArray(segmentsTable.tripId, ids))
        .orderBy(asc(segmentsTable.dayDate), asc(segmentsTable.sortOrder)),
      this.db
        .select()
        .from(todosTable)
        .where(inArray(todosTable.tripId, ids))
        .orderBy(asc(todosTable.sortOrder)),
      this.db
        .select()
        .from(placesTable)
        .where(inArray(placesTable.tripId, ids))
        .orderBy(asc(placesTable.sortOrder)),
      this.db
        .select()
        .from(historyTable)
        .where(inArray(historyTable.tripId, ids))
        .orderBy(asc(historyTable.ts)),
    ]);

    const segByTrip = groupBy(segmentRows, (s) => s.tripId);
    const todosByTrip = groupBy(todoRows, (t) => t.tripId);
    const placesByTrip = groupBy(placeRows, (p) => p.tripId);
    const historyByTrip = groupBy(historyRows, (h) => h.tripId);

    return tripRows.map((row) =>
      assembleTrip(row, {
        segments: segByTrip.get(row.id) ?? [],
        todos: todosByTrip.get(row.id) ?? [],
        places: placesByTrip.get(row.id) ?? [],
        history: historyByTrip.get(row.id) ?? [],
      }),
    );
  }

  async getTrip(tripId: string): Promise<Trip | null> {
    const tripRows = await this.db
      .select()
      .from(tripsTable)
      .where(
        and(eq(tripsTable.id, tripId), eq(tripsTable.userId, this.userId)),
      );

    if (tripRows.length === 0) return null;

    const [segmentRows, todoRows, placeRows, historyRows] = await Promise.all([
      this.db
        .select()
        .from(segmentsTable)
        .where(eq(segmentsTable.tripId, tripId))
        .orderBy(asc(segmentsTable.dayDate), asc(segmentsTable.sortOrder)),
      this.db
        .select()
        .from(todosTable)
        .where(eq(todosTable.tripId, tripId))
        .orderBy(asc(todosTable.sortOrder)),
      this.db
        .select()
        .from(placesTable)
        .where(eq(placesTable.tripId, tripId))
        .orderBy(asc(placesTable.sortOrder)),
      this.db
        .select()
        .from(historyTable)
        .where(eq(historyTable.tripId, tripId))
        .orderBy(asc(historyTable.ts)),
    ]);

    return assembleTrip(tripRows[0], {
      segments: segmentRows,
      todos: todoRows,
      places: placeRows,
      history: historyRows,
    });
  }

  async saveTrip(trip: Trip): Promise<void> {
    // Day-city extraction: pull non-empty cities off the in-memory
    // `Trip.days` shape into the `day_cities` jsonb. On read, missing
    // dates fall back to "" so older callers that read `day.city`
    // without `??` don't get surprised.
    const dayCities: Record<string, string> = {};
    for (const day of trip.days) {
      if (day.city) dayCities[day.date] = day.city;
    }
    const updatedAt = new Date(trip.updatedAt);
    const createdAt = new Date(trip.createdAt);

    // Single transaction so either every child table is consistent
    // with the parent row or nothing changes. Child tables are synced
    // with a per-row diff (see `syncTripChildRows`) rather than
    // delete-all + re-insert-all: a todo tick or segment edit used to
    // rewrite every segment / todo / place / history row on the trip,
    // which was the bulk of this app's Postgres write volume.
    await this.db.transaction(async (tx) => {
      // calendarId / calendarEventId moved to `trip_user_calendar_syncs`
      // in migration 0007. We stop writing the legacy columns here so
      // a future Drizzle migration can drop them safely. On UPDATE the
      // existing column value is preserved (set: { ... } leaves it
      // out); on INSERT the new row picks up the table default (null).
      await tx
        .insert(tripsTable)
        .values({
          id: trip.id,
          userId: this.userId,
          title: trip.title,
          startDate: trip.startDate,
          endDate: trip.endDate,
          status: trip.status,
          coverLocation: trip.coverLocation ?? null,
          schemaVersion: trip.schemaVersion ?? CURRENT_TRIP_SCHEMA_VERSION,
          dayCities,
          shares: trip.shares ?? [],
          createdAt,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: tripsTable.id,
          set: {
            title: trip.title,
            startDate: trip.startDate,
            endDate: trip.endDate,
            status: trip.status,
            coverLocation: trip.coverLocation ?? null,
            schemaVersion: trip.schemaVersion ?? CURRENT_TRIP_SCHEMA_VERSION,
            dayCities,
            shares: trip.shares ?? [],
            updatedAt,
          },
        });

      const now = new Date();
      // `places` is required on the current Trip type, but defensive `??`
      // here protects against legacy callers that round-trip a Trip
      // through `JSON.parse(JSON.stringify(...))` against a pre-v3 fixture
      // (which the read path would also migrate before handing back).
      await syncTripChildRows(tx, segmentsTable, trip.id, trip.days.flatMap((day) =>
        day.segments.map((seg) => segmentToRow(seg, day.date, trip.id)),
      ));
      await syncTripChildRows(
        tx,
        todosTable,
        trip.id,
        trip.todos.map((t) => ({ ...todoToRow(t, trip.id), updatedAt: now })),
        ["updatedAt"],
      );
      await syncTripChildRows(
        tx,
        placesTable,
        trip.id,
        (trip.places ?? []).map((p) => placeToRow(p, trip.id, this.userId)),
        ["updatedAt"],
      );
      await syncTripChildRows(
        tx,
        historyTable,
        trip.id,
        trip.history.map((h) => historyToRow(h, trip.id)),
      );
    });
  }

  async deleteTrip(tripId: string): Promise<boolean> {
    const result = await this.db
      .delete(tripsTable)
      .where(
        and(eq(tripsTable.id, tripId), eq(tripsTable.userId, this.userId)),
      )
      .returning({ id: tripsTable.id });
    return result.length > 0;
  }

  // ---- settings ----

  async getSettings(): Promise<UserSettings> {
    const rows = await this.db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.userId, this.userId));
    if (rows.length === 0) return { ...DEFAULT_SETTINGS };
    const row = rows[0];
    return {
      gmailLabelFilter: row.gmailLabelFilter ?? undefined,
      emailScanIntervalMinutes: row.emailScanIntervalMinutes,
      notificationsEnabled: row.notificationsEnabled,
    };
  }

  async saveSettings(settings: UserSettings): Promise<void> {
    const now = new Date();
    await this.db
      .insert(settingsTable)
      .values({
        userId: this.userId,
        gmailLabelFilter: settings.gmailLabelFilter ?? null,
        emailScanIntervalMinutes: settings.emailScanIntervalMinutes,
        notificationsEnabled: settings.notificationsEnabled,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: settingsTable.userId,
        set: {
          gmailLabelFilter: settings.gmailLabelFilter ?? null,
          emailScanIntervalMinutes: settings.emailScanIntervalMinutes,
          notificationsEnabled: settings.notificationsEnabled,
          updatedAt: now,
        },
      });
  }

  // ---- processed emails ----

  async getProcessedEmails(): Promise<ProcessedEmail[]> {
    const rows = await this.db
      .select()
      .from(processedEmailsTable)
      .where(eq(processedEmailsTable.userId, this.userId))
      .orderBy(asc(processedEmailsTable.createdAt));

    return rows.map((row) => ({
      gmailMessageId: row.messageId,
      gmailThreadId: row.threadId ?? undefined,
      subject: row.subject ?? undefined,
      fromAddress: row.fromAddress ?? undefined,
      receivedAt: row.receivedAt?.toISOString(),
      parsedType: row.parsedType ?? undefined,
      segmentId: row.segmentId ?? undefined,
      tripId: row.tripId ?? undefined,
      parseStatus: row.parseStatus as ProcessedEmail["parseStatus"],
      rawParseResult: row.parsedResult ?? undefined,
      provider: (row.provider as "google" | "microsoft") ?? undefined,
      accountEmail: row.accountEmail || undefined,
      parseError: row.parseError ?? undefined,
      rawEmail:
        (row.raw as ProcessedEmail["rawEmail"]) ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async saveProcessedEmails(emails: ProcessedEmail[]): Promise<void> {
    // Replace-all semantics (rows missing from `emails` are removed),
    // written as a per-row diff: every scan / apply / dismiss used to
    // delete and re-insert the user's entire processed-email history,
    // jsonb payloads included. Now only new, changed, or removed rows
    // are written.
    // `raw` (jsonb) + `parse_error` (text) carry the email snapshot +
    // failure reason for parse failures — populated by the scan routes
    // and surfaced via the `/emails/failures` debug endpoint.
    const desired = emails.map((e) => ({
      // gmailMessageId is unique per (user, provider, account) for
      // gmail today; the unique constraint enforces it. We use it
      // directly as the row id so reparse / lookup-by-message
      // stays straightforward.
      id: e.gmailMessageId,
      userId: this.userId,
      // `provider` defaults to "google" at the column level, but
      // we explicitly pass it so Microsoft scans get the right
      // tag. `accountEmail` defaults to "" so legacy callers
      // that don't carry it through still satisfy the NOT NULL
      // column constraint.
      provider: e.provider ?? "google",
      accountEmail: e.accountEmail ?? "",
      messageId: e.gmailMessageId,
      threadId: e.gmailThreadId ?? null,
      subject: e.subject ?? null,
      fromAddress: e.fromAddress ?? null,
      receivedAt: e.receivedAt ? new Date(e.receivedAt) : null,
      parsedType: e.parsedType ?? null,
      segmentId: e.segmentId ?? null,
      tripId: e.tripId ?? null,
      parseStatus: e.parseStatus,
      parseError: e.parseError ?? null,
      parsedResult: (e.rawParseResult ?? null) as unknown,
      raw: (e.rawEmail ?? null) as unknown,
      createdAt: new Date(e.createdAt),
    }));

    await this.db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(processedEmailsTable)
        .where(eq(processedEmailsTable.userId, this.userId));
      const { upserts, deleteIds } = diffRows(existing, desired);

      if (deleteIds.length > 0) {
        await tx
          .delete(processedEmailsTable)
          .where(
            and(
              eq(processedEmailsTable.userId, this.userId),
              inArray(processedEmailsTable.id, deleteIds),
            ),
          );
      }
      if (upserts.length > 0) {
        await tx
          .insert(processedEmailsTable)
          .values(upserts)
          .onConflictDoUpdate({
            target: processedEmailsTable.id,
            set: excludedSet(
              processedEmailsTable,
              Object.keys(upserts[0]).filter((k) => k !== "id"),
            ),
          });
      }
    });
  }

  // ---- share rules ----

  async listShareRules(): Promise<TripShareRule[]> {
    const rows = await this.db
      .select()
      .from(shareRulesTable)
      .where(eq(shareRulesTable.ownerUserId, this.userId))
      .orderBy(asc(shareRulesTable.createdAt));
    return rows.map(shareRuleFromRow);
  }

  async getShareRule(ruleId: string): Promise<TripShareRule | null> {
    const rows = await this.db
      .select()
      .from(shareRulesTable)
      .where(
        and(
          eq(shareRulesTable.id, ruleId),
          eq(shareRulesTable.ownerUserId, this.userId),
        ),
      );
    return rows.length === 0 ? null : shareRuleFromRow(rows[0]);
  }

  async saveShareRule(rule: TripShareRule): Promise<void> {
    const createdAt = new Date(rule.createdAt);
    const updatedAt = new Date(rule.updatedAt);
    await this.db
      .insert(shareRulesTable)
      .values({
        id: rule.id,
        ownerUserId: this.userId,
        ownerEmail: rule.ownerEmail ?? null,
        sharedWithEmail: rule.sharedWithEmail,
        permission: rule.permission,
        showCosts: rule.showCosts,
        showTodos: rule.showTodos,
        createdAt,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: shareRulesTable.id,
        set: {
          ownerEmail: rule.ownerEmail ?? null,
          sharedWithEmail: rule.sharedWithEmail,
          permission: rule.permission,
          showCosts: rule.showCosts,
          showTodos: rule.showTodos,
          updatedAt,
        },
      });
  }

  async deleteShareRule(ruleId: string): Promise<boolean> {
    const result = await this.db
      .delete(shareRulesTable)
      .where(
        and(
          eq(shareRulesTable.id, ruleId),
          eq(shareRulesTable.ownerUserId, this.userId),
        ),
      )
      .returning({ id: shareRulesTable.id });
    return result.length > 0;
  }

  async listEmailScanSchedules(): Promise<EmailScanSchedule[]> {
    const rows = await this.db
      .select()
      .from(emailScanSchedulesTable)
      .where(eq(emailScanSchedulesTable.userId, this.userId))
      .orderBy(asc(emailScanSchedulesTable.createdAt));
    return rows.map(scheduleFromRow);
  }

  async getEmailScanSchedule(id: string): Promise<EmailScanSchedule | null> {
    const rows = await this.db
      .select()
      .from(emailScanSchedulesTable)
      .where(
        and(
          eq(emailScanSchedulesTable.id, id),
          eq(emailScanSchedulesTable.userId, this.userId),
        ),
      )
      .limit(1);
    return rows[0] ? scheduleFromRow(rows[0]) : null;
  }

  async saveEmailScanSchedule(schedule: EmailScanSchedule): Promise<void> {
    // Defence in depth: the route layer scopes storage by req.userId, but
    // reject a mismatch loudly so a future bug can't smuggle in a row owned
    // by someone else.
    if (schedule.userId !== this.userId) {
      throw new Error(
        `SupabaseStorage.saveEmailScanSchedule: userId mismatch (got ${schedule.userId}, scoped to ${this.userId})`,
      );
    }
    const row = scheduleToRow(schedule);
    await this.db
      .insert(emailScanSchedulesTable)
      .values(row)
      .onConflictDoUpdate({
        target: emailScanSchedulesTable.id,
        set: {
          provider: row.provider,
          labelFilter: row.labelFilter,
          labelName: row.labelName,
          includeSublabels: row.includeSublabels,
          frequency: row.frequency,
          enabled: row.enabled,
          timeOfDay: row.timeOfDay,
          dayOfWeek: row.dayOfWeek,
          lastRunAt: row.lastRunAt,
          nextRunAt: row.nextRunAt,
          updatedAt: row.updatedAt,
        },
      });
  }

  async deleteEmailScanSchedule(id: string): Promise<boolean> {
    // Cascade FK on email_scan_runs takes care of the run history.
    const result = await this.db
      .delete(emailScanSchedulesTable)
      .where(
        and(
          eq(emailScanSchedulesTable.id, id),
          eq(emailScanSchedulesTable.userId, this.userId),
        ),
      )
      .returning({ id: emailScanSchedulesTable.id });
    return result.length > 0;
  }

  async listEmailScanRuns(scheduleId: string): Promise<EmailScanRun[]> {
    // Filter by user_id as well as schedule_id so a stale id from another
    // user's schedule can never leak runs across accounts.
    const rows = await this.db
      .select()
      .from(emailScanRunsTable)
      .where(
        and(
          eq(emailScanRunsTable.scheduleId, scheduleId),
          eq(emailScanRunsTable.userId, this.userId),
        ),
      )
      .orderBy(desc(emailScanRunsTable.startedAt))
      .limit(50);
    return rows.map(runFromRow);
  }

  async saveEmailScanRun(run: EmailScanRun): Promise<void> {
    if (run.userId !== this.userId) {
      throw new Error(
        `SupabaseStorage.saveEmailScanRun: userId mismatch (got ${run.userId}, scoped to ${this.userId})`,
      );
    }
    const row = runToRow(run);
    await this.db
      .insert(emailScanRunsTable)
      .values(row)
      .onConflictDoUpdate({
        target: emailScanRunsTable.id,
        set: {
          finishedAt: row.finishedAt,
          status: row.status,
          scannedCount: row.scannedCount,
          newCount: row.newCount,
          errorMessage: row.errorMessage,
        },
      });
    // Prune to the most recent 50 entries per schedule. Postgres doesn't
    // have a slick "delete oldest beyond N" so we read the cutoff
    // timestamp and delete anything older. Cheap because the schedule_id
    // index is small.
    const recent = await this.db
      .select({ startedAt: emailScanRunsTable.startedAt })
      .from(emailScanRunsTable)
      .where(eq(emailScanRunsTable.scheduleId, run.scheduleId))
      .orderBy(desc(emailScanRunsTable.startedAt))
      .limit(50);
    if (recent.length >= 50) {
      // Cutoff is the oldest row we want to keep — anything strictly
      // older gets dropped. Pruning is best-effort: failure here just
      // leaves a few stale rows, which is harmless given the 50-row
      // cap on reads (`listEmailScanRuns` uses `.limit(50)`).
      const cutoff = recent[recent.length - 1].startedAt;
      await this.db
        .delete(emailScanRunsTable)
        .where(
          and(
            eq(emailScanRunsTable.scheduleId, run.scheduleId),
            lt(emailScanRunsTable.startedAt, cutoff),
          ),
        )
        .catch(() => undefined);
    }
  }

  // ---- per-user calendar sync ----

  async getTripUserCalendarSync(
    tripId: string,
    userId: string,
  ): Promise<TripUserCalendarSync | null> {
    const rows = await this.db
      .select()
      .from(tripUserCalendarSyncsTable)
      .where(
        and(
          eq(tripUserCalendarSyncsTable.tripId, tripId),
          eq(tripUserCalendarSyncsTable.userId, userId),
        ),
      )
      .limit(1);
    if (rows.length === 0) return null;
    return calendarSyncFromRow(rows[0]);
  }

  async saveTripUserCalendarSync(
    state: TripUserCalendarSync,
  ): Promise<void> {
    // Same defence-in-depth pattern as elsewhere — `this.userId`
    // belongs to the requester; we refuse to write a row attributed
    // to anyone else.
    if (state.userId !== this.userId) {
      throw new Error(
        `SupabaseStorage.saveTripUserCalendarSync: userId mismatch (got ${state.userId}, scoped to ${this.userId})`,
      );
    }
    const row = calendarSyncToRow(state);
    await this.db
      .insert(tripUserCalendarSyncsTable)
      .values(row)
      .onConflictDoUpdate({
        target: [
          tripUserCalendarSyncsTable.tripId,
          tripUserCalendarSyncsTable.userId,
        ],
        set: {
          calendarId: row.calendarId,
          segmentEventMap: row.segmentEventMap,
          updatedAt: row.updatedAt,
        },
      });
  }

  async deleteTripUserCalendarSync(
    tripId: string,
    userId: string,
  ): Promise<void> {
    if (userId !== this.userId) {
      throw new Error(
        `SupabaseStorage.deleteTripUserCalendarSync: userId mismatch (got ${userId}, scoped to ${this.userId})`,
      );
    }
    await this.db
      .delete(tripUserCalendarSyncsTable)
      .where(
        and(
          eq(tripUserCalendarSyncsTable.tripId, tripId),
          eq(tripUserCalendarSyncsTable.userId, userId),
        ),
      );
  }

  async listTripUserCalendarSyncsForUser(
    userId: string,
  ): Promise<TripUserCalendarSync[]> {
    const rows = await this.db
      .select()
      .from(tripUserCalendarSyncsTable)
      .where(eq(tripUserCalendarSyncsTable.userId, userId));
    return rows.map(calendarSyncFromRow);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    // Defence in depth: the route already constructs storage scoped to
    // `req.userId`, but reject a mismatch loudly so a future bug can't
    // turn the account-deletion endpoint into a cross-user wipe.
    if (userId !== this.userId) {
      throw new Error(
        `SupabaseStorage.deleteAllForUser: userId mismatch (got ${userId}, scoped to ${this.userId})`,
      );
    }
    // One transaction so partial failure can't leave a half-wiped
    // account behind. Deleting `trips` rows cascades to `segments`,
    // `todos`, `trip_history`, and `trip_shares` via FK
    // `onDelete: "cascade"`. `processed_emails.trip_id` is
    // `onDelete: "set null"`, but we delete the user's processed-emails
    // rows directly below so the cascade behaviour doesn't matter.
    await this.db.transaction(async (tx) => {
      await tx
        .delete(tripsTable)
        .where(eq(tripsTable.userId, this.userId));
      await tx
        .delete(shareRulesTable)
        .where(eq(shareRulesTable.ownerUserId, this.userId));
      await tx
        .delete(processedEmailsTable)
        .where(eq(processedEmailsTable.userId, this.userId));
      // email_scan_runs cascades via FK when its parent schedule is
      // dropped, so we only need to delete the schedules row.
      await tx
        .delete(emailScanSchedulesTable)
        .where(eq(emailScanSchedulesTable.userId, this.userId));
      // trip_user_calendar_syncs has FK to trips with ON DELETE
      // CASCADE, so deleting this user's trips already drops THEIR
      // sync rows. But sync rows where the requester is a RECIPIENT
      // (their userId on a someone-else-owned trip) aren't covered
      // by that cascade — clean them up explicitly.
      await tx
        .delete(tripUserCalendarSyncsTable)
        .where(eq(tripUserCalendarSyncsTable.userId, this.userId));
      await tx
        .delete(settingsTable)
        .where(eq(settingsTable.userId, this.userId));
    });
  }
}

// ---- email-scan schedule row ↔ domain conversion ----

type EmailScanScheduleRow = typeof emailScanSchedulesTable.$inferSelect;
type EmailScanScheduleInsert = typeof emailScanSchedulesTable.$inferInsert;
type EmailScanRunRow = typeof emailScanRunsTable.$inferSelect;
type EmailScanRunInsert = typeof emailScanRunsTable.$inferInsert;
type TripUserCalendarSyncRow = typeof tripUserCalendarSyncsTable.$inferSelect;
type TripUserCalendarSyncInsert = typeof tripUserCalendarSyncsTable.$inferInsert;

function calendarSyncFromRow(row: TripUserCalendarSyncRow): TripUserCalendarSync {
  return {
    id: row.id,
    tripId: row.tripId,
    userId: row.userId,
    calendarId: row.calendarId,
    segmentEventMap: row.segmentEventMap,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function calendarSyncToRow(s: TripUserCalendarSync): TripUserCalendarSyncInsert {
  return {
    id: s.id,
    tripId: s.tripId,
    userId: s.userId,
    calendarId: s.calendarId,
    segmentEventMap: s.segmentEventMap,
    createdAt: new Date(s.createdAt),
    updatedAt: new Date(s.updatedAt),
  };
}

function scheduleFromRow(row: EmailScanScheduleRow): EmailScanSchedule {
  return {
    id: row.id,
    userId: row.userId,
    provider: row.provider as EmailScanSchedule["provider"],
    labelFilter: row.labelFilter ?? undefined,
    labelName: row.labelName ?? undefined,
    includeSublabels: row.includeSublabels,
    frequency: row.frequency as EmailScanSchedule["frequency"],
    enabled: row.enabled,
    timeOfDay: row.timeOfDay ?? undefined,
    dayOfWeek: row.dayOfWeek ?? undefined,
    lastRunAt: row.lastRunAt?.toISOString(),
    nextRunAt: row.nextRunAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function scheduleToRow(s: EmailScanSchedule): EmailScanScheduleInsert {
  return {
    id: s.id,
    userId: s.userId,
    provider: s.provider,
    labelFilter: s.labelFilter ?? null,
    labelName: s.labelName ?? null,
    includeSublabels: s.includeSublabels ?? false,
    frequency: s.frequency,
    enabled: s.enabled,
    timeOfDay: s.timeOfDay ?? null,
    dayOfWeek: s.dayOfWeek ?? null,
    lastRunAt: s.lastRunAt ? new Date(s.lastRunAt) : null,
    nextRunAt: new Date(s.nextRunAt),
    createdAt: new Date(s.createdAt),
    updatedAt: new Date(s.updatedAt),
  };
}

function runFromRow(row: EmailScanRunRow): EmailScanRun {
  return {
    id: row.id,
    scheduleId: row.scheduleId,
    userId: row.userId,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString(),
    status: row.status as EmailScanRun["status"],
    scannedCount: row.scannedCount,
    newCount: row.newCount,
    errorMessage: row.errorMessage ?? undefined,
  };
}

function runToRow(r: EmailScanRun): EmailScanRunInsert {
  return {
    id: r.id,
    scheduleId: r.scheduleId,
    userId: r.userId,
    startedAt: new Date(r.startedAt),
    finishedAt: r.finishedAt ? new Date(r.finishedAt) : null,
    status: r.status,
    scannedCount: r.scannedCount,
    newCount: r.newCount,
    errorMessage: r.errorMessage ?? null,
  };
}

// ---- row ↔ domain conversion ----

type TripRow = typeof tripsTable.$inferSelect;
type SegmentRow = typeof segmentsTable.$inferSelect;
type TodoRow = typeof todosTable.$inferSelect;
type PlaceRow = typeof placesTable.$inferSelect;
type HistoryRow = typeof historyTable.$inferSelect;
type ShareRuleRow = typeof shareRulesTable.$inferSelect;

function assembleTrip(
  row: TripRow,
  children: {
    segments: SegmentRow[];
    todos: TodoRow[];
    places: PlaceRow[];
    history: HistoryRow[];
  },
): Trip {
  const dayCities = (row.dayCities ?? {}) as Record<string, string>;
  const segmentsByDay = groupBy(children.segments, (s) => s.dayDate);

  const days: TripDay[] = enumerateDays(row.startDate, row.endDate).map(
    (date) => ({
      date,
      dayOfWeek: dayOfWeek(date),
      city: dayCities[date] ?? "",
      segments: (segmentsByDay.get(date) ?? []).map(segmentFromRow),
    }),
  );

  return {
    id: row.id,
    title: row.title,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status as Trip["status"],
    days,
    todos: children.todos.map(todoFromRow),
    places: children.places.map(placeFromRow),
    shares: ((row.shares as TripShare[] | null) ?? []) as TripShare[],
    history: children.history.map(historyFromRow),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    // `calendarId` deliberately omitted — the per-(trip, user) sync
    // state lives in `trip_user_calendar_syncs`. The legacy column on
    // `trips` was backfilled by migration 0007 and is no longer
    // authoritative; reads come from the new table via a separate
    // API endpoint.
    ...(row.coverLocation ? { coverLocation: row.coverLocation } : {}),
    schemaVersion: row.schemaVersion,
  };
}

function segmentFromRow(row: SegmentRow): Segment {
  const data = (row.data ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    type: row.type as Segment["type"],
    title: row.title,
    startTime: row.startTime ?? undefined,
    endTime: row.endTime ?? undefined,
    endDate: row.endDate ?? undefined,
    city: row.city ?? undefined,
    source: row.source as Segment["source"],
    sourceEmailId: row.sourceEmailId ?? undefined,
    needsReview: row.needsReview,
    sortOrder: row.sortOrder,
    // `calendarEventId` deliberately omitted — it moved into
    // `trip_user_calendar_syncs.segment_event_map` so each user has
    // their own event id for the same segment. Reads come via a
    // dedicated calendar-sync endpoint.
    //
    // Variant-specific fields live in `data` jsonb. Object-spread is
    // last-wins, so any of the typed-column keys above would lose to
    // a stale `data` entry — `segmentToRow` guarantees that doesn't
    // happen by destructuring those keys out of `seg` before writing,
    // so `data` only ever contains variant-specific keys. Don't widen
    // the writer without revisiting this assumption.
    ...(data as Partial<Segment>),
  };
}

function segmentToRow(
  seg: Segment,
  dayDate: string,
  tripId: string,
): typeof segmentsTable.$inferInsert {
  // Carved out of the segment: scalars handled by typed columns,
  // everything else goes into `data`. Keeps the column list short and
  // future variant additions zero-migration.
  // `calendarEventId` is destructured out so it doesn't leak into the
  // `data` jsonb. The dedicated column on `segments` is a legacy
  // single-user field — new writes don't set it; per-user state lives
  // in `trip_user_calendar_syncs.segment_event_map`.
  const {
    id,
    type,
    title,
    startTime,
    endTime,
    endDate,
    city,
    source,
    sourceEmailId,
    needsReview,
    sortOrder,
    calendarEventId: _legacyCalendarEventId,
    ...data
  } = seg;
  void _legacyCalendarEventId;
  return {
    id,
    tripId,
    dayDate,
    sortOrder,
    type,
    title,
    startTime: startTime ?? null,
    endTime: endTime ?? null,
    endDate: endDate ?? null,
    city: city ?? null,
    source,
    sourceEmailId: sourceEmailId ?? null,
    needsReview,
    // calendarEventId column intentionally omitted (legacy; migrated
    // out by 0007).
    data: data as Record<string, unknown>,
  };
}

function todoFromRow(row: TodoRow): Todo {
  return {
    id: row.id,
    text: row.text,
    isCompleted: row.isCompleted,
    category: (row.category ?? undefined) as Todo["category"],
    details: row.details ?? undefined,
    sortOrder: row.sortOrder,
  };
}

function todoToRow(
  todo: Todo,
  tripId: string,
): typeof todosTable.$inferInsert {
  return {
    id: todo.id,
    tripId,
    text: todo.text,
    isCompleted: todo.isCompleted,
    category: todo.category ?? null,
    details: todo.details ?? null,
    sortOrder: todo.sortOrder,
  };
}

function placeFromRow(row: PlaceRow): Place {
  return {
    id: row.id,
    name: row.name ?? undefined,
    address: row.address ?? undefined,
    url: row.url ?? undefined,
    city: row.city ?? undefined,
    notes: row.notes ?? undefined,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

function placeToRow(
  place: Place,
  tripId: string,
  userId: string,
): typeof placesTable.$inferInsert {
  return {
    id: place.id,
    tripId,
    userId,
    name: place.name ?? null,
    address: place.address ?? null,
    url: place.url ?? null,
    city: place.city ?? null,
    notes: place.notes ?? null,
    sortOrder: place.sortOrder,
    createdAt: new Date(place.createdAt),
    updatedAt: new Date(),
  };
}

function historyFromRow(row: HistoryRow): TripHistoryEntry {
  return {
    id: row.id,
    timestamp: row.ts.toISOString(),
    actor: { email: row.actorEmail, name: row.actorName ?? undefined },
    kind: row.kind as TripHistoryEntry["kind"],
    summary: row.summary,
    details: row.details ?? undefined,
    entityId: row.entityId ?? undefined,
  };
}

function historyToRow(
  entry: TripHistoryEntry,
  tripId: string,
): typeof historyTable.$inferInsert {
  return {
    id: entry.id,
    tripId,
    ts: new Date(entry.timestamp),
    actorEmail: entry.actor.email,
    actorName: entry.actor.name ?? null,
    kind: entry.kind,
    summary: entry.summary,
    details: entry.details ?? null,
    entityId: entry.entityId ?? null,
  };
}

function shareRuleFromRow(row: ShareRuleRow): TripShareRule {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    ownerEmail: row.ownerEmail ?? undefined,
    sharedWithEmail: row.sharedWithEmail,
    permission: row.permission as TripShareRule["permission"],
    showCosts: row.showCosts,
    showTodos: row.showTodos,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ---- helpers ----

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type TripChildTable =
  | typeof segmentsTable
  | typeof todosTable
  | typeof placesTable
  | typeof historyTable;

/**
 * Brings one child table's rows for `tripId` in line with `desired`:
 * deletes rows that are gone, upserts rows that are new or changed,
 * and leaves untouched rows alone (no write, no WAL, no dead tuple).
 */
async function syncTripChildRows(
  tx: Tx,
  table: TripChildTable,
  tripId: string,
  desired: Array<{ id: string } & Record<string, unknown>>,
  ignoreKeys: string[] = [],
): Promise<void> {
  const existing = (await tx
    .select()
    .from(table)
    .where(eq(table.tripId, tripId))) as Array<
    { id: string } & Record<string, unknown>
  >;
  const { upserts, deleteIds } = diffRows(existing, desired, ignoreKeys);

  if (deleteIds.length > 0) {
    await tx
      .delete(table)
      .where(and(eq(table.tripId, tripId), inArray(table.id, deleteIds)));
  }
  if (upserts.length > 0) {
    await tx
      .insert(table)
      // The row builders produce valid inserts for their own table;
      // the union type is too wide for drizzle to check that here.
      .values(upserts as never)
      .onConflictDoUpdate({
        target: table.id,
        set: excludedSet(
          table,
          Object.keys(upserts[0]).filter((k) => k !== "id"),
        ),
      });
  }
}

function groupBy<T, K extends string | number>(
  items: T[],
  key: (item: T) => K,
): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const arr = out.get(k);
    if (arr) arr.push(item);
    else out.set(k, [item]);
  }
  return out;
}

function enumerateDays(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const start = new Date(startDate + "T00:00:00Z");
  const end = new Date(endDate + "T00:00:00Z");
  const cursor = new Date(start);
  while (cursor.getTime() <= end.getTime()) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

function dayOfWeek(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return DAY_OF_WEEK_LABELS[d.getUTCDay()];
}
