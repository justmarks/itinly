# Claude connector

A read-only [MCP](https://modelcontextprotocol.io) server at `/mcp`, so Claude
can read a user's trips. Tools: `list_trips`, `get_trip`, `get_todos`,
`get_costs`. Trips shared with the user are included, and the share's
"show costs" / "show to-dos" settings apply.

It's off until `MCP_PUBLIC_URL` is set.

## Set up

Do these in order.

1. **Check row-level security.** In the Supabase SQL editor, before migrating:

   ```sql
   select tablename, rowsecurity from pg_tables where schemaname = 'public';
   ```

   Any `false` row was readable with the public anon key. Migration 0011
   turns RLS on for every app table.
2. **Run migrations** (`cd server && pnpm db:migrate`). This must happen before
   step 4, or an OAuth token could write to the database through PostgREST.
3. **Use an asymmetric JWT signing key** (ES256 or RS256): Supabase → Project
   Settings → JWT Keys.
4. **Enable the OAuth server:** Supabase → Authentication → OAuth Server. Set
   the authorization path to `/oauth/consent`, check that the Site URL is the
   web app's origin, and turn on **Dynamic Client Registration**.
5. **Deploy** the web app and server, with `MCP_PUBLIC_URL` on the server set to
   its public address plus `/mcp`, for example `https://api.example.com/mcp`.
6. **Add it in Claude:** Customize → Connectors → add a custom connector, paste
   the same URL, then sign in and choose Allow.

## How access is limited

| Where | OAuth (connector) token | Web session token |
|---|---|---|
| `/mcp` | allowed, read-only tools | rejected |
| REST API (`/api/v1/*`) | rejected (403) | allowed |
| Supabase PostgREST | blocked by restrictive RLS | owner-only RLS |

The consent screen approves only Claude's callback URLs and loopback
addresses (`apps/web/src/lib/oauth-consent.ts`).

**Known limit:** the token is a Supabase user token, so these guards don't cover
Supabase's own Auth endpoints (`/auth/v1/*`).

## Disconnecting

Removing the connector in Claude drops Claude's copy of the token. There's no
in-app list of connected apps yet; deleting the itinly account ends all access.
