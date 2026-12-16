-- ─── Move the last Upstash Redis state into Postgres ────────────────────
--
-- Two small tables replace the remaining Redis hashes, so Upstash can be
-- dropped:
--
--   share_snapshots       ← Redis hash `share-snapshots` (unfurl previews
--                           for /shared/:token, read by primary key only)
--   legacy_google_tokens  ← Redis hash `tokens` (pre-Supabase Google
--                           refresh tokens; read once at boot, then cached
--                           in memory)
--
-- Neither needs a secondary index: every read and write is by primary
-- key, and the token table is only scanned once per server start.
--
-- No data backfill: the Redis credentials were removed in the Oct 2026
-- key rotation, so production has been running these stores in memory.
-- Existing share links get a fresh preview the next time they're shared;
-- until then the share page falls back to the generic metadata.
--
-- RLS: both tables are per-user, so they get the owner-only policy (same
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
CREATE TABLE IF NOT EXISTS "legacy_google_tokens" (
	"user_id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"refresh_token" text NOT NULL,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"gmail_refresh_token" text,
	"gmail_scopes" text[],
	"gmail_updated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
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

    EXECUTE 'ALTER TABLE "legacy_google_tokens" ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "legacy_google_tokens_owner_rw" ON "legacy_google_tokens"';
    EXECUTE $policy$
      CREATE POLICY "legacy_google_tokens_owner_rw" ON "legacy_google_tokens"
        FOR ALL
        TO authenticated
        USING (auth.uid()::text = user_id)
        WITH CHECK (auth.uid()::text = user_id)
    $policy$;
  END IF;
END $$;
