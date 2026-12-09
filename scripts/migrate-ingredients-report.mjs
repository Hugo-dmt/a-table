#!/usr/bin/env node
/**
 * Standalone migration & merge-report script for En Couisine.
 *
 * Usage:
 *   node scripts/migrate-ingredients-report.mjs --dry-run
 *   node scripts/migrate-ingredients-report.mjs --apply
 *
 * Required environment variables:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY (or SB_SECRET_KEY)
 *
 * Never invents pantry_items rows. Always prints a complete human-readable
 * report before applying any changes.
 */

import { createClient } from '@supabase/supabase-js';
import {
  normalizeIngredientsList,
  canonicalizeSingleName,
  compareKey,
  normalizeUnit,
  buildShoppingQuantityDisplay,
} from '../src/lib/ingredients.ts';

function printUsage() {
  console.log(`
En Couisine — Migration & Merge Report (Ingredients + Shopping Items)

Usage:
  node scripts/migrate-ingredients-report.mjs --dry-run   (default: preview only)
  node scripts/migrate-ingredients-report.mjs --apply     (apply changes after report)

Environment variables:
  SUPABASE_URL               Supabase project URL
  SUPABASE_SERVICE_ROLE_KEY  Supabase service role key (or SB_SECRET_KEY)
`.trim());
}

function dedupeStrings(values) {
  const seen = new Set();
  const out = [];
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = compareKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function normalizeJsonForCompare(value) {
  return JSON.stringify(value ?? []);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--help') || args.has('-h')) {
    printUsage();
    process.exit(0);
  }

  const applyMode = args.has('--apply');
  const dryRun = !applyMode;

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SB_SECRET_KEY
  )?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'Erreur : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être définis dans l’environnement.'
    );
    printUsage();
    process.exit(1);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log('====================================================================');
  console.log(
    `En Couisine — Rapport de migration (${dryRun ? 'DRY-RUN (aucune écriture)' : 'APPLY (écriture active)'})`
  );
  console.log('====================================================================\n');

  // ---------------------------------------------------------------------------
  // 1. Analyze recipes.ingredients normalization
  // ---------------------------------------------------------------------------
  const { data: recipes, error: recipesError } = await admin
    .from('recipes')
    .select('id, household_id, title, ingredients')
    .order('created_at', { ascending: true });

  if (recipesError) {
    console.error('Erreur lecture public.recipes :', recipesError.message);
    process.exit(1);
  }

  const recipeUpdates = [];
  let totalIngredientsBefore = 0;
  let totalIngredientsAfter = 0;
  let splitEvents = 0;
  let normalizedEvents = 0;

  for (const recipe of recipes ?? []) {
    const rawList = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
    totalIngredientsBefore += rawList.length;

    const normalizedList = normalizeIngredientsList(rawList);
    totalIngredientsAfter += normalizedList.length;

    const beforeStr = normalizeJsonForCompare(rawList);
    const afterStr = normalizeJsonForCompare(normalizedList);

    if (beforeStr !== afterStr) {
      const splitsInRecipe = Math.max(0, normalizedList.length - rawList.length);
      splitEvents += splitsInRecipe;

      const changes = [];
      for (let i = 0; i < rawList.length; i++) {
        const before = rawList[i];
        const singleNorm = normalizeIngredientsList([before]);
        if (singleNorm.length > 1) {
          changes.push(
            `  [SPLIT] "${before.name}" -> ${singleNorm.map((x) => `"${x.name}"`).join(' + ')}`
          );
        } else if (singleNorm.length === 1) {
          const after = singleNorm[0];
          const diffs = [];
          if (before.name !== after.name) {
            diffs.push(`name: "${before.name}" -> "${after.name}"`);
          }
          if ((before.prep_note ?? null) !== after.prep_note) {
            diffs.push(`prep_note: ${JSON.stringify(before.prep_note ?? null)} -> ${JSON.stringify(after.prep_note)}`);
          }
          if ((before.unit ?? '') !== after.unit) {
            diffs.push(`unit: "${before.unit ?? ''}" -> "${after.unit}"`);
          }
          if (before.pantry_assumed !== after.pantry_assumed) {
            diffs.push(`pantry_assumed: ${String(before.pantry_assumed)} -> ${String(after.pantry_assumed)}`);
          }
          if (diffs.length > 0) {
            normalizedEvents += 1;
            changes.push(`  [NORM]  ${diffs.join(' | ')}`);
          }
        }
      }

      recipeUpdates.push({
        id: recipe.id,
        title: recipe.title,
        ingredients: normalizedList,
        changes,
      });
    }
  }

  console.log(`1) RECETTES ANALYSÉES : ${(recipes ?? []).length}`);
  console.log(`   - Recettes à mettre à jour : ${recipeUpdates.length}`);
  console.log(`   - Ingrédients avant -> après : ${totalIngredientsBefore} -> ${totalIngredientsAfter}`);
  console.log(`   - Ingrédients composés découpés : +${splitEvents}`);
  console.log(`   - Ingrédients normalisés (nom / prep_note / unité / staple) : ${normalizedEvents}`);

  if (recipeUpdates.length > 0) {
    console.log('\n   Détail des recettes modifiées :');
    for (const upd of recipeUpdates) {
      console.log(`   • ${upd.title} (${upd.id})`);
      for (const line of upd.changes) {
        console.log(`   ${line}`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Analyze active shopping_items backfill & deduplication
  // ---------------------------------------------------------------------------
  const { data: shoppingRows, error: shoppingError } = await admin
    .from('shopping_items')
    .select(
      'id, household_id, name, quantity, category, source, checked, canonical_name, prep_notes, sources, availability, needed_quantity, needed_unit, forced_to_buy, created_at'
    )
    .is('archived_at', null)
    .order('created_at', { ascending: true });

  if (shoppingError) {
    console.error('Erreur lecture public.shopping_items :', shoppingError.message);
    process.exit(1);
  }

  const enrichedItems = [];
  const backfillUpdates = [];

  for (const row of shoppingRows ?? []) {
    const canonRes = canonicalizeSingleName(row.canonical_name || row.name);
    const canonicalName = row.canonical_name || canonRes.canonicalName;
    const availability = row.availability || 'a_acheter';

    const prepNotes = dedupeStrings([
      ...(Array.isArray(row.prep_notes) ? row.prep_notes : []),
      ...(canonRes.prepNote ? [canonRes.prepNote] : []),
    ]);

    const sources = dedupeStrings([
      ...(Array.isArray(row.sources) ? row.sources : []),
      ...(row.source ? [row.source] : []),
    ]);

    const unitInfo = normalizeUnit(row.needed_unit);
    const unitGroup =
      row.needed_quantity !== null && row.needed_quantity !== undefined && !unitInfo.isFuzzy
        ? unitInfo.baseUnit
        : '';

    const needsBackfill =
      !row.canonical_name ||
      !row.availability ||
      JSON.stringify(prepNotes) !== JSON.stringify(row.prep_notes ?? []) ||
      JSON.stringify(sources) !== JSON.stringify(row.sources ?? []);

    if (needsBackfill) {
      backfillUpdates.push({
        id: row.id,
        name: row.name,
        canonical_name: canonicalName,
        availability,
        prep_notes: prepNotes,
        sources,
      });
    }

    enrichedItems.push({
      ...row,
      canonical_name: canonicalName,
      availability,
      prep_notes: prepNotes,
      sources,
      unit_group: unitGroup,
      unit_factor: unitInfo.factor,
    });
  }

  // Group active items by (household_id, compareKey(canonical_name), availability, unit_group)
  const groups = new Map();
  for (const item of enrichedItems) {
    const key = [
      item.household_id,
      compareKey(item.canonical_name),
      item.availability,
      item.unit_group,
    ].join('::');
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(item);
  }

  const mergePlans = [];
  let totalArchivedDuplicates = 0;

  for (const group of groups.values()) {
    if (group.length <= 1) continue;

    const [survivor, ...absorbed] = group;
    totalArchivedDuplicates += absorbed.length;

    let sumQty = null;
    let hasNumeric = false;
    for (const row of group) {
      if (row.needed_quantity !== null && row.needed_quantity !== undefined && Number.isFinite(Number(row.needed_quantity))) {
        hasNumeric = true;
        sumQty = (sumQty ?? 0) + Number(row.needed_quantity) * row.unit_factor;
      }
    }

    const mergedQty = hasNumeric && sumQty !== null ? Math.round(sumQty * 100) / 100 : null;
    const mergedUnit = hasNumeric ? survivor.unit_group || survivor.needed_unit || null : survivor.needed_unit ?? null;
    const mergedChecked = group.some((r) => Boolean(r.checked));
    const mergedSources = dedupeStrings(group.flatMap((r) => r.sources));
    const mergedPreps = dedupeStrings(group.flatMap((r) => r.prep_notes));
    const mergedQuantityDisplay = hasNumeric
      ? buildShoppingQuantityDisplay({
          neededQuantity: mergedQty,
          neededUnit: mergedUnit,
        })
      : survivor.quantity;

    mergePlans.push({
      survivorId: survivor.id,
      canonicalName: survivor.canonical_name,
      availability: survivor.availability,
      absorbedIds: absorbed.map((r) => r.id),
      absorbedNames: absorbed.map((r) => r.name),
      patch: {
        canonical_name: survivor.canonical_name,
        availability: survivor.availability,
        needed_quantity: mergedQty,
        needed_unit: mergedUnit,
        quantity: mergedQuantityDisplay,
        checked: mergedChecked,
        sources: mergedSources,
        prep_notes: mergedPreps,
      },
    });
  }

  console.log('\n--------------------------------------------------------------------');
  console.log(`2) ARTICLES DE COURSES ACTIFS ANALYSÉS : ${(shoppingRows ?? []).length}`);
  console.log(`   - Articles à enrichir (canonical_name / availability / sources) : ${backfillUpdates.length}`);
  console.log(`   - Groupes de doublons à fusionner : ${mergePlans.length}`);
  console.log(`   - Lignes doublons à archiver (archived_at = now()) : ${totalArchivedDuplicates}`);
  console.log('   - Lignes pantry_items créées : 0 (jamais inventées automatiquement)');

  if (mergePlans.length > 0) {
    console.log('\n   Détail des fusions de doublons :');
    for (const plan of mergePlans) {
      console.log(
        `   • "${plan.canonicalName}" [${plan.availability}] -> garde ${plan.survivorId}, archive ${plan.absorbedIds.length} doublon(s) (${plan.absorbedNames.join(', ')})`
      );
      if (plan.patch.needed_quantity !== null) {
        console.log(
          `     quantité fusionnée : ${plan.patch.quantity} (${plan.patch.needed_quantity} ${plan.patch.needed_unit ?? ''})`
        );
      }
      if (plan.patch.sources.length > 0) {
        console.log(`     sources : ${plan.patch.sources.join(', ')}`);
      }
    }
  }

  console.log('\n====================================================================');

  if (dryRun) {
    console.log('Mode --dry-run terminé. Relancez avec --apply pour exécuter ces modifications.');
    return;
  }

  // ---------------------------------------------------------------------------
  // 3. Apply changes
  // ---------------------------------------------------------------------------
  console.log('Application des modifications en cours...');

  for (const upd of recipeUpdates) {
    const { error } = await admin
      .from('recipes')
      .update({ ingredients: upd.ingredients })
      .eq('id', upd.id);
    if (error) {
      console.error(`Échec mise à jour recette ${upd.id} (${upd.title}) :`, error.message);
      process.exit(1);
    }
  }

  for (const bf of backfillUpdates) {
    const { error } = await admin
      .from('shopping_items')
      .update({
        canonical_name: bf.canonical_name,
        availability: bf.availability,
        prep_notes: bf.prep_notes,
        sources: bf.sources,
      })
      .eq('id', bf.id);
    if (error) {
      console.error(`Échec enrichissement shopping_item ${bf.id} :`, error.message);
      process.exit(1);
    }
  }

  const nowIso = new Date().toISOString();
  for (const plan of mergePlans) {
    const { error: survivorErr } = await admin
      .from('shopping_items')
      .update(plan.patch)
      .eq('id', plan.survivorId);
    if (survivorErr) {
      console.error(`Échec fusion survivant ${plan.survivorId} :`, survivorErr.message);
      process.exit(1);
    }

    const { error: archiveErr } = await admin
      .from('shopping_items')
      .update({ archived_at: nowIso })
      .in('id', plan.absorbedIds);
    if (archiveErr) {
      console.error(`Échec archivage doublons de ${plan.survivorId} :`, archiveErr.message);
      process.exit(1);
    }
  }

  console.log(
    `Migration appliquée avec succès : ${recipeUpdates.length} recette(s) mise(s) à jour, ${backfillUpdates.length} article(s) enrichi(s), ${totalArchivedDuplicates} doublon(s) archivé(s).`
  );
}

main().catch((err) => {
  console.error('Erreur inattendue :', err);
  process.exit(1);
});
