# Lead Intake API — code sample

A small, dependency-free TypeScript API by **Ahkamul Hoque Abir**
([portfolio](https://ahkamul-hoque-abir.pages.dev/)).

It exists to be read. My production projects' code is private (client work),
so this sample shows how I structure an API: validation at the edge,
rate limiting, one consistent error shape, and tests that run anywhere.

## Run it

Requires Node.js ≥ 22.6 (uses built-in TypeScript type-stripping and the
built-in test runner — **zero runtime dependencies, nothing to install**).

```bash
npm test     # 11 tests, no install needed
npm start    # http://localhost:3000
```

Optional, for type-checking only: `npm install && npm run typecheck`.

```bash
curl -X POST localhost:3000/leads \
  -H 'content-type: application/json' \
  -d '{"name":"Rahim Uddin","email":"rahim@example.com",
       "message":"We need a stock system for our shop.","budgetUsd":1500}'

curl 'localhost:3000/leads?limit=10&offset=0'
curl localhost:3000/health
```

## Endpoints

| Method | Path         | Notes                                             |
| ------ | ------------ | ------------------------------------------------- |
| GET    | `/health`    | Liveness check                                    |
| POST   | `/leads`     | Create a lead. Rate-limited per client IP         |
| GET    | `/leads`     | Newest first. `limit` 1–100 (default 20), `offset` |
| GET    | `/leads/:id` | One lead, or 404                                  |

Every error uses one shape, with per-field details when relevant:

```json
{ "error": { "code": "validation_error", "message": "Request body failed validation.",
             "details": [{ "field": "email", "issue": "must be a valid email address" }] } }
```

Responses carry `x-request-id`; writes also carry
`x-ratelimit-limit` / `x-ratelimit-remaining`, and 429s carry `retry-after`.

## Architecture

```
src/
  app.ts         Application core: routing + handlers. Transport-free —
                 plain data in, plain data out, so tests need no sockets.
  server.ts      Thin adapter to node:http (streaming body-size cap).
  validation.ts  Unknown input -> typed value, or every problem at once.
                 Unknown fields are rejected, not silently dropped.
  rateLimit.ts   Fixed-window limiter, injectable clock for tests.
  store.ts       LeadStore interface + in-memory implementation.
  errors.ts      One ApiError type; one place builds the wire format.
tests/           node:test suites for the core, validation, and limiter.
```

Design decisions, briefly:

- **Core/adapter split.** Business logic never imports `node:http`.
  The same `createApp()` could sit behind Express, a serverless
  function, or a queue consumer without changes.
- **Validate at the edge, trust inside.** Handlers receive a typed
  `LeadInput`; nothing downstream re-checks field lengths or formats.
- **Cheap rejection first.** Rate limit → body size → JSON parse →
  validation → store. Expensive work happens only for good requests.
- **Interfaces where change is expected.** Storage and time are
  injected; swapping in Postgres or a fake clock touches one file.
- **No framework, on purpose.** For an API this size, the standard
  library is enough, and fewer dependencies means fewer surprises.
  In a larger service I'd reach for the team's usual stack.

## Honest limitations

This is a sample, not a production service:

- Storage is **in-memory** — data resets on restart. Production would
  use Postgres/SQLite behind the same `LeadStore` interface.
- Rate limiting is **per process**. Multiple instances would need a
  shared counter (e.g. Redis) or an edge limiter.
- No auth — a real lead inbox would sit behind login, and `GET /leads`
  would never be public.
- Email validation is format-only; deliverability needs a verification
  service or a confirmation email.

## About the author

Vibe coder / AI-assisted developer in Chittagong, Bangladesh — available
for remote and on-site work. I build web apps, internal tools, and AI
automation with AI coding agents, and I verify what they produce:
tests, validation, and honest limitations like the ones above.

- Portfolio: https://ahkamul-hoque-abir.pages.dev/
- Email: ahkamulhoqueabir@gmail.com
