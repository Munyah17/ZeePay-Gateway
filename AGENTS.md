<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Vibecoding Rules (Comprehensive Production Protocol)

Adopted project-wide. Where a rule references different technology, the intent is applied to this stack (Next.js API routes + Supabase service-role, not Edge Functions).

## 1. STRICT ARCHITECTURE: BACKEND-ONLY DATA ACCESS
- Frontend → Backend (API routes/services) → Database. NEVER frontend → database.
- NEVER write business logic in Client Components; dashboard pages may hold UI state only.
- NEVER call Supabase (or any DB client) from the frontend. ALL data access goes through `/api/v1/*` route handlers / `src/lib/services/*` on the server.
- The anon-key client (`supabaseClient` in `src/lib/database/client.ts`) must not be used for data access; `supabaseAdmin` (service role) is server-only.

## 2. DATABASE SECURITY & ACCESS (RLS + BACKEND ONLY)
- RLS is ENABLED on every table with ZERO policies — default deny-all for the anon key. All reads/writes happen via `service_role` (`supabaseAdmin`), which bypasses RLS. Do not add permissive policies.
- Service role key is root access — NEVER expose it to any client or `NEXT_PUBLIC_*` var.
- Least privilege: extract identity strictly from the auth token (`authenticateApiKey` / `authenticateDashboard`); 401/403 immediately when missing/invalid; scope every query by `merchant_id`.
- RPC lockdown: any `CREATE FUNCTION` must be followed by `REVOKE EXECUTE ... FROM public, anon` and explicit grant to `service_role` only.

## 3. APPLICATION SECURITY PROTOCOLS
- Payments & webhooks: NEVER trust `req.body` — validate with Zod (400 on failure) and verify provider webhook signatures before applying state; reject unsigned callbacks when a secret is configured.
- Input validation: every API input field validated with Zod; 400 immediately on failure.
- Rate limiting: `src/lib/security/rate-limit.ts` on all mutation endpoints (already on payments, refunds, payouts, subscriptions, register, checkout-pay, simulator — extend to any new mutation route).
- Secrets: NEVER hardcode credentials; `src/lib/config.ts` throws in production if `JWT_SECRET`/`ENCRYPTION_KEY`/Supabase keys are missing or still dev placeholders.
- Webhook URLs must pass `isPublicWebhookUrl` (SSRF guard) — enforced on create/update.

## 4. ERROR HANDLING & LOGGING
- NEVER return raw `error.message`/stack traces to clients — use `publicErrorMessage()` (`src/lib/api/errors.ts`). Log details server-side only.
- Always wrap route logic in try/catch; generic client error + internal logging.
- Logs must not contain PII/secrets — log IDs and statuses, not whole objects.

## 5. CHANGE MANAGEMENT & AUTOMATION
- Before ANY change, analyze downstream effects: data relationships, auth flows, authorization, permissions, cross-feature interactions.
- Verify with the user before structural changes, large refactors, or security-sensitive modifications.
- Prefer CLI (git/npm) over manual steps.
- DESTRUCTIVE OPERATIONS: NEVER drop tables, delete production data, or reset databases with active users. No exceptions.

## 6. TESTING & QUALITY ASSURANCE
- Definition of Done: works locally, happy path verified, no existing tests broken.
- Bug fixes MUST include a reproduction/verification step; payment/auth/data-deletion changes verified with extreme caution.
- Before every commit: `npx tsc --noEmit` + `npm run lint` must pass for touched files; never push failing strict-mode checks. Treat type errors as runtime errors.

## 7. PRE-CODE CHECKLIST
- [ ] Architecture: is frontend talking to the database directly? (reject if yes)
- [ ] Auth/Authz: auth checks present? least privilege? merchant scoping?
- [ ] Data protection: sensitive data encrypted? input validated? XSS/injection risks?
- [ ] Config: hardcoded credentials or secrets?
- [ ] Resilience: error handling + timeouts present?

# ZeePay Project Information

## Build Commands

- `npm run dev` - Start development server (http://localhost:5050)
- `npm run build` - Build for production
- `npm start` - Start production server (http://localhost:5050)
- `npm run lint` - Run ESLint

## Port

**This project is locked to port 5050.** Never run it on 3000-4999 — those ports are reserved for other work on this machine. The port is pinned in `package.json` `dev`/`start` scripts; do not remove the `--port 5050` flags or start the app with `next dev`/`next start` directly.

## SDK Build Commands

- `cd sdk && npm run build` - Build the TypeScript SDK

## Database Setup

1. Create a Supabase project
2. Run the schema from `src/lib/database/schema.sql` in the Supabase SQL editor
3. Set environment variables in `.env.local`

## Environment Variables

Required environment variables (see `.env.example`):
- `NEXT_PUBLIC_SUPABASE_URL` - Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` - Supabase anon key (RLS-denied; unused for data access)
- `SUPABASE_SERVICE_ROLE_KEY` - Supabase service role key (server-only)
- `JWT_SECRET` - Secret for JWT token generation
- `ENCRYPTION_KEY` - Key for encrypting sensitive data
- `CRON_SECRET` - Bearer token for `POST /api/v1/subscriptions/process-due` (required in ALL envs)
- `GROQ_API_KEY` / `GROQ_MODEL` / `GROQ_BASE_URL` - optional AI features
- `NODE_ENV` - Environment (development/production; production rejects dev-placeholder secrets)
- Optional provider endpoint overrides: `ECOCASH_BASE_URL`, `INNBUCKS_BASE_URL`, `OMARI_BASE_URL`, `ONEMONEY_BASE_URL`, `OPAY_BASE_URL`, `PALMPAY_BASE_URL`, `MTN_MOMO_BASE_URL`, `MPESA_BASE_URL`, `CASHAPP_BASE_URL`, `ZIMSWITCH_BASE_URL`, `CARD_PROCESSOR_BASE_URL` (Visa+MC). Precedence: merchant credential in DB → env var → public default.

## Key Architecture Patterns

### Provider Adapter Pattern
All payment providers implement the `PaymentProvider` interface defined in `src/lib/providers/interface.ts`. This allows adding new providers without changing the core payment engine.

### Idempotency
All create operations support idempotency keys to prevent duplicate charges. Implementation in `src/lib/utils/idempotency.ts`.

### State Machine
Payment state transitions are managed by a state machine in `src/lib/services/state-machine.ts` to ensure only valid transitions occur.

### Webhook Delivery
Webhooks are delivered with retries using exponential backoff. Signatures are verified using HMAC-SHA256. Implementation in `src/lib/webhooks/delivery.ts`.

### Provider plug-and-play (simulation mode)
Every provider adapter declares a `configSchema` (credential fields with `required`/`secret` flags). When a merchant has NOT saved credentials, `shouldSimulate()` in `src/lib/providers/base.ts` returns true and the provider answers with simulated results (PIN-prompt style: `processing` → `succeeded`). Saving credentials via `PUT /api/v1/provider-accounts` (AES-256-GCM into `merchant_provider_accounts`) switches the same code paths to the real gateway instantly. `GET /api/v1/provider-accounts` lists providers + config status; `POST` with `{action:'test'}` runs a health check; `DELETE` deactivates. Dashboard UI: Settings → Payment Providers tab. Live environment NEVER simulates.

Registered providers: mock, ecocash, innbucks, omari, onemoney, mtn-momo, mpesa, opay, palmpay, zelle, cashapp, visa, mastercard, zimswitch.

- `POST /api/v1/payments` resolves the provider via `paymentMethodId` → `payment_methods` → registry (mock when no method given).
- `POST /api/v1/checkout/:id/pay` accepts `paymentMethodId` + `customerPhone` (or `savedPaymentMethodId` for one-click). `GET /api/v1/checkout/:id` returns the public method catalogue and polls the provider once per request to resolve in-flight payments.
- `POST /api/v1/provider-webhooks/:provider` is the generic inbound receiver (EcoCash has its own correlator-keyed route that takes precedence).

### EcoCash Provider (real API)
`src/lib/providers/ecocash/ecocash-provider.ts` implements the real EcoCash developer API: Online Payments (Basic auth, `/payment/v1/transactions/amount/` + `/refund/`, lookup keyed on `endUserId`+`clientCorrelator`) for collections, and the shared EPG `/api/serviceRequest` endpoint (`X-Client-Id`/`X-Client-Secret` headers + channel API user) for disbursements — `ENTERPRISECASHINV2`, `CHANGEDISBURSEV2`, `MERCHTOSUBV2`, `EXTERNALTRANSACTIONLOOKUP`. Provider references encode `correlator|msisdn` for lookups. Merchant provider credentials live in `merchant_provider_accounts.credentials_encrypted` (AES-256-GCM via `src/lib/utils/crypto.ts`).

### Card Processing (ZimSwitch Online)
`src/lib/providers/cards/zimswitch-provider.ts` implements the ZimSwitch Online gateway API (ACI/OPE-style): `POST /v1/checkouts` → hosted COPYandPAY widget (low PCI scope), `GET /v1/checkouts/{id}/payment` verify, `POST /v1/payments/{id}` RF refunds, `createRegistration` tokenization + `/v1/registrations/{id}/payments` for recurring MIT debits. Auth: Bearer token + `entityId` — both issued by an acquiring bank. ZimSwitch Online handles domestic ZimSwitch cards + international Visa/Mastercard through one integration.

### Payouts / Disbursements
`src/lib/services/payout-service.ts` + `POST/GET /api/v1/payouts` (+`/payouts/:externalReference` lookup). `externalReference` is the idempotency key (unique per merchant).

### Subscriptions / Auto-Deduct
Recurring billing is implemented via **payment mandates** — standing authorizations the customer approves once, after which ZeePay debits automatically (including mobile money methods with no native recurring support). Service: `src/lib/services/subscription-service.ts`. Provider mandate methods: `createMandate`, `chargeMandate`, `revokeMandate` on the `PaymentProvider` interface. The billing engine runs via `POST /api/v1/subscriptions/process-due` (secured by `CRON_SECRET` env — required in ALL environments, schedule hourly). Mandate charges are idempotent per (subscription, billing_period, attempt): `subscription_charges.billing_period` + deterministic provider references prevent double-charging on billing-run retries; permanent failures (revoked/expired mandate) cancel immediately instead of retrying.

`POST /subscriptions/:id/approve` and `POST /saved-payment-methods/:id/activate` require a merchant API key (`X-API-Key`) and are merchant-scoped — call them from the merchant backend after the customer finishes provider authorization.

### Security helpers
- `src/lib/security/rate-limit.ts` — in-memory fixed-window limiter (`rateLimit`, `rateLimitExceeded`, `clientIp`). Applied to payments, refunds, payouts, subscriptions, register, checkout pay, simulator. Swap the Map for Redis when scaling horizontally.
- `src/lib/security/urls.ts` — `isPublicWebhookUrl` SSRF guard; enforced on webhook create/update.
- `src/lib/api/errors.ts` — `publicErrorMessage(error)` sanitises error responses (raw `error.message` must not reach clients).
- `next.config.ts` sets security headers (nosniff, SAMEORIGIN frame, Referrer-Policy, Permissions-Policy, HSTS).
- `/api/v1/simulator/*` requires a merchant API key; the dashboard simulator page has an API-key field (stored in `localStorage.zeepay_sim_apikey`).

### Product Catalogue (back store)
Merchants manage sellable products in ZeePay (`products` table, service: `src/lib/services/product-service.ts`) — ZeePay is the back store, the merchant's website is the front store. `GET /api/v1/products?activeOnly=true` is the pull endpoint storefronts call; `POST /api/v1/payments` accepts `productId` + `quantity` and resolves amount/currency server-side from the catalogue (price can't be tampered with from the front store). Create is idempotent on `externalReference` (merchant SKU). `payments.product_id` records which product a payment sold. Dashboard UI: `/dashboard/products`.

## Testing

Use the payment simulator at `/dashboard/simulator` to test payment scenarios without processing real money.

## API Documentation

- `docs/openapi.yaml` — OpenAPI spec (source of truth), served at `/openapi.yaml` via `src/app/openapi.yaml/route.ts` for codegen tools and AI agents
- `public/llms.txt` — agent-facing index served at `/llms.txt`
- `public/llms-full.txt` — full integration guide served at `/llms-full.txt` (endpoint shapes, recipes); keep it in sync when the API surface changes
- `sdk/AGENTS.md` — canonical integration recipe for AI agents using the SDK
