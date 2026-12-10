-- =============================================================================
-- Migration: Cleanup pantry statuses & contradictory shopping columns,
--            rename forced_to_buy -> in_cart, and reset operational data
--            (preserves users, profiles, households, members, invitations,
--             API keys, recipes, tags, and recipe_tags).
-- =============================================================================

-- 1. Log BEFORE counts & clear operational tables (never touches recipes/auth/households/keys)
do $$
declare
  v_recipes int;
  v_meal_plans int;
  v_shopping_items int;
  v_shopping_history int;
  v_pantry_items int;
begin
  select count(*) into v_recipes from public.recipes;
  select count(*) into v_meal_plans from public.meal_plans;
  select count(*) into v_shopping_items from public.shopping_items;
  select count(*) into v_shopping_history from public.shopping_history;
  select count(*) into v_pantry_items from public.pantry_items;

  raise notice 'BEFORE cleanup: recipes=%, meal_plans=%, shopping_items=%, shopping_history=%, pantry_items=%',
    v_recipes, v_meal_plans, v_shopping_items, v_shopping_history, v_pantry_items;

  delete from public.meal_plans;
  delete from public.shopping_items;
  delete from public.shopping_history;
  delete from public.pantry_items;
end;
$$;

-- 2. Remove obsolete pantry_items.status column & its index/constraint
--    Presence of a row in public.pantry_items = product is in "Mes produits" (no intermediate status).
drop index if exists public.idx_pantry_items_household_status;

alter table public.pantry_items
  drop column if exists status;

-- 3. Clean up public.shopping_items:
--    - Remove redundant availability & pantry_item_id columns/indexes/FKs
--    - Rename forced_to_buy -> in_cart (idempotent)
drop index if exists public.idx_shopping_items_household_availability_archived;
drop index if exists public.idx_shopping_items_pantry_item_id;

alter table public.shopping_items
  drop column if exists availability,
  drop column if exists pantry_item_id;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'shopping_items'
      and column_name = 'forced_to_buy'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'shopping_items'
      and column_name = 'in_cart'
  ) then
    alter table public.shopping_items
      rename column forced_to_buy to in_cart;
  end if;
end;
$$;

alter table public.shopping_items
  add column if not exists in_cart boolean not null default false;

create index if not exists idx_shopping_items_household_in_cart_archived
  on public.shopping_items (household_id, in_cart, archived_at);

-- 4. Log AFTER counts to confirm operational reset and recipe preservation
do $$
declare
  v_recipes int;
  v_meal_plans int;
  v_shopping_items int;
  v_shopping_history int;
  v_pantry_items int;
begin
  select count(*) into v_recipes from public.recipes;
  select count(*) into v_meal_plans from public.meal_plans;
  select count(*) into v_shopping_items from public.shopping_items;
  select count(*) into v_shopping_history from public.shopping_history;
  select count(*) into v_pantry_items from public.pantry_items;

  raise notice 'AFTER cleanup: recipes=%, meal_plans=%, shopping_items=%, shopping_history=%, pantry_items=%',
    v_recipes, v_meal_plans, v_shopping_items, v_shopping_history, v_pantry_items;
end;
$$;
