-- =============================================================================
-- À Table — Supabase PostgreSQL Schema
-- Mobile-exclusive French weekly meal planner & household grocery app
-- =============================================================================

-- gen_random_uuid() is built into PostgreSQL 13+ (no public extensions needed)

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  invited_email text not null,
  invited_by uuid references public.profiles (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now()
);

create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  color text not null default '#D95D39',
  unique (household_id, name)
);

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null,
  description text not null default '',
  servings int not null default 2 check (servings > 0),
  prep_time int not null default 15 check (prep_time >= 0),
  cook_time int not null default 20 check (cook_time >= 0),
  ingredients jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  rating int check (rating between 1 and 5),
  accent_color text not null default '#F3E5DC',
  emoji text not null default '🍽️',
  external_id text,
  source_url text,
  source_name text,
  status text not null default 'a_tester' check (status in ('a_tester', 'favorite', 'archivee', 'a_completer')),
  season text[] not null default '{}',
  effort text check (effort is null or effort in ('express', 'semaine', 'plaisir')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.recipe_tags (
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (recipe_id, tag_id)
);

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  planned_date date not null,
  meal_slot text not null default 'soir' check (meal_slot in ('midi', 'soir')),
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  servings_override int check (servings_override is null or servings_override > 0),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  quantity numeric null,
  unit text null,
  quantity_label text null,
  is_staple boolean not null default false,
  last_confirmed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, name)
);

create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  external_id text,
  name text not null,
  canonical_name text,
  quantity text not null default '',
  category text,
  source text,
  prep_notes text[] not null default '{}',
  sources text[] not null default '{}',
  needed_quantity numeric null,
  needed_unit text null,
  in_cart boolean not null default false,
  checked boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shopping_history (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  use_count int not null default 1,
  last_used_at timestamptz not null default now(),
  unique (household_id, name)
);

create table if not exists public.shopping_carts (
  household_id uuid primary key references public.households (id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'validated', 'processing', 'ordered')),
  validated_at timestamptz null,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Indexes
-- -----------------------------------------------------------------------------

create index if not exists idx_meal_plans_household_date
  on public.meal_plans (household_id, planned_date);

create index if not exists idx_shopping_history_household_use_count
  on public.shopping_history (household_id, use_count desc);

create index if not exists idx_recipes_household
  on public.recipes (household_id);

create unique index if not exists idx_recipes_household_external_id
  on public.recipes (household_id, external_id)
  where external_id is not null;

create index if not exists idx_shopping_items_household
  on public.shopping_items (household_id, checked, created_at desc);

create unique index if not exists idx_shopping_items_household_external_id
  on public.shopping_items (household_id, external_id)
  where external_id is not null;

create index if not exists idx_shopping_items_household_archived_checked_created
  on public.shopping_items (household_id, archived_at, checked, created_at);

create index if not exists idx_shopping_items_household_in_cart_archived
  on public.shopping_items (household_id, in_cart, archived_at);

create index if not exists idx_shopping_items_household_canonical_active
  on public.shopping_items (household_id, canonical_name)
  where archived_at is null;

create index if not exists idx_household_invitations_email_status
  on public.household_invitations (lower(invited_email), status);

create index if not exists idx_households_created_by
  on public.households (created_by);

create index if not exists idx_household_members_user_id
  on public.household_members (user_id);

create index if not exists idx_household_invitations_household_id
  on public.household_invitations (household_id);

create index if not exists idx_household_invitations_invited_by
  on public.household_invitations (invited_by);

create index if not exists idx_recipe_tags_tag_id
  on public.recipe_tags (tag_id);

create index if not exists idx_meal_plans_recipe_id
  on public.meal_plans (recipe_id);

-- -----------------------------------------------------------------------------
-- 3. Helper Functions & Triggers
-- -----------------------------------------------------------------------------

-- Checks whether the currently authenticated user belongs to a given household.
-- Placed in a non-exposed `private` schema so it cannot be called directly via the Data API.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_household_member(hid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.household_members hm
    where hm.household_id = hid
      and hm.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_household_member(uuid) from public, anon;
grant execute on function private.is_household_member(uuid) to authenticated;

-- Automatically updates updated_at on recipes modifications.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_recipes_updated_at on public.recipes;
create trigger trg_recipes_updated_at
  before update on public.recipes
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_pantry_items_updated_at on public.pantry_items;
create trigger trg_pantry_items_updated_at
  before update on public.pantry_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_shopping_items_updated_at on public.shopping_items;
create trigger trg_shopping_items_updated_at
  before update on public.shopping_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_shopping_carts_updated_at on public.shopping_carts;
create trigger trg_shopping_carts_updated_at
  before update on public.shopping_carts
  for each row
  execute function public.set_updated_at();

-- Handles new auth.users signups:
-- 1. Creates a public.profiles row
-- 2. Automatically accepts any pending household_invitations matching lower(new.email)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inv record;
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.profiles.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url);

  if new.email is not null then
    for inv in
      select id, household_id
      from public.household_invitations
      where lower(invited_email) = lower(new.email)
        and status = 'pending'
    loop
      insert into public.household_members (household_id, user_id, role)
      values (inv.household_id, new.id, 'member')
      on conflict (household_id, user_id) do nothing;

      update public.household_invitations
      set status = 'accepted'
      where id = inv.id;
    end loop;
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Prunes meal plans older than 4 ISO weeks (Monday of current week minus 28 days).
-- To schedule automatically in Supabase using pg_cron (run daily at 03:00 UTC):
--   create extension if not exists pg_cron;
--   select cron.schedule(
--     'prune-old-meal-plans',
--     '0 3 * * *',
--     $$ select public.prune_old_meal_plans(); $$
--   );
create or replace function public.prune_old_meal_plans()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.meal_plans
  where planned_date < (date_trunc('week', current_date)::date - interval '28 days');

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.prune_old_meal_plans() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Row-Level Security (RLS)
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invitations enable row level security;
alter table public.tags enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_tags enable row level security;
alter table public.meal_plans enable row level security;
alter table public.pantry_items enable row level security;
alter table public.shopping_items enable row level security;
alter table public.shopping_history enable row level security;
alter table public.shopping_carts enable row level security;

-- profiles: users can read/update their own profile, and read profiles of fellow household members
create policy "profiles_select_self_or_household"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.household_members hm_self
      join public.household_members hm_other
        on hm_self.household_id = hm_other.household_id
      where hm_self.user_id = (select auth.uid())
        and hm_other.user_id = profiles.id
    )
  );

create policy "profiles_insert_self"
  on public.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- households
create policy "households_select_member"
  on public.households for select
  to authenticated
  using (private.is_household_member(id) or created_by = (select auth.uid()));

create policy "households_insert_authenticated"
  on public.households for insert
  to authenticated
  with check (created_by = (select auth.uid()));

create policy "households_update_member"
  on public.households for update
  to authenticated
  using (private.is_household_member(id))
  with check (private.is_household_member(id));

create policy "households_delete_member"
  on public.households for delete
  to authenticated
  using (private.is_household_member(id));

-- household_members
create policy "household_members_select_member"
  on public.household_members for select
  to authenticated
  using (private.is_household_member(household_id));

create policy "household_members_insert_member_or_creator"
  on public.household_members for insert
  to authenticated
  with check (
    private.is_household_member(household_id)
    or (
      user_id = (select auth.uid())
      and exists (
        select 1 from public.households h
        where h.id = household_id and h.created_by = (select auth.uid())
      )
    )
  );

create policy "household_members_update_member"
  on public.household_members for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

create policy "household_members_delete_member"
  on public.household_members for delete
  to authenticated
  using (private.is_household_member(household_id) or user_id = (select auth.uid()));

-- household_invitations
create policy "household_invitations_select"
  on public.household_invitations for select
  to authenticated
  using (
    private.is_household_member(household_id)
    or lower(invited_email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

create policy "household_invitations_insert_member"
  on public.household_invitations for insert
  to authenticated
  with check (private.is_household_member(household_id));

create policy "household_invitations_update_member"
  on public.household_invitations for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

create policy "household_invitations_delete_member"
  on public.household_invitations for delete
  to authenticated
  using (private.is_household_member(household_id));

-- tags
create policy "tags_all_member"
  on public.tags for all
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

-- recipes
create policy "recipes_all_member"
  on public.recipes for all
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

-- recipe_tags
create policy "recipe_tags_all_member"
  on public.recipe_tags for all
  to authenticated
  using (
    exists (
      select 1 from public.recipes r
      where r.id = recipe_tags.recipe_id
        and private.is_household_member(r.household_id)
    )
  )
  with check (
    exists (
      select 1 from public.recipes r
      where r.id = recipe_tags.recipe_id
        and private.is_household_member(r.household_id)
    )
  );

-- meal_plans
create policy "meal_plans_all_member"
  on public.meal_plans for all
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

-- pantry_items
create policy "pantry_items_select_member"
  on public.pantry_items for select
  to authenticated
  using (private.is_household_member(household_id));

create policy "pantry_items_insert_member"
  on public.pantry_items for insert
  to authenticated
  with check (private.is_household_member(household_id));

create policy "pantry_items_update_member"
  on public.pantry_items for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

create policy "pantry_items_delete_member"
  on public.pantry_items for delete
  to authenticated
  using (private.is_household_member(household_id));

-- shopping_items
create policy "shopping_items_all_member"
  on public.shopping_items for all
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

-- shopping_history
create policy "shopping_history_all_member"
  on public.shopping_history for all
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

-- shopping_carts
create policy "shopping_carts_select_member"
  on public.shopping_carts for select
  to authenticated
  using (private.is_household_member(household_id));

create policy "shopping_carts_insert_member"
  on public.shopping_carts for insert
  to authenticated
  with check (private.is_household_member(household_id));

create policy "shopping_carts_update_member"
  on public.shopping_carts for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

create policy "shopping_carts_delete_member"
  on public.shopping_carts for delete
  to authenticated
  using (private.is_household_member(household_id));
