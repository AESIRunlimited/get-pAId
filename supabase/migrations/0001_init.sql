-- GET pAId — initial schema: projects, intake, scans, unified plans, stripe connections,
-- executions/audit, self-billing. All user-scoped tables enforce RLS with auth.uid() = user_id.
-- Execution: Supabase SQL editor or `supabase db push`.

create extension if not exists "pgcrypto";

-- =========================================================
-- 1. projects
-- =========================================================
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  source_type text not null check (source_type in ('github_repo', 'snapshot')),
  source_ref text,                      -- "owner/repo@branch" for github_repo; snapshot label otherwise
  snapshot_files jsonb,                 -- [{path, content}] for snapshot imports
  detected_frameworks jsonb not null default '[]'::jsonb,
  inferred_business_model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_id);

-- =========================================================
-- 2. questionnaire_sessions & questionnaire_answers
-- =========================================================
create table if not exists public.questionnaire_sessions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  current_category text,
  visited_categories jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id)
);

create table if not exists public.questionnaire_answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.questionnaire_sessions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  question_id text not null,
  value jsonb not null,                 -- string | string[] | number | boolean
  updated_at timestamptz not null default now(),
  unique (session_id, question_id)
);
create index if not exists answers_session_idx on public.questionnaire_answers (session_id);

-- =========================================================
-- 3. scan_runs
-- =========================================================
create table if not exists public.scan_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  file_count integer not null default 0,
  scanned_paths jsonb not null default '[]'::jsonb,
  stripe_sdk_version text,
  stripe_api_version text,
  signals jsonb not null default '{}'::jsonb,     -- CodeScanSignals
  gaps jsonb not null default '[]'::jsonb,        -- CapabilityGap[]
  findings jsonb not null default '[]'::jsonb,    -- detailed AST findings
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists scan_runs_project_idx on public.scan_runs (project_id, created_at desc);

-- =========================================================
-- 4. unified_plans & plan_action_items
-- =========================================================
create table if not exists public.unified_plans (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null default 1,
  summary text,
  features jsonb not null default '[]'::jsonb,    -- resolved feature list (intake + code gaps merged)
  dependencies jsonb not null default '[]'::jsonb,
  conflicts jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  fee_breakdown jsonb not null default '{}'::jsonb,
  estimated_minutes integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists unified_plans_project_idx on public.unified_plans (project_id, created_at desc);

create table if not exists public.plan_action_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.unified_plans (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seq integer not null,
  kind text not null check (kind in ('stripe_resource', 'code_change', 'config')),
  title text not null,
  detail jsonb not null default '{}'::jsonb,
  depends_on jsonb not null default '[]'::jsonb,
  estimated_minutes integer not null default 0,
  approval_state text not null default 'pending' check (approval_state in ('pending', 'approved', 'rejected')),
  approved_platform text check (approved_platform in ('web', 'android')),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists plan_items_plan_idx on public.plan_action_items (plan_id, seq);

-- =========================================================
-- 5. stripe_connections (AES-256-GCM token vault)
-- =========================================================
create table if not exists public.stripe_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  stripe_user_id text not null,            -- acct_...
  livemode boolean not null default false,
  scope text not null default 'read_write',
  encrypted_access_token text not null,
  encrypted_refresh_token text,
  status text not null default 'active' check (status in ('active', 'revoked', 'error')),
  connected_platform text not null default 'web' check (connected_platform in ('web', 'android')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id)
);
create index if not exists stripe_connections_user_idx on public.stripe_connections (user_id);

-- =========================================================
-- 6. execution_batches, execution_step_logs, audit_logs
-- =========================================================
create table if not exists public.execution_batches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null references public.unified_plans (id) on delete cascade,
  connection_id uuid not null references public.stripe_connections (id),
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
  livemode boolean not null default false,
  total_steps integer not null default 0,
  completed_steps integer not null default 0,
  failed_steps integer not null default 0,
  github_pr_url text,
  patch_bundle_markdown text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists execution_batches_project_idx on public.execution_batches (project_id, created_at desc);

create table if not exists public.execution_step_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.execution_batches (id) on delete cascade,
  seq integer not null,
  step_kind text not null,
  title text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'succeeded', 'failed', 'skipped', 'retrying')),
  attempt integer not null default 1,
  idempotency_key text,
  provisioned_resource_ids jsonb not null default '[]'::jsonb,   -- prod_/price_/we_/feat_ IDs
  secret_reveal_token text,                                      -- one-time reveal handle; raw whsec_ never stored
  error text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists step_logs_batch_idx on public.execution_step_logs (batch_id, seq);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  action text not null,
  actor_platform text not null default 'web' check (actor_platform in ('web', 'android', 'system')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_user_idx on public.audit_logs (user_id, created_at desc);

-- One-time secret reveals: stores encrypted whsec_ payloads with a consume flag.
create table if not exists public.secret_reveals (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.execution_batches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null,
  encrypted_payload text not null,
  revealed_at timestamptz,
  consumed boolean not null default false,
  created_at timestamptz not null default now()
);

-- =========================================================
-- 7. Self-billing: billing_customers, user_entitlements, usage_periods, stripe_webhook_events
-- =========================================================
create table if not exists public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  stripe_customer_id text not null,
  plan text not null default 'free' check (plan in ('free', 'pro', 'studio')),
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'annual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entitlement_key text not null,
  source text not null default 'stripe_entitlements',
  livemode boolean not null default false,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (user_id, entitlement_key, livemode)
);

create table if not exists public.usage_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null,
  period_end date not null,
  metric text not null,
  used integer not null default 0,
  quota integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (user_id, period_start, metric)
);

create table if not exists public.stripe_webhook_events (
  id text primary key,                    -- Stripe event id (evt_...)
  type text not null,
  livemode boolean not null default false,
  payload jsonb not null,
  processed_at timestamptz,
  processing_error text,
  received_at timestamptz not null default now()
);

-- =========================================================
-- Row Level Security
-- =========================================================
alter table public.projects enable row level security;
alter table public.questionnaire_sessions enable row level security;
alter table public.questionnaire_answers enable row level security;
alter table public.scan_runs enable row level security;
alter table public.unified_plans enable row level security;
alter table public.plan_action_items enable row level security;
alter table public.stripe_connections enable row level security;
alter table public.execution_batches enable row level security;
alter table public.execution_step_logs enable row level security;
alter table public.audit_logs enable row level security;
alter table public.secret_reveals enable row level security;
alter table public.billing_customers enable row level security;
alter table public.user_entitlements enable row level security;
alter table public.usage_periods enable row level security;
alter table public.stripe_webhook_events enable row level security;

-- User-scoped policies: owner-only access. Service role bypasses RLS for webhooks/executions.
-- Drop-then-create keeps the migration idempotent for partial prior runs.
do $$
declare t text;
begin
  foreach t in array array[
    'projects', 'questionnaire_sessions', 'questionnaire_answers', 'scan_runs',
    'unified_plans', 'plan_action_items', 'stripe_connections', 'execution_batches',
    'execution_step_logs', 'audit_logs', 'secret_reveals', 'billing_customers',
    'user_entitlements', 'usage_periods'
  ]
  loop
    execute format('drop policy if exists %I on public.%I;', t || '_owner_all', t);
  end loop;
end $$;

create policy projects_owner_all on public.projects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy questionnaire_sessions_owner_all on public.questionnaire_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy questionnaire_answers_owner_all on public.questionnaire_answers
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy scan_runs_owner_all on public.scan_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy unified_plans_owner_all on public.unified_plans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy plan_action_items_owner_all on public.plan_action_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy stripe_connections_owner_all on public.stripe_connections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy execution_batches_owner_all on public.execution_batches
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy execution_step_logs_owner_all on public.execution_step_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy audit_logs_owner_all on public.audit_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy secret_reveals_owner_all on public.secret_reveals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy billing_customers_owner_all on public.billing_customers
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy user_entitlements_owner_all on public.user_entitlements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy usage_periods_owner_all on public.usage_periods
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- stripe_webhook_events is written by the service-role webhook handler only.
drop policy if exists stripe_webhook_events_service_insert on public.stripe_webhook_events;
drop policy if exists stripe_webhook_events_service_update on public.stripe_webhook_events;
create policy stripe_webhook_events_service_insert on public.stripe_webhook_events
  for insert with check (true);
create policy stripe_webhook_events_service_update on public.stripe_webhook_events
  for update using (true) with check (true);

-- updated_at touch triggers
create or replace function public.touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'questionnaire_sessions', 'stripe_connections', 'billing_customers', 'usage_periods'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I;', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at();',
      t || '_touch', t
    );
  end loop;
end $$;
