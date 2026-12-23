-- Keep third-party OAuth tokens (the Claude connector) off PostgREST.
--
-- Tokens from Supabase's OAuth 2.1 server carry role `authenticated` plus a
-- `client_id` claim, so the owner-only policies would give a connected app
-- full read AND write on the user's rows. A RESTRICTIVE policy is ANDed with
-- every permissive one, closing that. Connected apps read through the
-- server's /mcp endpoint instead, which uses the BYPASSRLS `postgres` role.
--
-- Also enables RLS on every table: earlier migrations never did for several
-- of them (trips, connections, ...). A no-op where it's already on; where it
-- isn't, it stops anon-key access. The app never queries tables through
-- PostgREST.
--
-- Guarded on the `authenticated` role so vanilla Postgres (CI) skips it.
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY ARRAY[
    'trips',
    'segments',
    'todos',
    'places',
    'trip_history',
    'share_rules',
    'processed_emails',
    'user_settings',
    'trip_shares',
    'push_subscriptions',
    'email_scan_schedules',
    'email_scan_runs',
    'connections',
    'trip_user_calendar_syncs',
    'share_snapshots'
    ] LOOP
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_no_oauth_clients', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I AS RESTRICTIVE FOR ALL TO authenticated '
        'USING ((auth.jwt() ->> ''client_id'') IS NULL) '
        'WITH CHECK ((auth.jwt() ->> ''client_id'') IS NULL)',
        t || '_no_oauth_clients', t);
    END LOOP;
  END IF;
END $$;
