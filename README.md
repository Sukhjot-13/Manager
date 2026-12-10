# Manager — Personal Project Control Center

One web app to manage every project: registry, encrypted secrets vault, one-click MongoDB
database keep-alive ping, centralized logging, GitHub links, and privacy-first analytics.
Single owner (plus optional extra users with roles), passwordless Brevo email OTP login,
Next.js 16 App Router, React 19, MongoDB Atlas, deployed on Vercel Hobby.

> **Current state (2026-12-10):** `npm run lint` clean · `npm run typecheck` clean · `npm test` **447 unit/integration tests** · `npm run test:e2e` **70-check production smoke test** · `npm run build` clean.
> Specification: [`docs/plan.md`](docs/plan.md) · inventory: [`docs/architecture.md`](docs/architecture.md) · log: [`docs/suggestions.md`](docs/suggestions.md)

## 🤖 Guide for AI Agents & Contributors

Read these first before modifying code:

- **[`AGENTS.md`](AGENTS.md)** — Mandatory working rules: always greet **Sukhjot**, update `docs/architecture.md` and `docs/suggestions.md` on every change, and run `npm run verify` before declaring done.
- **[`docs/architecture.md`](docs/architecture.md)** — Always-current inventory of every file, API route, model, helper, and environment variable.
- **[`docs/plan.md`](docs/plan.md)** — Product specification, security threat model, and architecture decisions.
- **[`docs/suggestions.md`](docs/suggestions.md)** — Open improvements, parked feature ideas, and closed security/audit history.

### Key Architectural Invariants
- **Passwordless Brevo OTP Auth (No Passwords):** `POST /api/auth/login` returns `410 password_login_disabled`. All sign-ins use `POST /api/auth/otp` + `POST /api/auth/verify-otp` (6-digit code + instant sign-in magic link, 60s resend cooldown, 10m expiry, 5-attempt lockout, 15d / 30d remembered HttpOnly session cookie). `.env` export uses a Brevo step-up verification code (`POST /api/auth/step-up-otp`) + typing `EXPORT`.
- **Client Bundle Boundary:** No `"use client"` file may value-import any module that touches `mongoose` (`import type` is fine). Enforced by `tests/unit/client-bundle-boundary.test.ts`. Shared browser-safe types live in `lib/projectTypes.ts`, `lib/otpInput.ts`, `lib/keyForm.ts`, etc.
- **Per-Request Nonce CSP:** Every page renders dynamically (`export const dynamic = "force-dynamic"`) so `proxy.ts` + `lib/csp.ts` inject a fresh CSP nonce per request with no `'unsafe-inline'` scripts.
- **Database Keep-Alive Ping:** `lib/dbPing.ts` + `POST/GET /api/databases/ping` (gated by `databases.ping`) auto-discovers single or multiple `mongodb://` / `mongodb+srv://` secrets across all projects' Env Vaults, deduplicates live clusters, runs `{ ping: 1 }` with credential redaction, and persists the last run in `AppSettingModel`.
- **Verification commands:** `npm run verify` (`lint` + `typecheck` + `test` + `build`) and `npm run test:e2e`.

## Requirements

- Node.js 24+, npm 11+
- A MongoDB Atlas cluster (or local MongoDB via `npm run dev:local-db` for testing)
- A [Brevo](https://www.brevo.com/) account with a verified sender email (for OTP login & `.env` export step-up codes)

## Setup

```bash
npm install
cp .env.example .env.local     # then fill in every required value
npm run create-user            # optional: add developer/user accounts (passwordless)
npm run dev                    # http://localhost:3000
```

**Production = MongoDB Atlas.** The app has no in-repo database: without a reachable
`MONGODB_URI` it fails closed and `/login` tells you exactly what is missing.

**Local development without Atlas (testing only).** A real MongoDB is booted from
`mongodb-memory-server`, stored on disk in `.data/mongo/db` so data survives restarts:

```bash
npm run dev:local-db           # local MongoDB + next dev  (port 27099)
npm run dev:local-db:fresh     # same, but wipes the local data first
npm run provision:projects     # create projects + keys -> .manager-keys.local.json
```

`.data/` and `.manager-keys.local.json` are git-ignored, `/login` shows a "local database"
warning, and the helper refuses to run on Vercel. `npm run dev` / `npm start` are unaffected
and still require a real `MONGODB_URI`.

#### Copy-paste command to generate all required secret tokens

Run this in your terminal to print ready-to-paste `AUTH_SECRET`, `ENV_MASTER_KEY` (64 hex chars), and `VISITOR_PEPPER` lines for `.env.local` or Vercel env vars:

```bash
node -e "const c = require('crypto'); console.log(['AUTH_SECRET', 'ENV_MASTER_KEY', 'VISITOR_PEPPER'].map(k => k + '=' + c.randomBytes(32).toString('hex')).join('\n'));"
```

*(Or generate a single 64-hex-char value anytime with `openssl rand -hex 32`.)*

Sign in at `/login` by entering `ADMIN_EMAIL` and verifying the 6-digit code (or clicking the
instant sign-in link) sent via Brevo. The first OTP request for `ADMIN_EMAIL` automatically
provisions that account as the root admin (rank `0`) — no `ADMIN_PASSWORD` is needed.

If anything above is missing, the app tells you exactly what instead of failing silently:
`/login` shows a setup panel listing the unset variables, `POST /api/auth/otp` and
`POST /api/auth/verify-otp` answer `503 {"error":"not_ready","setup":…,"missingEnv":[…]}`,
and `GET /api/ping` reports
`{"ok":false,"setup":"env_missing"|"database_unreachable","missingEnv":[…]}`
(variable **names** only — never values).

> Back up `ENV_MASTER_KEY` in a password manager. It never touches the database, and
> without it every stored secret is unrecoverable. Rotating it is supported from
> **Settings → Rotate master key** (crash-safe and resumable).

## Environment variables

Copy [`.env.example`](.env.example) to `.env.local` for local development. For a
hosted deployment, set these in that Manager project's environment settings. Give
Manager its own database and generate independent secrets; never commit real values.

### Required for Manager

| Variable | Purpose / value |
|---|---|
| `MONGODB_URI` | Connection string including Manager's database name, e.g. `manager`. |
| `AUTH_SECRET` | Session-signing secret, at least 32 characters (HS256). Rotating it immediately invalidates all sessions. |
| `ADMIN_EMAIL` | Root owner's email. Auto-provisioned as root `ADMIN` (rank `0`) on first OTP login — no password needed. |
| `BREVO_API_KEY` | Brevo transactional email API key for passwordless login codes and `.env` export step-up codes. |
| `BREVO_SENDER_EMAIL` *(or `EMAIL_FROM`)* | Verified Brevo sender address (`EMAIL_FROM` is accepted as a fallback if `BREVO_SENDER_EMAIL` is unset). |
| `ENV_MASTER_KEY` | Vault encryption key: exactly **64 hex characters** (32 bytes, AES-256-GCM). Back it up offline; existing encrypted secrets require this key. Use Settings for rotation on an existing database. |
| `VISITOR_PEPPER` | Random secret for daily-rotating anonymous analytics visitor IDs. Rotation resets unique-visitor calculations. |

### Optional app settings

| Variable | Purpose / default |
|---|---|
| `NEXT_PUBLIC_APP_URL` / `APP_URL` | Public base URL used for instant sign-in magic links in OTP emails (`NEXT_PUBLIC_APP_URL` checked first, then `APP_URL`, then incoming request origin). |
| `GITHUB_TOKEN` | Read-only GitHub PAT for repository enrichment and higher API rate limits. |
| `APP_TZ` | Dashboard display timezone; defaults to `UTC`, e.g. `America/Toronto`. |

`ADMIN_PASSWORD` is **removed** and unused — you can delete it from hosting env vars.
The `MANAGER_*` / `NEXT_PUBLIC_MANAGER_*` block under **Wiring your projects in**
belongs to consuming sites (`finance-app`, `ResumeBuilder`, etc.), not Manager itself.

### Local helpers, testing, and administration scripts (not required for hosting)

| Variable | Used by / purpose |
|---|---|
| `CREATE_USER_EMAIL` | `npm run create-user`: target account email; prompted when interactive. |
| `CREATE_USER_NAME` | `npm run create-user`: display name (may be empty when prompted). |
| `CREATE_USER_ROLE` | `npm run create-user`: `admin`, `developer` or `user`; prompted when interactive (users are passwordless and sign in via Brevo OTP). |
| `BREVO_API_URL` | **Test-only, loopback-restricted** (`127.0.0.1` / `localhost` / `::1`) Brevo endpoint override used by `tests/e2e/smoke.mjs` so E2E tests exercise the real OTP email path locally without external traffic. |
| `MANAGER_LOCAL_MONGO_PORT` | Local MongoDB launcher (`scripts/dev-local-db.mjs`); defaults to `27099`. |
| `MANAGER_ALLOW_LOCAL_DB` | `1` explicitly permits the production-mode local database helper; `npm run start:local-db` sets it. Never a hosted database option. |
| `PORT` | `start:local-db` web port; defaults to `3000`. |
| `MANAGER_PUBLIC_ORIGIN` | Project provisioning (`scripts/provision-projects.ts`): public Manager origin written into generated integration configuration. |
| `MANAGER_ENDPOINT` | Provisioning fallback origin (default `http://127.0.0.1:3000`); also benchmark target (`scripts/bench-ingest.mjs`, default `http://127.0.0.1:3300`). |
| `MANAGER_LOG_KEY` | `scripts/bench-ingest.mjs`: synthetic test project's `mlk_` server key. |
| `MANAGER_APP_ID` | Benchmark SDK context; defaults to `resume-builder`. |

`NODE_ENV`, `VERCEL` and `VERCEL_ENV` are framework/platform-managed. The local helper
sets `MANAGER_DATABASE_KIND=local` internally; readiness still derives database kind
from the connection string. These are not additional secrets to provision.

Example app configuration (placeholders only):

```dotenv
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/manager?retryWrites=true&w=majority
AUTH_SECRET=REPLACE_WITH_RANDOM_SECRET
ADMIN_EMAIL=owner@example.com
BREVO_API_KEY=REPLACE_WITH_BREVO_API_KEY
BREVO_SENDER_EMAIL=noreply@example.com
ENV_MASTER_KEY=REPLACE_WITH_64_HEX_CHARACTERS
VISITOR_PEPPER=REPLACE_WITH_ANOTHER_RANDOM_SECRET
# NEXT_PUBLIC_APP_URL=https://your-manager-host
# GITHUB_TOKEN=
# APP_TZ=America/Toronto
```

After changing server configuration, restart locally or redeploy. On a fresh Manager
database, sign in as the owner via Brevo OTP, create each site's project, then generate its
server, client and analytics keys. Old keys from another Manager database do not authenticate.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (relaxed CSP: `unsafe-eval` + `ws:`, no https upgrade) |
| `npm run build` | Builds the SDK bundle, then the production app |
| `npm start` | Serves the production build (strict CSP) |
| `npm run lint` | ESLint (next core-web-vitals + TypeScript) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | **Single test entry point** — 447 unit + integration tests (Vitest + in-memory MongoDB) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Builds, boots a real production server against a real MongoDB + local mock Brevo server, and runs 70 end-to-end checks |
| `npm run verify` | lint → typecheck → test → build |
| `npm run build:logger` | Regenerates `packages/logger/dist/` from `packages/logger/src` |
| `npm run create-user` | Creates/updates a passwordless user (`CREATE_USER_*` env vars or interactive prompts) |

## Features

- **Projects hub & quick navigation** — Sticky sidebar with project quick-jump, collapsible mobile top bar, dashboard 1-click Env/Logs/Stats shortcuts, CRUD, statuses, tags, emoji/colour, links, markdown notes, search, grid/table views, optional GitHub enrichment.
- **One-click Database Keep-Alive** — Auto-discovers single or multiple MongoDB URIs stored in every project's Env Vault, deduplicates shared clusters, pings all of them with one click from the Dashboard (`POST /api/databases/ping`), redacts credentials from responses/errors, and persists the last-run summary so MongoDB Atlas free clusters stay awake.
- **Secrets vault** — AES-256-GCM per project **and** environment, fresh 12-byte IV per write, masked lists, 👁 reveal that auto re-masks after 30 s, every reveal/copy/export audited, `.env` file drop/picker or multiline paste with parsed-key preview and validation; exports guarded by type-to-confirm (`EXPORT`) + Brevo step-up verification code, resumable master-key rotation.
- **Logger** — API keys per project (`mlk_` server, `mck_` client, `mak_` analytics), hardened ingest (Zod whitelist, 128 KB cap, batch caps, replay guard, key-kind scoping, two-layer rate limits, kill switches, fingerprint dedupe), viewer with All/Server/Client tabs, trace correlation, error grouping, live tail, CSV/JSON export (formula-injection safe), and a zero-dependency isomorphic SDK you vendor into any app.
- **Analytics** — one `<script>` tag per site: pageviews (SPA-aware), auto click maps, custom events, referrers/UTM, devices/browsers/OS, countries, live "active now", lazy daily rollups.
- **Access control** — named permissions resolved server-side, root admin (rank 0) with permanent full access, per-user allow/deny overrides, delegated permission managers bounded by rank **and** an explicit permission ceiling, audit log for every sensitive change.

## Wiring your projects in

Start by creating a project in Manager, then open **Project → API keys**. Copy each key
when it is created: Manager stores a hash and cannot show the full key again. The
**Integrate** page follows this guide: paste separate server, client and analytics keys
to fill the JS/TS downloads, environment block, server helper, browser provider and tracker
examples. Keys stay in the current tab only.

| Key | Where it belongs | What it can write |
|---|---|---|
| `mlk_…` | Server environment only; never `NEXT_PUBLIC_`, HTML, or browser code | Server logs |
| `mck_…` | Browser configuration; intentionally public | Client logs only |
| `mak_…` | Browser tracker; intentionally public | Analytics events only |

The key selects the destination project and log source. Use its project slug as `appId`
for consistent SDK context; `appId` does not grant access or override the key's project.
`endpoint` is Manager's origin (for example `https://your-manager-host`), not the consuming
app's URL and not `/api/ingest/logs`.

### 1. Download the SDK and set configuration

Use either a server or client log key to download. An analytics key cannot download it.

```bash
mkdir -p src/lib/manager
# JavaScript apps:
curl -fsSL -H "x-manager-key: YOUR_LOG_KEY" \
  "https://your-manager-host/api/sdk/logger?format=js" -o src/lib/manager/sdk.js
# TypeScript apps (choose this instead):
curl -fsSL -H "x-manager-key: YOUR_LOG_KEY" \
  "https://your-manager-host/api/sdk/logger" -o src/lib/manager/sdk.ts
```

The file is the complete SDK, with zero runtime dependencies or registry installation.
Commit it to the consuming app. SDK fixes reach existing apps only after you download
the updated file from the updated Manager deployment and rebuild the app.

For Next.js, put the following in the consuming app's environment. Replace placeholders
with keys from the same Manager project; omit any channel you do not want enabled.

```dotenv
MANAGER_ENDPOINT=https://your-manager-host
MANAGER_APP_ID=my-store
MANAGER_LOG_KEY=mlk_REPLACE_ME

NEXT_PUBLIC_MANAGER_ENDPOINT=https://your-manager-host
NEXT_PUBLIC_MANAGER_APP_ID=my-store
NEXT_PUBLIC_MANAGER_CLIENT_KEY=mck_REPLACE_ME
NEXT_PUBLIC_MANAGER_ANALYTICS_KEY=mak_REPLACE_ME
```

Server and browser initialization must live in separate modules. Next.js only inlines
literal accesses such as `process.env.NEXT_PUBLIC_MANAGER_CLIENT_KEY`; dynamic lookups
like `process.env[name]` will silently leave browser configuration undefined. Restart
development after env changes; rebuild/redeploy for public env changes in production.

### 2. Server logs and request completion

Create `src/lib/manager/server.js` (or `.ts`, adding types). This example is for Next.js
App Router on the Node runtime. Import it only from server code:

```js
import { after } from "next/server";
import { initLogger, traceIdFromHeaders } from "./sdk.js";

export function getManagerLogger() {
  const endpoint = process.env.MANAGER_ENDPOINT;
  const appId = process.env.MANAGER_APP_ID;
  const apiKey = process.env.MANAGER_LOG_KEY;
  if (!endpoint || !appId || !apiKey) return null;
  return (globalThis.__managerServerLogger ??= initLogger({
    endpoint, appId, apiKey,
    environment: process.env.NODE_ENV,
    captureConsole: null,
    captureGlobalErrors: false,
    captureProcessErrors: false,
    captureFetch: false,
    flushIntervalMs: 250,
    redactKeys: ["password", "token", "authorization"],
  }));
}

export function withManagerLogs(handler) {
  return async (request, context) => {
    const root = getManagerLogger();
    const traceId = traceIdFromHeaders(request.headers) || crypto.randomUUID();
    const requestLog = root?.withTrace(traceId);
    try {
      return await handler(request, context, requestLog);
    } catch (error) {
      requestLog?.error("Unhandled route error", { error });
      throw error; // Keep the app's existing error response policy.
    } finally {
      if (root) after(() => root.flush());
    }
  };
}
```

Wrap every exported route method, including auth, webhooks, PDF and early-return paths:

```js
// src/app/api/example/route.js
import { withManagerLogs } from "@/lib/manager/server";

export const GET = withManagerLogs(async (request, context, log) => {
  log?.info("example_requested", { route: "/api/example" });
  return Response.json({ ok: true });
});
```

If a handler catches an exception and returns a response itself, log the exception there
with `log?.error("operation_failed", { error })`. Native `Error` objects and serialized
objects containing `stack` produce a top-level, redacted stack. A generic message alone
cannot preserve the exception stack.

Log methods enqueue and return `void`: `await log.error(...)` does **not** flush. `after`
keeps delivery alive after the response, including thrown errors and early returns.
A timer or initialization only in `instrumentation.js` is insufficient on serverless.
For plain Node jobs, omit the Next.js wrapper and `await log.flush()` in the job's
`finally` before exit. Flush at request/job completion, rather than after every line.

Use `root.withTrace(incomingTrace)` for a request-local child. Avoid `root.newTrace()`
or `root.setContext()` to store request state on the shared root: concurrent requests
can overwrite each other's context. Pass the child through your services, or bind it
using Node `AsyncLocalStorage` in a server-only module.

### 3. Browser logs and analytics

Create `src/lib/manager/ManagerProvider.jsx` and mount it once in your root layout.
For TypeScript, use `.tsx`, typed window globals, and extensionless SDK imports.

```jsx
"use client";

import { useEffect } from "react";
import { initLogger } from "./sdk.js";

const endpoint = process.env.NEXT_PUBLIC_MANAGER_ENDPOINT;
const appId = process.env.NEXT_PUBLIC_MANAGER_APP_ID;
const clientKey = process.env.NEXT_PUBLIC_MANAGER_CLIENT_KEY;
const analyticsKey = process.env.NEXT_PUBLIC_MANAGER_ANALYTICS_KEY;

export default function ManagerProvider() {
  useEffect(() => {
    if (endpoint && appId && clientKey && !window.__managerClientLogger) {
      window.__managerClientLogger = initLogger({
        endpoint, appId, apiKey: clientKey,
        captureConsole: ["warn", "error"],
        captureGlobalErrors: true,
        captureFetch: true,
        redactKeys: ["password", "token", "authorization"],
      });
    }
    // Analytics is independent: do not require a client log key.
    if (endpoint && appId && analyticsKey && !document.getElementById("manager-tracker")) {
      const script = document.createElement("script");
      script.id = "manager-tracker";
      script.async = true;
      script.src = `${endpoint.replace(/\/+$/, "")}/t.js?v=1`;
      script.dataset.app = appId;
      script.dataset.key = analyticsKey;
      document.head.appendChild(script);
    }
  }, []);
  return null;
}
```

The window cache prevents duplicate listeners/uploads under Strict Mode or hot reload.
Browser capture includes console warnings/errors, uncaught errors, rejected promises and
fetch outcomes. Explicit messages use `window.__managerClientLogger?.info("checkout_opened")`.
Wrapped same-origin fetch requests carry `x-trace-id`; adopt that header on the server to
show both sources in Manager's combined journey. Cross-origin fetch tracing needs its
own deliberate CORS/header setup.

For any other browser framework, initialize the SDK once in its client bootstrap and
use its public configuration mechanism. For static sites, analytics alone is one tag:

```html
<script async src="https://your-manager-host/t.js?v=1"
        data-app="my-store" data-key="mak_REPLACE_ME"></script>
```

The tracker records SPA pageviews, click targets, referrers and UTM params, and batches
with `navigator.sendBeacon`. After it loads, send custom events with
`window.__mgr?.("event", "signup_clicked", { plan: "pro" })`. Visitor ids are HMAC-derived
from IP + UA, cookie-free, and rotate daily. On apps with CSP, allow Manager's origin
in `script-src` for the tracker and `connect-src` for log/event uploads.

### 4. Plain HTTP logs (any language)

```bash
curl -i -X POST "https://your-manager-host/api/ingest/logs" \
  -H "content-type: application/json" \
  -H "x-api-key: YOUR_SERVER_LOG_KEY" \
  -d '{"logs":[{"level":"info","message":"integration_probe","meta":{"rows":12}}]}'
```

Omitting `ts` uses Manager's current time. If you supply it, use a current epoch in
milliseconds or ISO timestamp. Check the response's `accepted` and `rejected` counts,
not just HTTP 200. The same endpoint accepts browser logs with a client key; never send
`source` or a project id in the entry. For analytics HTTP clients, use
`POST /api/ingest/events` with an analytics key and an `events` array.

### 5. Verify before calling the integration complete

1. Send a uniquely named server info message and browser console warning/error;
   confirm each appears under the intended project and source.
2. In an isolated test route, throw `new Error("integration_probe_<unique-id>")`.
   Confirm the app's expected error response and Manager's full exception stack.
   Also exercise a browser uncaught error and rejected promise.
3. Use a same-origin browser fetch to that route; confirm client and server rows share
   a trace and the combined journey reads chronologically.
4. Put **fake** password/token values in test metadata and confirm redaction. Verify
   repeated errors remain visible after another flush and separate traces stay separate.
5. Confirm a pageview and a custom event with only the analytics key configured.
   Wrong-kind, unknown and revoked keys must return 401 at their ingest endpoints.
6. Unset optional Manager configuration: the app should still work. Remove diagnostic
   routes/buttons after checking, and never spend AI credits or send real payments/emails
   just to prove log delivery.

### Delivery tuning and troubleshooting

| Option | Default | Use it to |
|---|---|---|
| `flushIntervalMs` | 5000 ms | Server example uses 250 ms to batch bursts promptly; request-completion flushing is still required. |
| `maxLogsPerSecond` | 500 | Guards runaway loops locally; does not replace Manager's per-key limits. |
| `captureProcessErrors` | `false` | Leave off under server frameworks; log in your handler/error boundary instead. |

Anything the client has to drop is reported to Manager as a `warn` entry named
`manager_sdk_dropped_entries` with `dropped` and `totalDropped`. SDK transport is best
effort: awaiting `flush()` attempts delivery, but is not an acknowledgement of durable
storage. Keep normal application error handling independent of Manager availability.

| Symptom | Check |
|---|---|
| Browser logs missing | Static `NEXT_PUBLIC_` reads, correct `mck_` key, rebuilt public env, network/CSP blockers. |
| Server logs missing after a successful response | Same cached logger used by routes; `after(() => root.flush())` runs on all exits. |
| Analytics missing while logs work | Separate `mak_` key, tracker loaded at `/t.js`, no client-key dependency, project/global analytics toggles. |
| HTTP 200 but no rows | `accepted`/`rejected` counts, current timestamps, key's project, viewer source/level/trace filters. |
| HTTP 401 | Correct endpoint and key kind; revoked or wrong-project configuration. |
| HTTP 429 | Honor `Retry-After`, batch messages and reduce volume; inspect ingest limits. |
| Duplicate browser messages | Multiple SDK instances or providers; initialize once per window. |
| Old behavior after SDK fix | Re-download the vendored SDK from the updated Manager deployment and rebuild. |

### Integration contract

| Rule | Value |
|---|---|
| Key kinds | `mlk_` server logs · `mck_` browser logs · `mak_` analytics only (an analytics key can never post logs) |
| Source scoping | Manager derives `server`/`client` from the key; callers must not send `source` |
| Batch limit | 100 entries per request |
| Field caps | `message` ≤ 1,024 characters · `stack` ≤ 8,000 characters · `meta` ≤ 8 KB JSON · body ≤ 128 KB |
| Timestamps | entries with `ts` older than 24 h or more than 10 min in the future are rejected |
| Manager-owned fields | `source`, `ip`, `country`, `receivedAt`, `keyPrefix`, `projectId`, `fingerprint`, `count`, `_id` — rejected in entries |
| Node context | `hostname`, `pid`, `runtimeVersion`, `rssMb`, `uptimeSec` accepted for server-key logs; rejected for client-key logs |
| Repeated errors | Bounded SDK `meta.count` hints count occurrences; grouping preserves separate traces and sources |
| Auth failures | unknown / revoked / mismatched keys always return the same generic `401` |
| Rate limits | `429` + `Retry-After`; the SDK retries with exponential backoff, raw clients should too |
| Kill switches | per project (*Overview* / *Analytics*) and global (*Settings*) stop ingest immediately |
| SDK download | authenticated by the `x-manager-key` **header** only, `Cache-Control: no-store`, no CORS `*` — never put a key in a URL |
| Retention | logs 48 h · events 90 d · secret audit 180 d · daily rollups kept indefinitely |

Other things worth knowing: rotating `AUTH_SECRET` invalidates every session immediately;
per-project ingest toggles let you stop a runaway app without revoking keys; and every
reveal/copy/export in the vault is written to an audit log you can read in the UI.

## Security posture

- **Per-request nonce CSP** (`proxy.ts` + `lib/csp.ts`): no `'unsafe-inline'` in `script-src`, `object-src`/`frame-src 'none'`, `frame-ancestors 'none'`, self-only `connect-src`. Every route renders dynamically so no shared cache can serve another session's HTML.
- **Session** — `jose`-signed HttpOnly + Secure + SameSite=Lax cookie, 15-day default / 30-day "Remember this device" expiry, verified against a live user lookup on every request (deleted/disabled users lose access immediately). Rotating `AUTH_SECRET` kills every session at once.
- **Authoritative server-side authorization** on every route; the UI gate is cosmetic only. Unknown roles, malformed ranks, protected permissions and delegation attempts all fail closed.
- **Login hardening** — passwordless Brevo email OTP hashed with SHA-256 + `timingSafeEqual`, uniform responses (zero account enumeration), 60-second resend cooldown, 10-minute expiry, per-IP + per-account counters, 5 failures → 15-minute lockout, rollback on email failure.
- **Ingest hardening** — hashed keys with constant-time compare, generic 401s, server-stamped fields never trusted from payloads, strict Zod, size/batch caps, replay guard, in-memory + durable Mongo rate limits (unique `(key, windowStart)` index), global and per-project kill switches, `no-store` on every authenticated response.
- **Vault configuration** — `GET /api/ping` reports `vaultEncryption: ready|missing|invalid` without revealing the key. If imports fail, check Manager’s production `ENV_MASTER_KEY`: it must be the existing 64-character hexadecimal vault key. Restore it and redeploy. Replacing a key used by stored secrets prevents their decryption.
- **Vault** — encrypted at rest, `no-store` reveals, 30-second re-mask, full audit trail, Brevo step-up OTP + type-to-confirm on export, resumable key rotation.
- **Headers** — `nosniff`, `X-Frame-Options: DENY`, HSTS, COOP/CORP, restrictive `Permissions-Policy`, `X-Powered-By` off, `noindex` (private app).
- `npm audit` is clean; the dep set is deliberately small.

## Layout

```
app/
  (auth)/login/         passwordless Brevo OTP sign-in (6-box + magic link)
  (dash)/               authenticated shell: dashboard, projects, analytics, settings, users
  error.tsx             branded error boundary
  not-found.tsx         branded force-dynamic 404 page
  t.js/                 public analytics tracker
  api/                  auth (otp/verify-otp/step-up-otp/logout), databases/ping, projects, secrets, keys, ingest, tracker, SDK, settings, users
lib/
  db/                   mongoose models + cached connection
  permissions.ts        registry, roles, delegation rules — single source of truth
  brevo.ts otpInput.ts  Brevo transactional email client + browser-safe OTP helpers
  dbPing.ts             one-click MongoDB keep-alive discovery, ping, redaction & persistence
  crypto.ts             AES-256-GCM vault helpers, hashing, constant-time compare
  session.ts auth.ts authService.ts   session issuing, guards, OTP login/step-up policy
  ingest.ts analytics.ts secrets.ts   feature services (authorize at the route layer)
  csp.ts ratelimit.ts rollup.ts csv.ts fingerprint.ts visitor.ts ua.ts github.ts
packages/logger/        @manager/logger SDK source + single-file bundler
scripts/create-user.ts  CLI passwordless user creation
tests/{unit,integration,e2e}/
docs/                   plan, architecture, suggestions, to-do
```

## Conventions

`AGENTS.md` holds the working rules: keep `docs/architecture.md` current, log ideas and
vulnerabilities in `docs/suggestions.md`, test every feature, keep one test runner
(`npm test`), and one verification command (`npm run verify`).

### Application log retention

Manager stores application logs in MongoDB's **`logs`** collection and keeps them for **48 hours**, based on each record's `ts`. On a new database connection, Manager creates the TTL index or updates an existing longer TTL in place. Analytics events, rollups and security/vault audits keep their separate policies. MongoDB deletes expired records in a background sweep, so removal is not immediate at the exact second.

If the application's database account cannot modify an existing TTL index, run this once in the **Manager database** using a MongoDB administrator account, then retry:

```javascript
db.runCommand({
  collMod: "logs",
  index: { keyPattern: { ts: 1 }, expireAfterSeconds: 172800 }
});
```

For immediate manual cleanup of only expired logs:

```javascript
db.logs.deleteMany({ ts: { $lt: new Date(Date.now() - 48 * 60 * 60 * 1000) } });
```

Do not drop the collection: its indexes support the log viewer and automatic expiry.

Navigation uses shared pending notices plus dashboard, project-section and settings loading screens. Sign out also shows progress and allows retry on failure.

### Project links

Open a project’s **Overview → Links → Add link** (or **Manage links**). Enter an HTTP/HTTPS URL, choose its type and optionally give it a label, then select **Save links**. You can save up to 20 links, edit or remove them later, and click any saved link to open it in a new tab. Editing links preserves the other project settings.
