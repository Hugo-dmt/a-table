-- =============================================================================
-- Migration: Add Muse cookbook metadata columns to public.recipes (idempotent)
-- =============================================================================

alter table public.recipes
  add column if not exists external_id text,
  add column if not exists source_url text,
  add column if not exists source_name text,
  add column if not exists status text not null default 'a_tester',
  add column if not exists season text[] not null default '{}',
  add column if not exists effort text,
  add column if not exists notes text not null default '';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'recipes_status_check'
      and conrelid = 'public.recipes'::regclass
  ) then
    alter table public.recipes
      add constraint recipes_status_check
      check (status in ('a_tester', 'favorite', 'archivee', 'a_completer'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'recipes_effort_check'
      and conrelid = 'public.recipes'::regclass
  ) then
    alter table public.recipes
      add constraint recipes_effort_check
      check (effort is null or effort in ('express', 'semaine', 'plaisir'));
  end if;
end;
$$;

create unique index if not exists idx_recipes_household_external_id
  on public.recipes (household_id, external_id)
  where external_id is not null;
