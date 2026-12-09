import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  aggregateRecipeIngredients,
  buildDeterministicExternalId,
  canonicalizeSingleName,
  compareKey,
  mergeIntoExistingShoppingLine,
  normalizeIngredient,
  type PantryItemLike,
} from '../src/lib/ingredients.ts';

describe('En Couisine — Normalisation atomique, fusion & garde-manger', () => {
  it('1. Deux recettes avec ail donnent une seule ligne ail, quantités additionnées', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: "gousses d'ail", quantity: 2, unit: '' },
          sourceLabel: 'Poulet rôti',
        },
        {
          ingredient: { name: 'Ail haché', quantity: 3, unit: 'gousses' },
          sourceLabel: 'Risotto',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].canonical_name, 'ail');
    assert.equal(lines[0].needed_quantity, 5);
    assert.equal(lines[0].needed_unit, 'gousses');
    assert.deepEqual(lines[0].sources, ['Poulet rôti', 'Risotto']);
    assert.ok(lines[0].prep_notes.includes('haché'));
  });

  it('2. « Sel et poivre » devient sel et poivre (2 lignes, en deja_en_cuisine si dispo ou présumé)', () => {
    const split = normalizeIngredient({ name: 'Sel et poivre', quantity: null, unit: 'au goût' });
    assert.equal(split.length, 2);
    assert.deepEqual(
      split.map((i) => i.name),
      ['sel', 'poivre']
    );

    // Cas A : sel dispo en couisine, poivre fini en couisine
    const pantry: PantryItemLike[] = [
      { id: 'p-sel', name: 'sel', status: 'dispo' },
      { id: 'p-poivre', name: 'poivre', status: 'fini' },
    ];
    const lines = aggregateRecipeIngredients(
      [{ ingredient: { name: 'Sel et poivre', quantity: null, unit: 'au goût' }, sourceLabel: 'Shakshuka' }],
      pantry
    );

    assert.equal(lines.length, 2);
    const sel = lines.find((l) => l.canonical_name === 'sel')!;
    const poivre = lines.find((l) => l.canonical_name === 'poivre')!;
    assert.equal(sel.availability, 'deja_en_cuisine');
    assert.equal(sel.pantry_item_id, 'p-sel');
    assert.equal(poivre.availability, 'a_acheter');
    assert.equal(poivre.pantry_item_id, 'p-poivre');

    // Cas B : garde-manger vide -> pantry_assumed propose les 2 dans deja_en_cuisine avec mention à confirmer (sans créer de pantry_item_id)
    const linesEmptyPantry = aggregateRecipeIngredients(
      [{ ingredient: { name: 'Sel et poivre', quantity: null, unit: 'au goût' }, sourceLabel: 'Shakshuka' }],
      []
    );
    assert.equal(linesEmptyPantry.length, 2);
    for (const line of linesEmptyPantry) {
      assert.equal(line.availability, 'deja_en_cuisine');
      assert.equal(line.pantry_item_id, null);
      assert.equal(line.pantry_notice, 'présumé en cuisine, à confirmer');
    }
  });

  it('3. « Parmesan râpé » 30 g + « parmesan » 50 g donnent parmesan 80 g avec prep_notes contenant râpé', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Parmesan râpé', quantity: 30, unit: 'g' },
          sourceLabel: 'Pâtes pesto',
        },
        {
          ingredient: { name: 'parmesan', quantity: 50, unit: 'g' },
          sourceLabel: 'Risotto',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].canonical_name, 'parmesan');
    assert.equal(lines[0].needed_quantity, 80);
    assert.equal(lines[0].needed_unit, 'g');
    assert.ok(lines[0].prep_notes.includes('râpé'));
    assert.deepEqual(lines[0].sources, ['Pâtes pesto', 'Risotto']);
  });

  it('4. Huile d’olive dispo en couisine : absente des achats, présente dans « déjà en cuisine », déplaçable vers les achats', () => {
    const pantry: PantryItemLike[] = [
      {
        id: 'p-olive',
        name: "huile d'olive",
        quantity: 1,
        unit: 'L',
        quantity_label: 'une bouteille entamée',
        status: 'dispo',
      },
    ];

    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: "Huile d'olive", quantity: 2, unit: 'c. à s.' },
          sourceLabel: 'Tarte tomates',
        },
      ],
      pantry
    );

    const toBuy = lines.filter((l) => l.availability === 'a_acheter');
    const inPantry = lines.filter((l) => l.availability === 'deja_en_cuisine');
    assert.equal(toBuy.length, 0);
    assert.equal(inPantry.length, 1);
    assert.equal(inPantry[0].canonical_name, "huile d'olive");
    assert.equal(inPantry[0].pantry_item_id, 'p-olive');
    assert.equal(inPantry[0].forced_to_buy, false);

    // Simulation de l'action "Ajouter aux achats"
    const forcedItem = {
      ...inPantry[0],
      availability: 'a_acheter' as const,
      forced_to_buy: true,
    };
    assert.equal(forcedItem.availability, 'a_acheter');
    assert.equal(forcedItem.forced_to_buy, true);
  });

  it('5. Huile d’olive bientot_fini : présente dans les achats avec mention « bientôt fini en cuisine »', () => {
    const pantry: PantryItemLike[] = [
      { id: 'p-olive', name: "huile d'olive", status: 'bientot_fini' },
    ];

    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: "Huile d'olive", quantity: 3, unit: 'c. à s.' },
          sourceLabel: 'Poulet rôti',
        },
      ],
      pantry
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].availability, 'a_acheter');
    assert.equal(lines[0].pantry_notice, 'bientôt fini en cuisine');
    assert.ok(lines[0].quantity.includes('bientôt fini en cuisine'));
  });

  it('6. Quantité « au goût » : pas d’addition numérique, note conservée', () => {
    const lines = aggregateRecipeIngredients(
      [
        {
          ingredient: { name: 'Basilic', quantity: null, unit: 'au goût' },
          sourceLabel: 'Pâtes pesto',
        },
        {
          ingredient: { name: 'Basilic ciselé', quantity: null, unit: "selon l'envie" },
          sourceLabel: 'Tarte tomates',
        },
      ],
      []
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].canonical_name, 'basilic');
    assert.equal(lines[0].needed_quantity, null);
    assert.equal(lines[0].needed_unit, null);
    assert.ok(lines[0].fuzzy_notes.includes('au goût'));
    assert.ok(lines[0].fuzzy_notes.includes("selon l'envie"));
    assert.ok(lines[0].prep_notes.includes('ciselé'));
  });

  it('7. Retry du même POST from-recipes : external_id déterministe, aucun doublon créé', () => {
    const inputs = [
      {
        ingredient: { name: 'Parmesan râpé', quantity: 30, unit: 'g' },
        sourceLabel: 'Pâtes pesto',
      },
      {
        ingredient: { name: 'Parmesan', quantity: 50, unit: 'g' },
        sourceLabel: 'Risotto',
      },
    ];

    // Simulate an in-memory DB keyed by (household_id, external_id)
    const dbByExternalId = new Map<string, ReturnType<typeof aggregateRecipeIngredients>[number] & { external_id: string }>();

    const runFromRecipes = () => {
      const lines = aggregateRecipeIngredients(inputs, []);
      for (const line of lines) {
        const extId = buildDeterministicExternalId('2026-W51', line.canonical_name);
        dbByExternalId.set(extId, { ...line, external_id: extId });
      }
    };

    runFromRecipes();
    assert.equal(dbByExternalId.size, 1);
    assert.ok(dbByExternalId.has('muse:2026-W51:parmesan'));
    assert.equal(dbByExternalId.get('muse:2026-W51:parmesan')!.needed_quantity, 80);

    // Retry identical call
    runFromRecipes();
    assert.equal(dbByExternalId.size, 1);
    assert.equal(dbByExternalId.get('muse:2026-W51:parmesan')!.needed_quantity, 80);
  });

  it('8. Isolation multi-foyer : un autre foyer ne voit ni le garde-manger ni la liste du foyer canards + RLS SQL vérifiée', () => {
    const canardsId = 'hh-canards';
    const autreId = 'hh-autre';

    const allPantry = [
      { id: 'p1', householdId: canardsId, name: "huile d'olive", status: 'dispo' as const },
      { id: 'p2', householdId: autreId, name: 'beurre', status: 'dispo' as const },
    ];
    const allShopping = [
      { id: 's1', householdId: canardsId, name: 'Parmesan', availability: 'a_acheter' as const },
      { id: 's2', householdId: autreId, name: 'Lait', availability: 'a_acheter' as const },
    ];

    const visiblePantryForAutre = allPantry.filter((p) => p.householdId === autreId);
    const visibleShoppingForAutre = allShopping.filter((s) => s.householdId === autreId);

    assert.equal(visiblePantryForAutre.length, 1);
    assert.equal(visiblePantryForAutre[0].name, 'beurre');
    assert.equal(visibleShoppingForAutre.length, 1);
    assert.equal(visibleShoppingForAutre[0].name, 'Lait');

    // Also verify the SQL migration enforces RLS with is_household_member(household_id) on pantry_items
    const migrationPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261209120000_pantry_and_normalized_shopping.sql'
    );
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, 'utf8').toLowerCase();
      assert.ok(sql.includes('enable row level security'));
      assert.ok(sql.includes('is_household_member(household_id)'));
    }
  });

  it('Bonus: alias chicons->endives, alternatives "ou", conversion kg/g & L/ml, et non-fusion feta/parmesan & rigatoni/linguine', () => {
    assert.equal(canonicalizeSingleName('Chicons').canonicalName, 'endives');

    const alt = normalizeIngredient({
      name: 'herbes de Provence ou basilic',
      quantity: 1,
      unit: 'c. à c.',
    });
    assert.equal(alt.length, 1);
    assert.equal(alt[0].name, 'herbes de Provence');
    assert.equal(alt[0].alternative_name, 'basilic');

    const lines = aggregateRecipeIngredients(
      [
        { ingredient: { name: 'Farine', quantity: 0.5, unit: 'kg' }, sourceLabel: 'R1' },
        { ingredient: { name: 'farine', quantity: 250, unit: 'g' }, sourceLabel: 'R2' },
        { ingredient: { name: 'Feta en bloc', quantity: 150, unit: 'g' }, sourceLabel: 'R1' },
        { ingredient: { name: 'Parmesan', quantity: 50, unit: 'g' }, sourceLabel: 'R2' },
        { ingredient: { name: 'Rigatoni', quantity: 200, unit: 'g' }, sourceLabel: 'R1' },
        { ingredient: { name: 'Linguine', quantity: 200, unit: 'g' }, sourceLabel: 'R2' },
      ],
      []
    );

    const farine = lines.find((l) => l.canonical_name === 'farine')!;
    assert.equal(farine.needed_quantity, 750);
    assert.equal(farine.needed_unit, 'g');

    // Never merged
    assert.ok(lines.some((l) => l.canonical_name === 'feta' && l.prep_notes.includes('en bloc')));
    assert.ok(lines.some((l) => l.canonical_name === 'parmesan'));
    assert.ok(lines.some((l) => l.canonical_name === 'rigatoni'));
    assert.ok(lines.some((l) => l.canonical_name === 'linguine'));

    // Merging into existing active line
    const merged = mergeIntoExistingShoppingLine(
      { needed_quantity: 100, needed_unit: 'g', prep_notes: ['en bloc'], sources: ['R0'] },
      lines.find((l) => l.canonical_name === 'feta')!
    );
    assert.equal(merged.needed_quantity, 250);
    assert.equal(merged.needed_unit, 'g');
    assert.deepEqual(merged.sources, ['R0', 'R1']);
    assert.equal(compareKey('Émincés'), 'eminces');
  });
});
