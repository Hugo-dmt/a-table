-- =============================================================================
-- Migration: Normalize existing recipe ingredients & deduplicate active
-- shopping_items (idempotent, never invents pantry_items rows)
-- =============================================================================

-- Session-local helper: canonicalize a single ingredient name and extract prep_note
create or replace function pg_temp.canonicalize_ingredient_name(
  p_raw_name text,
  p_existing_prep text default null
)
returns table (canonical_name text, prep_note text, extracted_unit text)
language plpgsql
as $$
declare
  v_work text;
  v_notes text[] := '{}';
  v_extracted_unit text := null;
  v_lower text;
  v_match text[];
  v_pat text;
  v_patterns text[] := array[
    '\mcoup[ée]e?s?\s+en\s+deux\M',
    '\mcoup[ée]e?s?\s+en\s+quatre\M',
    '\mcoup[ée]e?s?\s+en\s+d[ée]s\M',
    '\mcoup[ée]e?s?\s+en\s+rondelles\M',
    '\mcoup[ée]e?s?\s+en\s+lamelles\M',
    '\mcoup[ée]e?s?\s+en\s+morceaux\M',
    '\men\s+fleurettes\M',
    '\men\s+rondelles\M',
    '\men\s+lamelles\M',
    '\men\s+julienne\M',
    '\men\s+brunoise\M',
    '\men\s+quartiers\M',
    '\men\s+morceaux\M',
    '\men\s+tranches\M',
    '\men\s+bloc\M',
    '\men\s+d[ée]s\M',
    '\mr[âa]p[ée]e?s?\M',
    '\m[ée]minc[ée]e?s?\M',
    '\mhach[ée]e?s?\M',
    '\mfondue?s?\M',
    '\mgrill[ée]e?s?\M',
    '\mconcass[ée]e?s?\M',
    '\mpress[ée]e?s?\M',
    '\m[ée]cras[ée]e?s?\M',
    '\mcisel[ée]e?s?\M',
    '\mpel[ée]e?s?\M',
    '\md[ée]noyaut[ée]e?s?\M',
    '\m[ée]goutt[ée]e?s?\M'
  ];
  v_dedup text[] := '{}';
  v_n text;
begin
  v_work := trim(regexp_replace(replace(replace(coalesce(p_raw_name, ''), '’', ''''), '`', ''''), '\s+', ' ', 'g'));

  if p_existing_prep is not null and trim(p_existing_prep) <> '' then
    v_notes := array_append(v_notes, trim(regexp_replace(p_existing_prep, '\s+', ' ', 'g')));
  end if;

  foreach v_pat in array v_patterns loop
    v_match := regexp_match(v_work, v_pat, 'i');
    if v_match is not null then
      v_notes := array_append(v_notes, lower(trim(v_match[1])));
      v_work := regexp_replace(v_work, v_pat, ' ', 'gi');
    end if;
  end loop;

  if v_work ~* '^gousses?\s+d''ail$' then
    v_work := 'ail';
    v_extracted_unit := 'gousses';
  end if;

  v_work := trim(regexp_replace(regexp_replace(regexp_replace(v_work, '\(\s*\)', ' ', 'g'), '\s*,\s*', ' ', 'g'), '\s+', ' ', 'g'));
  v_work := trim(regexp_replace(v_work, '\s*-\s*$', '', 'g'));

  v_lower := lower(v_work);

  -- Global canonical aliases (matching src/lib/ingredients.ts)
  v_lower := case v_lower
    when 'chicon' then 'endives'
    when 'chicons' then 'endives'
    when 'endive' then 'endives'
    when 'oignon' then 'oignons'
    when 'oignon jaune' then 'oignons'
    when 'oignons jaunes' then 'oignons'
    when 'tomate' then 'tomates'
    when 'tomate cerise' then 'tomates cerises'
    when 'courgette' then 'courgettes'
    when 'carotte' then 'carottes'
    when 'poivron' then 'poivrons'
    when 'citron' then 'citrons'
    when 'citron jaune' then 'citrons'
    when 'citrons jaunes' then 'citrons'
    when 'echalote' then 'échalotes'
    when 'echalotes' then 'échalotes'
    when 'échalote' then 'échalotes'
    when 'oeuf' then 'œufs'
    when 'oeufs' then 'œufs'
    when 'œuf' then 'œufs'
    when 'oeuf bio' then 'œufs'
    when 'oeufs bio' then 'œufs'
    when 'œuf bio' then 'œufs'
    when 'œufs bio' then 'œufs'
    when 'pomme de terre' then 'pommes de terre'
    when 'pois chiche' then 'pois chiches'
    when 'champignon de paris' then 'champignons de Paris'
    when 'champignons de paris' then 'champignons de Paris'
    when 'pignon de pin' then 'pignons de pin'
    when 'pignon' then 'pignons de pin'
    when 'pignons' then 'pignons de pin'
    when 'herbe de provence' then 'herbes de Provence'
    when 'herbes de provence' then 'herbes de Provence'
    when 'moutarde de dijon' then 'moutarde de Dijon'
    when 'parmesan reggiano' then 'parmesan'
    when 'parmigiano reggiano' then 'parmesan'
    when 'huile d''olive extra vierge' then 'huile d''olive'
    when 'huile d''olive vierge extra' then 'huile d''olive'
    when 'sel fin' then 'sel'
    when 'gros sel' then 'sel'
    when 'poivre noir' then 'poivre'
    when 'poivre du moulin' then 'poivre'
    when 'poivre gris' then 'poivre'
    when 'avocat' then 'avocats'
    when 'portobello' then 'portobellos'
    when 'creme fraiche' then 'crème fraîche'
    else
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(v_lower, '\mde provence\M', 'de Provence', 'gi'),
              '\mde paris\M', 'de Paris', 'gi'
            ),
            '\mde dijon\M', 'de Dijon', 'gi'
          ),
          '\mde bayonne\M', 'de Bayonne', 'gi'
        ),
        '\mde parme\M', 'de Parme', 'gi'
      )
  end;

  -- Deduplicate prep notes preserving order
  foreach v_n in array v_notes loop
    if v_n <> '' and not (lower(v_n) = any(select lower(x) from unnest(v_dedup) as x)) then
      v_dedup := array_append(v_dedup, v_n);
    end if;
  end loop;

  canonical_name := coalesce(nullif(v_lower, ''), lower(trim(coalesce(p_raw_name, ''))));
  prep_note := case when coalesce(array_length(v_dedup, 1), 0) > 0 then array_to_string(v_dedup, ', ') else null end;
  extracted_unit := v_extracted_unit;
  return next;
end;
$$;

-- Session-local helper: check whether a canonical ingredient is a common kitchen staple
create or replace function pg_temp.is_assumed_pantry_staple(p_canonical text)
returns boolean
language sql
immutable
as $$
  select lower(coalesce(p_canonical, '')) = any(array[
    'sel',
    'poivre',
    'huile d''olive',
    'huile de tournesol',
    'huile de colza',
    'huile de sésame',
    'huile de sesame',
    'vinaigre',
    'vinaigre balsamique',
    'vinaigre de cidre',
    'farine',
    'sucre',
    'herbes de provence',
    'origan',
    'thym',
    'laurier',
    'paprika',
    'cumin',
    'curry',
    'curcuma',
    'cannelle',
    'muscade',
    'piment',
    'sauce soja',
    'moutarde',
    'moutarde à l''ancienne',
    'moutarde de dijon',
    'miel'
  ]);
$$;

-- =============================================================================
-- Part A: Normalize existing public.recipes.ingredients JSONB
-- =============================================================================
do $$
declare
  rec record;
  elem jsonb;
  v_new_ingredients jsonb;
  v_raw_name text;
  v_parts text[];
  v_part text;
  v_part_idx int;
  v_canon record;
  v_unit text;
  v_item jsonb;
  v_pantry_assumed boolean;
  v_base_id text;
  v_idx int;
begin
  for rec in
    select id, ingredients
    from public.recipes
    where jsonb_typeof(ingredients) = 'array'
      and jsonb_array_length(ingredients) > 0
  loop
    v_new_ingredients := '[]'::jsonb;
    v_idx := 0;

    for elem in select value from jsonb_array_elements(rec.ingredients) loop
      v_idx := v_idx + 1;
      v_raw_name := trim(regexp_replace(coalesce(elem ->> 'name', ''), '\s+', ' ', 'g'));
      if v_raw_name = '' then
        continue;
      end if;

      v_base_id := coalesce(nullif(trim(elem ->> 'id'), ''), 'ing-' || v_idx::text);

      -- Split known compound phrases ("sel et poivre", "sel & poivre", "thym et laurier", etc.)
      if v_raw_name ~* '^\s*(sel\s*(et|&|,|/)\s*poivre(\s+(noir|du\s+moulin))?|poivre\s*(et|&|,|/)\s*sel|thym\s*(et|&)\s*laurier|ail\s*(et|&)\s*(oignons?|persil|fines\s+herbes|thym)|huile(\s+d[''’]olive)?\s*(et|&)\s*vinaigre(\s+\w+)?)\s*$' then
        v_parts := regexp_split_to_array(v_raw_name, '\s*(?:\met\M|&|,|/)\s*', 'i');
      else
        v_parts := array[v_raw_name];
      end if;

      v_part_idx := 0;
      foreach v_part in array v_parts loop
        v_part := trim(v_part);
        if v_part = '' then
          continue;
        end if;
        v_part_idx := v_part_idx + 1;

        select * into v_canon
        from pg_temp.canonicalize_ingredient_name(v_part, elem ->> 'prep_note');

        v_unit := coalesce(nullif(trim(elem ->> 'unit'), ''), v_canon.extracted_unit, '');

        if elem ? 'pantry_assumed' and jsonb_typeof(elem -> 'pantry_assumed') = 'boolean' then
          v_pantry_assumed := (elem ->> 'pantry_assumed')::boolean;
        else
          v_pantry_assumed := pg_temp.is_assumed_pantry_staple(v_canon.canonical_name);
        end if;

        -- Preserve numeric quantity & unit unchanged, normalize name/prep_note/pantry_assumed
        v_item := jsonb_build_object(
          'id', case when array_length(v_parts, 1) > 1 then v_base_id || '-' || v_part_idx::text else v_base_id end,
          'name', v_canon.canonical_name,
          'quantity', coalesce(elem -> 'quantity', 'null'::jsonb),
          'unit', v_unit,
          'prep_note', case when v_canon.prep_note is not null then to_jsonb(v_canon.prep_note) else 'null'::jsonb end,
          'optional', coalesce((elem ->> 'optional')::boolean, false),
          'alternative_name', case when elem ? 'alternative_name' and elem ->> 'alternative_name' is not null then to_jsonb(elem ->> 'alternative_name') else 'null'::jsonb end,
          'pantry_assumed', v_pantry_assumed
        );

        v_new_ingredients := v_new_ingredients || jsonb_build_array(v_item);
      end loop;
    end loop;

    if v_new_ingredients is distinct from rec.ingredients then
      update public.recipes
      set ingredients = v_new_ingredients
      where id = rec.id;
    end if;
  end loop;
end;
$$;

-- =============================================================================
-- Part B: Backfill canonical_name & availability, then merge active duplicates
--         on public.shopping_items (never invents pantry_items rows)
-- =============================================================================
do $$
declare
  item_rec record;
  v_canon record;
  v_prep_notes text[];
  v_sources text[];
  dup_group record;
  v_survivor_id uuid;
  v_merged_qty numeric;
  v_merged_checked boolean;
  v_merged_sources text[];
  v_merged_preps text[];
begin
  -- 1. Populate canonical_name, availability, prep_notes, sources on active rows
  for item_rec in
    select id, name, source, prep_notes, sources, availability
    from public.shopping_items
    where archived_at is null
      and canonical_name is null
  loop
    select * into v_canon
    from pg_temp.canonicalize_ingredient_name(item_rec.name, null);

    v_prep_notes := coalesce(item_rec.prep_notes, '{}');
    if v_canon.prep_note is not null
       and not (lower(v_canon.prep_note) = any(select lower(x) from unnest(v_prep_notes) as x)) then
      v_prep_notes := array_append(v_prep_notes, v_canon.prep_note);
    end if;

    v_sources := coalesce(item_rec.sources, '{}');
    if item_rec.source is not null and trim(item_rec.source) <> ''
       and not (lower(trim(item_rec.source)) = any(select lower(x) from unnest(v_sources) as x)) then
      v_sources := array_append(v_sources, trim(item_rec.source));
    end if;

    update public.shopping_items
    set canonical_name = v_canon.canonical_name,
        availability = coalesce(nullif(item_rec.availability, ''), 'a_acheter'),
        prep_notes = v_prep_notes,
        sources = v_sources
    where id = item_rec.id;
  end loop;

  -- 2. Merge obvious active duplicates sharing (household_id, lower(canonical_name), availability, needed_unit)
  for dup_group in
    select
      household_id,
      lower(canonical_name) as norm_name,
      availability,
      coalesce(needed_unit, '') as norm_unit,
      count(*) as cnt
    from public.shopping_items
    where archived_at is null
      and canonical_name is not null
    group by household_id, lower(canonical_name), availability, coalesce(needed_unit, '')
    having count(*) > 1
  loop
    -- Keep oldest row as survivor
    select id into v_survivor_id
    from public.shopping_items
    where archived_at is null
      and household_id = dup_group.household_id
      and lower(canonical_name) = dup_group.norm_name
      and availability = dup_group.availability
      and coalesce(needed_unit, '') = dup_group.norm_unit
    order by created_at asc, id asc
    limit 1;

    -- Sum needed_quantity when numeric, preserve checked via bool_or
    select
      case when count(needed_quantity) > 0 then sum(needed_quantity) else null end,
      bool_or(checked)
    into v_merged_qty, v_merged_checked
    from public.shopping_items
    where archived_at is null
      and household_id = dup_group.household_id
      and lower(canonical_name) = dup_group.norm_name
      and availability = dup_group.availability
      and coalesce(needed_unit, '') = dup_group.norm_unit;

    -- Union distinct sources across group
    select coalesce(array_agg(distinct s order by s), '{}')
    into v_merged_sources
    from (
      select unnest(sources) as s
      from public.shopping_items
      where archived_at is null
        and household_id = dup_group.household_id
        and lower(canonical_name) = dup_group.norm_name
        and availability = dup_group.availability
        and coalesce(needed_unit, '') = dup_group.norm_unit
    ) t
    where trim(s) <> '';

    -- Union distinct prep_notes across group
    select coalesce(array_agg(distinct p order by p), '{}')
    into v_merged_preps
    from (
      select unnest(prep_notes) as p
      from public.shopping_items
      where archived_at is null
        and household_id = dup_group.household_id
        and lower(canonical_name) = dup_group.norm_name
        and availability = dup_group.availability
        and coalesce(needed_unit, '') = dup_group.norm_unit
    ) t
    where trim(p) <> '';

    -- Update survivor row
    update public.shopping_items
    set needed_quantity = v_merged_qty,
        checked = v_merged_checked,
        sources = v_merged_sources,
        prep_notes = v_merged_preps
    where id = v_survivor_id;

    -- Archive absorbed duplicate rows (never delete physically)
    update public.shopping_items
    set archived_at = now()
    where archived_at is null
      and household_id = dup_group.household_id
      and lower(canonical_name) = dup_group.norm_name
      and availability = dup_group.availability
      and coalesce(needed_unit, '') = dup_group.norm_unit
      and id <> v_survivor_id;
  end loop;
end;
$$;
