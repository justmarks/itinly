# Refresh-token encryption at rest

The API server stores OAuth refresh tokens in Postgres in two places:

- **`connections`** — tokens for users who signed in through Supabase
  Auth (Google or Microsoft, identity / email / calendar).
- **`legacy_google_tokens`** — tokens held by `TokenStore` for legacy
  (pre-Supabase) Google sessions. The server reads the whole table once
  at boot and serves lookups from memory; it is written only when a
  legacy user signs in or links Gmail. This table replaced the Upstash
  Redis `tokens` hash in Dec 2026 and goes away with phase 6 of
  [`backend-migration-plan.md`](backend-migration-plan.md).

Both tables are owner-only under RLS, so the Supabase anon key can't
read them through PostgREST. RLS doesn't protect against a leaked
database credential or backup, which is what encryption is for.

When `TOKEN_ENCRYPTION_KEY` is set, the server **AES-256-GCM-encrypts**
every refresh token before persisting it. Other fields stay plaintext
for debuggability — they aren't credentials. The stored format is
`v1:<nonce-hex>:<ciphertext-hex>:<tag-hex>`, with a versioned prefix so
we can migrate to a stronger scheme later without breaking old rows.
See `server/src/services/token-crypto.ts`.

## Generating a key

```bash
openssl rand -hex 32
```

Set the result as `TOKEN_ENCRYPTION_KEY` on the API server. The key
must decode to exactly 32 bytes (= 64 hex chars); the server fails fast
at boot if it's malformed, rather than silently disabling encryption.

## Lazy migration

Plaintext rows stay readable after you turn encryption on — the reader
detects the missing `v1:` prefix and loads them as-is. The next time
each user signs in, the rewrite goes through the encrypted path, so
existing rows migrate without a maintenance window.

## Key rotation

The current implementation supports a single active key. Rotating it
invalidates every token encrypted under the old key — `TokenStore`
logs and skips unreadable rows on boot, and affected users have to sign
in again (after which their rows are rewritten under the new key). For
the scale this app targets that's an acceptable manual recovery; if
user counts grow, a multi-key (kid-tagged) rotation scheme would be the
natural next step.

## Dev / test behaviour

If `TOKEN_ENCRYPTION_KEY` is unset, tokens are stored as plaintext.
Unit tests run without a database (in-memory stores); the integration
suite (`pnpm --filter @itinly/server test:integration`) covers the
Postgres write-through and the encryption paths.
