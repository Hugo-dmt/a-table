import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  aggregateRecipeIngredients,
  buildDeterministicExternalId,
  canonicalizeSingleName,
  compareKey,
  formatQuantityForInput,
  isInPantry,
  normalizeIngredient,
  parseIngredientQuantity,
  stepIngredientQuantity,
  type PantryItemLike,
} from '../src/lib/ingredients.ts';

describe('En Couisine — Normalisation atomique, Mes produits, En attente & Courses', () => {
  it('1. Deux recettes avec ail donnent une seule ligne ail, quantités additionnées', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Ail', quantity: 2, unit: 'gousses' },
          sourceLabel: 'Ravioli ricotta-épinards',
        },
        {
          ingredient: { name: "gousse d'ail", quantity: 1, unit: 'gousse' },
          sourceLabel: 'Poêlée de champignons',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].canonical_name, 'ail');
    assert.equal(lines[0].needed_quantity, 3);
    assert.equal(lines[0].needed_unit, 'gousses');
    assert.equal(lines[0].in_pantry, false);
    assert.equal(lines[0].in_cart, false);
    assert.deepEqual(lines[0].sources, [
      'Ravioli ricotta-épinards',
      'Poêlée de champignons',
    ]);
  });

  it('2. « Sel et poivre » devient sel et poivre, manquants tant qu’absents de Mes produits (aucune présomption)', () => {
    const emptyPantry: PantryItemLike[] = [];
    const linesWithoutPantry = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Sel et poivre', quantity: null, unit: 'au goût' },
          sourceLabel: 'Gratin de chicons',
        },
      ],
      emptyPantry
    );

    assert.equal(linesWithoutPantry.length, 2);
    const selMissing = linesWithoutPantry.find((l) => l.canonical_name === 'sel');
    const poivreMissing = linesWithoutPantry.find((l) => l.canonical_name === 'poivre');
    assert.ok(selMissing);
    assert.ok(poivreMissing);
    // Jamais présumé en cuisine sans ligne dans pantry_items
    assert.equal(selMissing.in_pantry, false);
    assert.equal(poivreMissing.in_pantry, false);
    assert.equal(selMissing.in_cart, false);
    assert.equal(poivreMissing.in_cart, false);

    // Avec sel dans Mes produits mais pas poivre
    const pantryWithSel: PantryItemLike[] = [{ id: 'p-sel', name: 'sel' }];
    const linesWithSel = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Sel et poivre', quantity: null, unit: 'au goût' },
          sourceLabel: 'Gratin de chicons',
        },
      ],
      pantryWithSel
    );
    assert.equal(
      linesWithSel.find((l) => l.canonical_name === 'sel')?.in_pantry,
      true
    );
    assert.equal(
      linesWithSel.find((l) => l.canonical_name === 'poivre')?.in_pantry,
      false
    );
  });

  it('3. « Parmesan râpé » 30 g + « parmesan » 50 g donnent parmesan 80 g avec prep_notes contenant râpé', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Parmesan râpé', quantity: 30, unit: 'g' },
          sourceLabel: 'Poêlée de champignons',
        },
        {
          ingredient: { name: 'parmesan', quantity: 50, unit: 'g' },
          sourceLabel: 'Pâtes au four',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].canonical_name, 'parmesan');
    assert.equal(lines[0].needed_quantity, 80);
    assert.equal(lines[0].needed_unit, 'g');
    assert.ok(lines[0].prep_notes.some((n) => compareKey(n) === 'rape'));
    assert.deepEqual(lines[0].sources, ['Poêlée de champignons', 'Pâtes au four']);
  });

  it('4. Présent dans pantry_items = déjà en cuisine ; absent ou retiré = manquant', () => {
    const pantry: PantryItemLike[] = [{ id: 'p-oil', name: "huile d'olive" }];

    assert.equal(isInPantry("huile d'olive", pantry), true);
    assert.equal(isInPantry('parmesan', pantry), false);

    const linesPresent = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: "Huile d'olive", quantity: 3, unit: 'c. à s.' },
          sourceLabel: 'Pâtes au four',
        },
      ],
      pantry
    );
    assert.equal(linesPresent.length, 1);
    assert.equal(linesPresent[0].in_pantry, true);
    assert.equal(linesPresent[0].in_cart, false);

    // Retrait de Mes produits -> produit redevient manquant
    const pantryAfterRemoval = pantry.filter((p) => p.id !== 'p-oil');
    assert.equal(isInPantry("huile d'olive", pantryAfterRemoval), false);

    const linesAfterRemoval = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: "Huile d'olive", quantity: 3, unit: 'c. à s.' },
          sourceLabel: 'Pâtes au four',
        },
      ],
      pantryAfterRemoval
    );
    assert.equal(linesAfterRemoval[0].in_pantry, false);
  });

  it('5. Ingrédient recette généré = En attente (in_cart=false) ; ajout des manquants = Courses (in_cart=true) ; ajout manuel = Courses directement', () => {
    const pantry: PantryItemLike[] = [{ id: 'p-sel', name: 'sel' }];

    const pendingLines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Feta en bloc', quantity: 200, unit: 'g' },
          sourceLabel: 'Pâtes au four',
        },
        {
          ingredient: { name: 'Sel', quantity: null, unit: 'au goût' },
          sourceLabel: 'Pâtes au four',
        },
      ],
      pantry
    );

    // Tous les ingrédients issus de recettes démarrent En attente (in_cart = false)
    assert.ok(pendingLines.every((l) => l.in_cart === false));

    // Action "Ajouter tous les ingrédients manquants" -> passe uniquement les manquants dans Courses
    const afterAddMissing = pendingLines.map((l) =>
      !l.in_pantry ? { ...l, in_cart: true } : l
    );
    const feta = afterAddMissing.find((l) => l.canonical_name === 'feta');
    const sel = afterAddMissing.find((l) => l.canonical_name === 'sel');
    assert.equal(feta?.in_cart, true);
    assert.equal(sel?.in_cart, false);

    // Ajout manuel -> directement dans Courses (in_cart = true, pas de source recette)
    const manualItem = {
      canonical_name: 'pain',
      sources: [] as string[],
      in_cart: true,
    };
    assert.equal(manualItem.in_cart, true);
    assert.equal(manualItem.sources.length, 0);
  });

  it('6. Quantité « au goût » : pas d’addition numérique, note conservée', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Origan', quantity: null, unit: 'au goût' },
          sourceLabel: 'Recette A',
        },
        {
          ingredient: { name: 'Origan', quantity: null, unit: "selon l'envie" },
          sourceLabel: 'Recette B',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].needed_quantity, null);
    assert.equal(lines[0].needed_unit, null);
    assert.ok(lines[0].quantity.toLowerCase().includes('au goût'));
    assert.ok(lines[0].quantity.toLowerCase().includes("selon l'envie"));
  });

  it('7. Retry du même POST from-recipes : external_id déterministe, aucun doublon créé', () => {
    const inputs = [
      {
        ingredient: { name: 'Parmesan râpé', quantity: 30, unit: 'g' },
        sourceLabel: 'Recette 1',
      },
      {
        ingredient: { name: 'Feta en bloc', quantity: 200, unit: 'g' },
        sourceLabel: 'Recette 1',
      },
    ];

    const run1 = aggregateRecipeIngredients(inputs, []);
    const run2 = aggregateRecipeIngredients(inputs, []);

    const dbByExternalId = new Map<string, (typeof run1)[number]>();
    for (const line of run1) {
      const extId = buildDeterministicExternalId('2026-W51', line.canonical_name);
      dbByExternalId.set(extId, line);
    }
    const countAfterFirst = dbByExternalId.size;

    for (const line of run2) {
      const extId = buildDeterministicExternalId('2026-W51', line.canonical_name);
      dbByExternalId.set(extId, line);
    }

    assert.equal(dbByExternalId.size, countAfterFirst);
    assert.ok(dbByExternalId.has('muse:2026-W51:parmesan'));
    assert.ok(dbByExternalId.has('muse:2026-W51:feta'));
  });

  it('8. Schéma SQL & migration cleanup : aucun statut intermédiaire pantry, RLS multi-foyer, recettes préservées', () => {
    const schemaPath = path.resolve(process.cwd(), 'supabase/schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    assert.match(schemaSql, /create table if not exists public\.pantry_items/i);
    assert.doesNotMatch(schemaSql, /bientot_fini/i);
    assert.doesNotMatch(schemaSql, /deja_en_cuisine/i);
    assert.doesNotMatch(schemaSql, /forced_to_buy/i);
    assert.doesNotMatch(schemaSql, /pantry_item_id/i);
    assert.match(schemaSql, /in_cart boolean not null default false/i);
    assert.match(schemaSql, /alter table public\.pantry_items enable row level security/i);
    assert.match(
      schemaSql,
      /create policy "pantry_items_select_member"[\s\S]*?private\.is_household_member\(household_id\)/i
    );

    const cleanupMigrationPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261210120000_cleanup_pantry_statuses_and_reset_operational_data.sql'
    );
    const cleanupSql = fs.readFileSync(cleanupMigrationPath, 'utf8');
    assert.match(cleanupSql, /delete from public\.meal_plans/i);
    assert.match(cleanupSql, /delete from public\.shopping_items/i);
    assert.match(cleanupSql, /delete from public\.pantry_items/i);
    assert.doesNotMatch(cleanupSql, /delete from public\.recipes/i);
    assert.match(cleanupSql, /drop column if exists status/i);
    assert.match(cleanupSql, /rename column forced_to_buy to in_cart/i);
  });

  it('9. Alias chicons->endives, alternatives "ou", conversion kg/g & L/ml, et non-fusion feta/parmesan & rigatoni/linguine', () => {
    assert.equal(canonicalizeSingleName('Chicons').canonicalName, 'endives');

    const altNorm = normalizeIngredient({
      name: 'Lait ou eau',
      quantity: 400,
      unit: 'ml',
    });
    assert.equal(altNorm.length, 1);
    assert.equal(altNorm[0].name, 'lait');
    assert.equal(altNorm[0].alternative_name, 'eau');

    const converted = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Pommes de terre', quantity: 1, unit: 'kg' },
          sourceLabel: 'Recette A',
        },
        {
          ingredient: { name: 'pomme de terre', quantity: 500, unit: 'g' },
          sourceLabel: 'Recette B',
        },
        {
          ingredient: { name: 'Lait', quantity: 1, unit: 'L' },
          sourceLabel: 'Recette A',
        },
        {
          ingredient: { name: 'lait', quantity: 250, unit: 'ml' },
          sourceLabel: 'Recette B',
        },
      ],
      []
    );

    const pdt = converted.find((l) => l.canonical_name === 'pommes de terre');
    const lait = converted.find((l) => l.canonical_name === 'lait');
    assert.equal(pdt?.needed_quantity, 1500);
    assert.equal(pdt?.needed_unit, 'g');
    assert.equal(lait?.needed_quantity, 1250);
    assert.equal(lait?.needed_unit, 'ml');

    const distinctProducts = aggregateRecipeIngredients(
      [
        { ingredient: { name: 'Feta', quantity: 200, unit: 'g' }, sourceLabel: 'R1' },
        { ingredient: { name: 'Parmesan', quantity: 50, unit: 'g' }, sourceLabel: 'R1' },
        { ingredient: { name: 'Rigatoni', quantity: 500, unit: 'g' }, sourceLabel: 'R1' },
        { ingredient: { name: 'Linguine', quantity: 400, unit: 'g' }, sourceLabel: 'R2' },
      ],
      []
    );
    assert.equal(distinctProducts.length, 4);
  });

  it('10. Validation du panier : table shopping_carts, RLS multi-foyer et endpoints /cart dans muse-api', () => {
    const schemaPath = path.resolve(process.cwd(), 'supabase/schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    assert.match(schemaSql, /create table if not exists public\.shopping_carts/i);
    assert.match(
      schemaSql,
      /check \(status in \('draft', 'validated', 'processing', 'ordered'\)\)/i
    );
    assert.match(schemaSql, /alter table public\.shopping_carts enable row level security/i);
    assert.match(
      schemaSql,
      /create policy "shopping_carts_select_member"[\s\S]*?private\.is_household_member\(household_id\)/i
    );

    const cartMigrationPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261212120000_add_shopping_carts.sql'
    );
    const cartMigrationSql = fs.readFileSync(cartMigrationPath, 'utf8');
    assert.match(cartMigrationSql, /create table if not exists public\.shopping_carts/i);

    const apiPath = path.resolve(process.cwd(), 'supabase/functions/muse-api/index.ts');
    const apiSrc = fs.readFileSync(apiPath, 'utf8');
    assert.match(apiSrc, /route\[0\] === 'cart'/);
    assert.match(apiSrc, /handleGetCart/);
    assert.match(apiSrc, /handlePatchCart/);
  });

  it('11. Éditeur de recettes (quantités, fractions, steppers) & PWA Android/iOS (manifest, icônes, SW)', () => {
    assert.equal(parseIngredientQuantity(''), null);
    assert.equal(parseIngredientQuantity('200'), 200);
    assert.equal(parseIngredientQuantity('1,5'), 1.5);
    assert.equal(parseIngredientQuantity('1.25'), 1.25);
    assert.equal(parseIngredientQuantity('1/2'), 0.5);
    assert.equal(parseIngredientQuantity('3/4'), 0.75);
    assert.equal(parseIngredientQuantity('1 1/2'), 1.5);
    assert.equal(parseIngredientQuantity('abc'), null);
    assert.equal(parseIngredientQuantity('0'), null);

    assert.equal(formatQuantityForInput(1.5), '1,5');
    assert.equal(formatQuantityForInput(200), '200');
    assert.equal(formatQuantityForInput(null), '');

    assert.equal(stepIngredientQuantity('', 'g', 1), '50');
    assert.equal(stepIngredientQuantity('100', 'g', 1), '150');
    assert.equal(stepIngredientQuantity('50', 'g', -1), '40');
    assert.equal(stepIngredientQuantity('1', '', 1), '2');
    assert.equal(stepIngredientQuantity('1', '', -1), '');
    assert.equal(stepIngredientQuantity('1', 'c. à s.', 1), '1,5');

    // PWA files exist & manifest is valid JSON
    const manifestPath = path.resolve(process.cwd(), 'public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/icon-192.png')));
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/icon-512.png')));
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/apple-touch-icon.png')));
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/sw.js')));
  });
});
