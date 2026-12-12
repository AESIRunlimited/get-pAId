# GET pAId — Stripe Account Copilot

Dark, sleek, futuristic control plane that unites a **26-question / 11-category business intake**, a **deterministic AST code scanner**, an **approval-gated Stripe Connect execution engine**, and **self-billing** (Free / Pro / Studio) via Stripe Checkout, Portal, and Entitlements.

## Stack ($0-cost)

| Layer      | Choice |
|------------|--------|
| App        | Next.js 14 (App Router) + TypeScript strict |
| Styling    | Tailwind CSS v4 (void-black / royal-blue / cyan tokens in `globals.css`) |
| Database   | Supabase PostgreSQL + RLS (`auth.uid() = user_id`) |
| Auth       | Supabase Auth JWT — every `/api/v1/*` route accepts `Authorization: Bearer <jwt>` |
| 3D         | Three.js + @react-three/fiber with 2D / reduced-motion / Lite-Mode fallback |
| Payments   | Stripe SDK — Connect OAuth, idempotent provisioning, webhook receiver |
| AI         | Optional OpenRouter / Google AI Studio fallback (deterministic engines never depend on it) |

## Quick start

1. **Supabase (free):** create a project at [supabase.com](https://supabase.com), then run
   `supabase/migrations/0001_init.sql` in the SQL editor (or `supabase db push`).
2. **Stripe (test keys):** create a Stripe account; take `sk_test_…`, `pk_test_…`.
   - For Connect OAuth: enable Connect, copy the client ID (`ca_…`), set the redirect URI.
   - For self-billing: create Pro/Studio monthly + annual prices and copy the `price_…` IDs.
   - Add a webhook endpoint → `https://your-domain/api/v1/webhooks/stripe` with events:
     `entitlements.active_entitlement_summary.updated`, `customer.subscription.*`, `checkout.session.completed`.
3. **Env:** `cp .env.example .env.local` and fill values. Generate secrets:
   ```bash
   openssl rand -hex 32   # TOKEN_VAULT_KEY
   openssl rand -hex 32   # OAUTH_STATE_SECRET
   ```
4. **Run:** `npm install && npm run dev` → http://localhost:3000
5. **Deploy:** import the repo into Vercel (free tier) and set the same env vars.

## Pipeline

`/dashboard` → import GitHub repo or snapshot → `/projects/[id]/intake` (26 questions,
auto-save, conflict/fee telemetry) → `/projects/[id]/audit` (deterministic scan +
Stripe Connect OAuth) → `/projects/[id]/approvals` (per-step approvals, Live-Mode
confirmation) → `/projects/[id]/executions` (SSE progress, one-time `whsec_` reveal,
retries, GitHub PR / `.patch` download).

## Safety invariants

- **Test Mode is the default** for every Stripe write; Live Mode requires `confirmLivemode=true`
  at OAuth start *and* at execution start.
- Access/refresh tokens: AES-256-GCM (`v1.iv.tag.ciphertext`) in `stripe_connections`.
- Webhook secrets (`whsec_…`) are captured once, encrypted, never logged, revealed once.
- Webhook receiver verifies signatures and deduplicates by event ID (`stripe_webhook_events`).
- Execution uses deterministic idempotency keys: `getpaid_<sha256(userId|projectId|itemId)>`.
- Every `/api/v1/*` route is Bearer-JWT-first — the exact contract a Kotlin + Jetpack Compose
  client consumes. OpenAPI 3.1 spec is served at `/api/v1/openapi.json`.

## Engines (deterministic, no LLM in the loop)

- `src/lib/questionnaire/` — catalog (26 Q / 11 categories), `showWhen` visibility,
  transitive dependency resolution, conflict vs warning rules, US fee estimation.
- `src/lib/scanner/` — TypeScript compiler AST + Python/manifest pattern checks →
  `CodeScanSignals` + prioritized `CapabilityGap`s.
- `src/lib/execution/` — step runner against `stripeAccount`, patch bundle generator,
  GitHub PR creation.
- `src/lib/plan/` — merges intake features + code gaps into a dependency-ordered plan.
