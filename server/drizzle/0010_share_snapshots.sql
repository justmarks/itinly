-- ─── Move share-link previews from Upstash Redis into Postgres ──────────
--
-- `share_snapshots` replaces the Redis hash `share-snapshots`: the title
-- and date range shown in the unfurl card for /shared/:token. It was the
-- last Redis state worth keeping (the legacy Google TokenStore goes away
-- with phase 6 and is now in-memory only), so Upstash can be dropped.
--
-- No secondary index: every read and write is by primary key.
--
-- No data backfill: the Redis credentials were removed in the Oct 2026
-- key rotation, so production has been running these stores in memory.
-- Existing share links get a fresh preview the next time they're shared;
-- until then the share page falls back to the generic metadata.
--
-- RLS: per-user table, so it gets the owner-only policy (same
-- guarded pattern as 0004_email_scan_rls.sql) to keep them off the anon
-- PostgREST surface. The server's role bypasses RLS.

CREATE TABLE IF NOT EXISTS "share_snapshots" (
	"share_token" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"title" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"day_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'ALTER TABLE "share_snapshots" ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "share_snapshots_owner_rw" ON "share_snapshots"';
    EXECUTE $policy$
      CREATE POLICY "share_snapshots_owner_rw" ON "share_snapshots"
        FOR ALL
        TO authenticated
        USING (auth.uid()::text = owner_user_id)
        WITH CHECK (auth.uid()::text = owner_user_id)
    $policy$;
  END IF;
END $$;
