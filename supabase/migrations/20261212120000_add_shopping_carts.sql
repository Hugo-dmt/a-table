-- =============================================================================
-- À Table — Shopping Cart Validation Status (draft -> validated -> processing -> ordered)
-- Allows a household to validate its cart in-app so the Muse / MCP agent can
-- detect validated carts via GET /cart and update progress via PATCH /cart.
-- =============================================================================

create table if not exists public.shopping_carts (
  household_id uuid primary key references public.households (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'validated', 'processing', 'ordered')),
  validated_at timestamptz null,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_shopping_carts_updated_at on public.shopping_carts;
create trigger trg_shopping_carts_updated_at
  before update on public.shopping_carts
  for each row
  execute function public.set_updated_at();

alter table public.shopping_carts enable row level security;

drop policy if exists "shopping_carts_select_member" on public.shopping_carts;
create policy "shopping_carts_select_member"
  on public.shopping_carts for select
  to authenticated
  using (private.is_household_member(household_id));

drop policy if exists "shopping_carts_insert_member" on public.shopping_carts;
create policy "shopping_carts_insert_member"
  on public.shopping_carts for insert
  to authenticated
  with check (private.is_household_member(household_id));

drop policy if exists "shopping_carts_update_member" on public.shopping_carts;
create policy "shopping_carts_update_member"
  on public.shopping_carts for update
  to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));

drop policy if exists "shopping_carts_delete_member" on public.shopping_carts;
create policy "shopping_carts_delete_member"
  on public.shopping_carts for delete
  to authenticated
  using (private.is_household_member(household_id));
