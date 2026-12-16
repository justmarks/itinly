# Refresh-token encryption at rest

The API server stores OAuth refresh tokens in the Postgres
`connections` table — tokens for users who signed in through Supabase
Auth (Google or Microsoft, identity / email / calendar). (The legacy
Google `TokenStore` keeps tokens in memory only and is deleted in phase
6 of [`backend-migration-plan.md`](backend-migration-plan.md).)

The table is owner-only under RLS, so the Supabase anon key can't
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
invalidates every token encrypted under the old key, and affected users
have to reconnect (after which their rows are rewritten under the new
key). For
the scale this app targets that's an acceptable manual recovery; if
user counts grow, a multi-key (kid-tagged) rotation scheme would be the
natural next step.

## Dev / test behaviour

If `TOKEN_ENCRYPTION_KEY` is unset, tokens are stored as plaintext.
Unit tests run without a database; the integration suite
(`pnpm --filter @itinly/server test:integration`) covers the
`connections` encryption paths.
