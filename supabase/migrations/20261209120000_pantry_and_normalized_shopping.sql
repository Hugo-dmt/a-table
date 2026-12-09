-- =============================================================================
-- Migration: Pantry items ("En cuisine") & normalized shopping_items (idempotent)
-- =============================================================================

-- 1. public.pantry_items
create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  quantity numeric null,
  unit text null,
  quantity_label text null,
  status text not null default 'dispo' check (status in ('dispo', 'bientot_fini', 'fini')),
  is_staple boolean not null default true,
  last_confirmed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, name)
);

-- Index for filtering household pantry by status
create index if not exists idx_pantry_items_household_status
  on public.pantry_items (household_id, status);

-- Updated_at trigger reusing public.set_updated_at()
drop trigger if exists trg_pantry_items_updated_at on public.pantry_items;
create trigger trg_pantry_items_updated_at
  before update on public.pantry_items
  for each row
  execute function public.set_updated_at();

-- Enable Row-Level Security on public.pantry_items
alter table public.pantry_items enable row level security;

drop policy if exists "pantry_items_select_member" on public.pantry_items;
create policy "pantry_items_select_member"
  on public.pantry_items for select
  to authenticated
  using (private.is_household_member(household_id));

drop policy if exists "pantry_items_insert_member" on public.pantry_items;
create policy "pantry_items_insert_member"
  on public.pantry_items for insert
  to authenticated
  with check (private.is_household_member(household_id));

drop policy if exists "pantry_items_update_member" on public.pantry_items;
create policy "pantry_items_update_member"
  on public.pantry_items for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

drop policy if exists "pantry_items_delete_member" on public.pantry_items;
create policy "pantry_items_delete_member"
  on public.pantry_items for delete
  to authenticated
  using (private.is_household_member(household_id));

-- 2. public.shopping_items: normalized & pantry-aware columns
alter table public.shopping_items
  add column if not exists canonical_name text,
  add column if not exists prep_notes text[] not null default '{}',
  add column if not exists sources text[] not null default '{}',
  add column if not exists availability text not null default 'a_acheter'
    check (availability in ('a_acheter', 'deja_en_cuisine')),
  add column if not exists pantry_item_id uuid null
    references public.pantry_items (id) on delete set null,
  add column if not exists needed_quantity numeric null,
  add column if not exists needed_unit text null,
  add column if not exists forced_to_buy boolean not null default false;

-- Helpful indexes on shopping_items
create index if not exists idx_shopping_items_household_availability_archived
  on public.shopping_items (household_id, availability, archived_at);

create index if not exists idx_shopping_items_household_canonical_active
  on public.shopping_items (household_id, canonical_name)
  where archived_at is null;
