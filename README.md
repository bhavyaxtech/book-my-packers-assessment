# Prowider — Book My Packers Assessment

The request form defaults to Service 1 and lets customers select another service before submitting. Prowider accepts service requests and assigns each successful allocation to exactly three eligible providers. It includes a public request form, an admin dashboard that updates every five seconds and shows monthly quotas, all-time receipts, and assignment dates, signed payment simulations, a durable notification log, and an isolated test panel.

## Stack and layout

Node.js 22, Next.js App Router, React, TypeScript, Tailwind CSS, PostgreSQL, Prisma ORM 7, Zod, and optional Resend email delivery.

| Path | Purpose |
| --- | --- |
| `src/app/` | Pages and HTTP route handlers |
| `src/components/` | Request form, admin sign-in, dashboard, and test controls |
| `src/lib/allocation.ts` | Lead creation and reusable allocation logic |
| `src/lib/db.ts`, `src/lib/prisma.ts` | PostgreSQL coordination and Prisma client setup |
| `src/lib/payments.ts`, `src/lib/notifications.ts` | Payment event processing and delivery attempts |
| `prisma/` | Schema, tracked SQL migration, and repeatable seed |
| `scripts/sandbox.ts` | Creates and seeds the configured sandbox schema |
| `tests/` | PostgreSQL integration suite and separate-process persistence check |

```mermaid
flowchart LR
    C[Customer request form] --> A[Lead API]
    A --> B[Allocation transaction]
    W[Signed payment webhook] --> P[Payment transaction]
    B --> D[(PostgreSQL)]
    P --> D
    B --> N[Post-commit notification attempt]
    N --> D
    N --> E[Simulation or Resend]
    M[Admin dashboard] --> D
    S[Test panel] --> T[(Sandbox schema)]
```

## Run locally

Run these commands from the repository root. Use Docker Compose for a local database, or supply a connection string for an existing PostgreSQL instance.

```sh
docker compose up -d
npm ci
```

Copy `.env.example` to `.env`. PowerShell uses `Copy-Item .env.example .env`, and Bash uses `cp .env.example .env`. The example database URLs match Compose, which listens on port 5433.

Generate separate random values for the admin key and webhook secret. Run this command twice and put the results into the corresponding entries in `.env`.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The dashboard and test tools use the same admin key. To enable the test tools with the Compose database, set `SANDBOX_DATABASE_URL=postgresql://prowider:prowider@localhost:5433/prowider?schema=prowider_sandbox`, then run `npm run db:sandbox` and restart Next.js if it was already running. The seed can run again without creating duplicates or resetting live counters.

| Environment variable | Configuration |
| --- | --- |
| `DATABASE_URL` | Required for app traffic. Use a PostgreSQL URL pointing at the app schema, normally `public`. For managed PostgreSQL, use a compatible pooled endpoint. |
| `DIRECT_URL` | Optional direct connection for migrations and seeding. Set it when the runtime URL uses a pooler. |
| `ADMIN_ACCESS_KEY` | Required for dashboard and test tools. Use at least 24 characters. The key is exchanged for an eight-hour HTTP-only session cookie. |
| `WEBHOOK_SECRET` | Required for payment webhooks and sandbox payment simulations. Use at least 32 characters. |
| `NOTIFICATION_MODE` | Defaults to `simulate`. Set `email` for delivery through Resend. |
| `RESEND_API_KEY` | Required in email mode. |
| `NOTIFICATION_FROM` | Required in email mode. Use a sender address on a verified Resend domain. |
| `SANDBOX_DATABASE_URL` | Optional. Enables test tools. Must use `schema=prowider_sandbox`. Use a separate database for an independently isolated hosted sandbox. |
| `SANDBOX_DIRECT_URL` | Optional direct sandbox URL for migration and seed. Must use `schema=prowider_sandbox`. |
| `TEST_DATABASE_URL` | Required by `npm test`. Use a disposable or dedicated test PostgreSQL database with permission to create schemas. |

Use Prisma Studio or your database console to set each provider's email address for email delivery and to update `Provider.active` when a provider becomes available. Allocation eligibility is determined by the service mapping, activity, and quota. Subscription status is tracked separately, which allows the eight seeded providers to receive leads immediately.

## Data and allocation

| Service | Mandatory providers | Additional providers |
| --- | --- | --- |
| Service 1 | P1 | Two of P2, P3, P4 |
| Service 2 | P5 | Two of P6, P7, P8 |
| Service 3 | P1, P4 | One of P2, P3, P5, P6, P7, P8 |

- `Service` stores the next round-robin position. `ProviderService` stores the eligible pool and mandatory flags. The allocator scans the optional providers in stable ID order starting at the stored offset, skipping inactive and exhausted providers. Only a successful allocation advances the offset.
- `Lead` stores the customer request and pending reason. The unique index on `(mobile, serviceId)` rejects duplicate requests. Both the form and server remove formatting and normalize Indian local mobile numbers to `+91`, so alternate formats of the same number use the same index key.
- `ProviderMonth` records actual monthly assignments and subscription allowance usage. The month is determined in UTC at allocation time. Counts apply across all services. A subscription refresh restores the allowance to ten and preserves the actual assignment count for the month. A provider at the hard calendar cap becomes eligible in a new month.
- `LeadAssignment` has a unique `(leadId, providerId)` constraint and foreign keys to the matching lead service, provider offering, and usage period. SQL checks bound monthly counters. An unavailable mandatory provider or insufficient optional coverage leaves a pending lead, a reason, and zero assignments. Retrying after eligibility returns creates the three assignments in one operation.
- `Subscription` holds each payment transaction and its status. `PaymentEvent` records each verified event ID and processing outcome. An already active subscription remains active when a later renewal payment fails.
- `NotificationLog` has one record per assignment. `NotificationAttempt` keeps the outcome and timestamps of every delivery attempt.

### Transactions and concurrent requests

Lead submission, allocation retry, subscription creation, payment processing, and sandbox cleanup use a PostgreSQL transaction-scoped advisory lock. Every app instance takes the same lock before reading or updating shared routing state. This also prevents requests for different services from spending the same provider's final quota slot. At the assignment's scale the single lock keeps ordering simple. It serializes protected writes within the database, so transactions keep external delivery calls outside the lock.

Each successful allocation commits the lead status, three provider usage updates, three assignments, three notification records, and round-robin cursor together. PostgreSQL releases the lock on commit or rollback. If an insert or update fails partway through, all writes in the transaction roll back. The database handles duplicate mobile/service requests with a unique index and an insert that skips conflicts. Transient Prisma transaction conflicts and connection wait failures receive bounded retries.

### Payment verification and replay

A subscription request creates a pending transaction. The webhook sender signs the exact request bytes with HMAC-SHA256 using `WEBHOOK_SECRET` and sends the lowercase hex digest in the `x-webhook-signature` header as `sha256=<digest>`. The server compares the bytes with a timing-safe check, verifies the event shape and the matching payment transaction, and records the result transactionally. Each event ID is unique. A repeated event is acknowledged without applying another change, and a different event for an already finalized payment is logged with outcome `ALREADY_FINALIZED`. Reuse of an event ID for another payment or event type is rejected with HTTP 409.

The simulation uses terminal payment states. A failed payment can be attempted again by creating a new transaction. Sandbox payments call the same verifier with a dedicated Prisma client and never expose the webhook secret to the browser.

### Notifications and recovery

The allocation transaction queues one delivery per assignment. The API schedules delivery after the response, when the allocation is already committed. The adapter records simulated attempts as `SIMULATED`. Email mode records a successful provider response as `SENT`, meaning the email was accepted by Resend. An attempt with an error is marked `FAILED`.

Queued, failed, and expired in-progress attempts appear in the dashboard. Retrying claims the delivery with a database lease and writes a new attempt row. Resend receives an idempotency key tied to the notification record. An uncertain delivery retried after Resend's 24-hour deduplication window can send another email. A notification retry never creates a lead assignment. [Resend idempotency documentation](https://resend.com/docs/dashboard/emails/idempotency-keys)

## HTTP API

Successful responses contain `success: true`, `message`, and `data`. Errors contain `success: false`, `message`, and an `error` code, plus field errors for validation failures. JSON writes require `Content-Type: application/json`. Admin operations accept the signed session or `Authorization: Bearer <ADMIN_ACCESS_KEY>`.

| Method and path | Access | Request and result |
| --- | --- | --- |
| GET `/api/services` | Public | Service IDs and names |
| POST `/api/leads` | Public | Customer fields, HTTP 201 with reference and status. A duplicate returns 409. |
| GET `/api/leads` | Admin | `?search=Diya&service=s1&provider=P1&page=1` returns paginated assignment rows |
| GET `/api/providers` | Admin | Provider eligibility, quotas, and subscription summaries |
| GET `/api/dashboard` | Admin | Dashboard metrics, providers, and service filters |
| GET `/api/allocations/pending` | Admin | `?page=1` returns pending requests with reasons |
| POST `/api/allocations/retry` | Admin | `{"id":"<lead UUID>"}` |
| GET `/api/notifications` | Admin | `?page=1` returns recoverable delivery records |
| POST `/api/notifications/retry` | Admin | `{"id":"<notification UUID>"}` |
| POST `/api/subscribe` | Admin | `{"providerId":"P1"}` returns a pending payment ID |
| POST `/api/webhook/payment-success` | Signed | Event with type `payment.succeeded` |
| POST `/api/webhook/payment-failure` | Signed | Event with type `payment.failed` |
| POST / DELETE `/api/admin/session` | Same-origin | `{"key":"<ADMIN_ACCESS_KEY>"}` to sign in. DELETE ends the browser session. |
| GET `/api/test-tools` | Admin | `?page=1` returns sandbox quotas, pending leads, webhook history, and recoverable notifications |
| POST `/api/test-tools` | Admin | Sandbox `generate`, `payment`, `retry`, and `clear` actions |

Example lead submission body for `POST /api/leads`:

```json
{
  "name": "Diya Rao",
  "mobile": "+12025550100",
  "city": "Hyderabad",
  "serviceId": "s1",
  "description": "I would like a quote and an appointment next week."
}
```

Example signed payment request. Run in Bash with `WEBHOOK_SECRET` and `PAYMENT_ID` exported. Get the payment ID from `POST /api/subscribe` first.

```sh
payload=$(node -e 'console.log(JSON.stringify({id:require("node:crypto").randomUUID(),paymentId:process.env.PAYMENT_ID,type:"payment.succeeded"}))')
signature=$(printf '%s' "$payload" | node -e 'const c=require("node:crypto");const b=require("node:fs").readFileSync(0);console.log(c.createHmac("sha256",process.env.WEBHOOK_SECRET).update(b).digest("hex"))')
curl http://localhost:3000/api/webhook/payment-success \
  -H 'Content-Type: application/json' \
  -H "x-webhook-signature: sha256=$signature" \
  --data-binary "$payload"
```

Example sandbox actions:

```json
{"action":"generate","count":20,"serviceId":"s3","failDelivery":false}
```

```json
{"action":"payment","providerId":"P1","scenario":"duplicate"}
```

Cleanup requires `{"action":"clear","confirmation":"CLEAR SANDBOX"}`. The test panel runs generation as independent, concurrent database transactions. Synthetic numbers come from reserved fictional ranges. Sandbox notifications always use simulation.

## Checks

```sh
npm run lint
npm run build
npm run typecheck
npm test
```

For the Compose database, set `TEST_DATABASE_URL=postgresql://prowider:prowider@localhost:5433/prowider` in `.env`. The suite creates a unique `prowider_ci_*` schema, applies the tracked migration, checks seed reruns, and drops solely that schema after execution. Tests cover validation, duplicate races, exact distribution, capacity and its rollover, retry, atomic rollback, persistent rotation in a new process, webhook replay and signature rejection, notification failure and recovery, and filtered pagination.

## Deploy to Vercel

1. Create a PostgreSQL database with a provider such as [Neon](https://neon.com/docs/connect/connect-from-any-app). Copy its pooled URL for app traffic and direct URL for migrations. Retain the connection parameters provided by the database host.
2. Use the repository root as the Vercel project's Root Directory and select Next.js with Node.js 22. The build command is `npm run build`. `npm ci` generates Prisma Client via the postinstall script.
3. Set `DATABASE_URL`, `DIRECT_URL`, `ADMIN_ACCESS_KEY`, `WEBHOOK_SECRET`, and the chosen notification configuration in the Vercel environment. Use separate secret values and database connections for Preview and Production.
4. Run `npm ci`, `npm run db:migrate`, and `npm run db:seed` from the project locally or in a release job pointing at the intended target. Apply schema migrations before publishing a build that depends on them.
5. Deploy on Vercel. Use the URL Vercel assigns to test the public request form, dashboard, and signed webhook. For an optional hosted test panel, set the sandbox URLs for its separate schema or database and run `npm run db:sandbox`.
