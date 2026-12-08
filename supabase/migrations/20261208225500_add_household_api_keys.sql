-- =============================================================================
-- Migration: Per-household API keys for self-service AI agent access (idempotent)
-- =============================================================================

create table if not exists public.household_api_keys (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null default 'Agent IA',
  key_prefix text not null,
  key_hash text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_household_api_keys_household_id
  on public.household_api_keys (household_id);

create index if not exists idx_household_api_keys_created_by
  on public.household_api_keys (created_by);

alter table public.household_api_keys enable row level security;

drop policy if exists "household_api_keys_select_member" on public.household_api_keys;
create policy "household_api_keys_select_member"
  on public.household_api_keys for select
  to authenticated
  using (private.is_household_member(household_id));

drop policy if exists "household_api_keys_insert_member" on public.household_api_keys;
create policy "household_api_keys_insert_member"
  on public.household_api_keys for insert
  to authenticated
  with check (
    private.is_household_member(household_id)
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists "household_api_keys_update_member" on public.household_api_keys;
create policy "household_api_keys_update_member"
  on public.household_api_keys for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

drop policy if exists "household_api_keys_delete_member" on public.household_api_keys;
create policy "household_api_keys_delete_member"
  on public.household_api_keys for delete
  to authenticated
  using (private.is_household_member(household_id));
