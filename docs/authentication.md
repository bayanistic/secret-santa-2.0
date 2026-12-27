# Authentication contract

This document defines the first backend authentication slice. It does not create database policies or deploy functions.

## Trust boundaries

- The Mini App sends the exact raw `Telegram.WebApp.initData` string. It must not send `initDataUnsafe` as proof of identity.
- `telegram-auth` validates the Telegram Web App HMAC signature and freshness before using the Telegram user ID.
- After validation, the function finds or creates the corresponding `public.users` row and issues the application's own JWT.
- Subsequent Edge Functions validate this JWT independently. A decoded JWT without a valid RS256 signature is never trusted.
- Database access from Edge Functions uses the server-side Supabase service-role credential. It is never returned to, or bundled into, the Mini App.
- The service role bypasses RLS. Every server operation must therefore perform explicit user, membership, and role authorization checks.

## JWT profile

| Claim | Required value |
|---|---|
| `alg` | `RS256` |
| `iss` | `secret-santa-api` |
| `aud` | `secret-santa` |
| `sub` | UUID from `public.users.id` |
| `iat` | Issued-at Unix timestamp |
| `exp` | Expiration, 24 hours after issue |
| `jti` | Cryptographically random unique token ID |
| `telegram_id` | Verified Telegram numeric user ID |

The private RSA key is used only by the authentication service to sign tokens. Other functions need only the public key to verify them. The accepted algorithm is pinned to RS256; the verifier must reject algorithm substitution, invalid signatures, wrong issuer/audience, expired tokens, malformed subjects, and missing required claims.

The 24-hour lifetime is the initial policy. A revocation/session-version mechanism is not implemented by this contract and must not be implied by the presence of `jti` alone.

## Telegram initData validation

1. Reject missing, malformed, or oversized input.
2. Parse the query string and require `hash`, `auth_date`, and `user`.
3. Build Telegram's data-check string from all fields except `hash`, sorted by key and joined with newline characters.
4. Derive the Web App secret using HMAC-SHA-256 with key `WebAppData` and message equal to the bot token; calculate the expected HMAC over the data-check string.
5. Compare the expected hash to the supplied hash using a constant-time comparison.
6. Reject stale `auth_date` values older than 10 minutes and timestamps more than 30 seconds in the future.
7. Only after successful verification, parse and validate the Telegram user object.

Never log the raw initData, bot token, computed HMAC, JWT, or private key.

## Initial Edge Function layout

```text
supabase/
  functions/
    _shared/
      config.ts
      http.ts
      telegram-init-data.ts
      jwt.ts
      supabase-admin.ts
    telegram-auth/
      index.ts
```

Shared modules are internal implementation details, not independently deployed endpoints. Additional business functions will reuse the JWT verification helper.

## Environment secrets

Required server-side values:

- `TELEGRAM_BOT_TOKEN`
- `JWT_PRIVATE_KEY_B64`
- `JWT_PUBLIC_KEY_B64`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

`JWT_PRIVATE_KEY_B64` and `JWT_PUBLIC_KEY_B64` contain base64-encoded PEM material. Read them only through the Edge Function environment. Do not put their values in Git, logs, browser configuration, or client responses.

The Mini App's allowed origin must be configured explicitly before enabling browser CORS. Do not use wildcard origins with credentialed requests.

## telegram-auth HTTP contract

- Method: `POST`
- Content type: `application/json`
- Request body: `{ "initData": "<raw Telegram.WebApp.initData>" }`
- Success: `200` with `{ "access_token": "...", "token_type": "Bearer", "expires_in": 86400, "user": { "id": "<UUID>", "telegram_id": 123, "first_name": "...", "last_name": null, "username": null } }`
- Invalid/missing Telegram data: `401` with a generic error.
- Invalid request shape: `400`.
- Unsupported method: `405`.
- Unexpected server failure: generic `500`; internal details are logged only in sanitized form.

Do not return the bot token, service-role key, signing key, raw initData, or internal stack traces.

## User upsert rules

- The verified Telegram numeric ID is the stable external identity.
- Look up `public.users` by `telegram_id`.
- Create the row if absent; otherwise update Telegram profile fields and `updated_at`.
- The database-generated UUID becomes JWT `sub`.
- Never accept a client-supplied user UUID or Telegram ID as the authenticated identity.

## Operational safeguards

- Apply request-size limits and rate limiting to the public authentication endpoint.
- Return generic authentication failures so callers cannot distinguish signature, age, or user parsing failures.
- Use HTTPS only.
- Add structured logs with request correlation IDs, but never include credentials or personal initData payloads.
- Keep the signing private key confined to the Edge Function environment.
