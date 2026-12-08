-- =============================================================================
-- Migration: Add Muse meal_plans & shopping_items metadata (idempotent)
-- =============================================================================

-- 1. public.meal_plans: external_id + partial unique index
alter table public.meal_plans
  add column if not exists external_id text;

create unique index if not exists idx_meal_plans_household_external_id
  on public.meal_plans (household_id, external_id)
  where external_id is not null;

-- 2. public.shopping_items: external_id, category, source, archived_at, updated_at
alter table public.shopping_items
  add column if not exists external_id text,
  add column if not exists category text,
  add column if not exists source text,
  add column if not exists archived_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_shopping_items_household_external_id
  on public.shopping_items (household_id, external_id)
  where external_id is not null;

create index if not exists idx_shopping_items_household_archived_checked_created
  on public.shopping_items (household_id, archived_at, checked, created_at);

-- Reuse existing public.set_updated_at() trigger function
drop trigger if exists trg_shopping_items_updated_at on public.shopping_items;
create trigger trg_shopping_items_updated_at
  before update on public.shopping_items
  for each row
  execute function public.set_updated_at();
