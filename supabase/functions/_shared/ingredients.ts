/**
 * Shared atomic ingredient normalization, unit conversion, and shopping-list
 * aggregation + pantry matching engine.
 *
 * Pure TypeScript (zero runtime dependencies) so it can be shared identically
 * between the React frontend, Vitest/Node tests, and Supabase Edge Functions.
 */

export type PantryStatus = 'dispo' | 'bientot_fini' | 'fini';
export type ShoppingAvailability = 'a_acheter' | 'deja_en_cuisine';

export interface RawIngredientLike {
  id?: string;
  name: string;
  quantity?: number | null;
  unit?: string | null;
  prep_note?: string | null;
  optional?: boolean;
  alternative_name?: string | null;
  pantry_assumed?: boolean;
}

export interface NormalizedIngredient {
  id: string;
  name: string; // canonical atomic display name
  quantity: number | null;
  unit: string;
  prep_note: string | null;
  optional: boolean;
  alternative_name: string | null;
  pantry_assumed: boolean;
}

export interface PantryItemLike {
  id: string;
  name: string;
  quantity?: number | null;
  unit?: string | null;
  quantity_label?: string | null;
  quantityLabel?: string | null;
  status: PantryStatus;
  is_staple?: boolean;
  isStaple?: boolean;
  last_confirmed_at?: string | null;
  lastConfirmedAt?: string | null;
}

export interface ShoppingAggregationInput {
  ingredient: RawIngredientLike;
  sourceLabel: string; // recipe title or external_id
  scaleFactor?: number; // targetServings / baseServings (defaults to 1)
}

export interface AggregatedShoppingLine {
  canonical_name: string;
  compare_key: string;
  name: string; // capitalized or clean display name
  needed_quantity: number | null;
  needed_unit: string | null;
  quantity: string; // formatted display quantity + notes
  prep_notes: string[];
  sources: string[];
  alternatives: string[];
  fuzzy_notes: string[];
  availability: ShoppingAvailability;
  pantry_item_id: string | null;
  pantry_assumed: boolean;
  pantry_notice: string | null; // e.g. "bientôt fini en cuisine" or "présumé en cuisine, à confirmer"
  forced_to_buy: boolean;
  category: string;
  unit_group: string; // normalized unit group key for dedupe
}

export const SUGGESTED_PANTRY_STAPLES: string[] = [
  'sel',
  'poivre',
  "huile d'olive",
  'farine',
  'sucre',
  'herbes de Provence',
  'ail',
  'oignons',
  'beurre',
  'lait',
  'parmesan',
  'feta',
  'skyr nature',
];

const PANTRY_ASSUMED_KEYS = new Set<string>([
  'sel',
  'poivre',
  "huile d'olive",
  'huile de tournesol',
  'huile de colza',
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
  "moutarde a l'ancienne",
  'moutarde de dijon',
  'miel',
]);

/**
 * Strip diacritics and lowercase for accent- and case-insensitive comparisons.
 */
export function compareKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Clean whitespace and smart apostrophes.
 */
function cleanText(value: string): string {
  return value
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Global canonical alias map (keys are accent-stripped lowercase).
 * Never merges genuinely distinct products (e.g. feta vs parmesan, rigatoni vs linguine).
 */
const GLOBAL_ALIASES: Record<string, string> = {
  chicon: 'endives',
  chicons: 'endives',
  endive: 'endives',
  oignon: 'oignons',
  'oignon jaune': 'oignons',
  'oignons jaunes': 'oignons',
  tomate: 'tomates',
  'tomate cerise': 'tomates cerises',
  courgette: 'courgettes',
  carotte: 'carottes',
  poivron: 'poivrons',
  citron: 'citrons',
  'citron jaune': 'citrons',
  'citrons jaunes': 'citrons',
  echalote: 'échalotes',
  echalotes: 'échalotes',
  oeuf: 'œufs',
  oeufs: 'œufs',
  'œuf': 'œufs',
  'œufs': 'œufs',
  'oeuf bio': 'œufs',
  'oeufs bio': 'œufs',
  'œuf bio': 'œufs',
  'œufs bio': 'œufs',
  'pomme de terre': 'pommes de terre',
  'pois chiche': 'pois chiches',
  'champignon de paris': 'champignons de Paris',
  'champignons de paris': 'champignons de Paris',
  'pignon de pin': 'pignons de pin',
  'pignons de pin': 'pignons de pin',
  'pignon': 'pignons de pin',
  'pignons': 'pignons de pin',
  'herbe de provence': 'herbes de Provence',
  'herbes de provence': 'herbes de Provence',
  'moutarde de dijon': 'moutarde de Dijon',
  'parmesan reggiano': 'parmesan',
  'parmigiano reggiano': 'parmesan',
  "huile d'olive extra vierge": "huile d'olive",
  "huile d'olive vierge extra": "huile d'olive",
  'sel fin': 'sel',
  'gros sel': 'sel',
  'poivre noir': 'poivre',
  'poivre du moulin': 'poivre',
  'poivre gris': 'poivre',
  'avocat': 'avocats',
  'portobello': 'portobellos',
  'gousse dail': 'ail',
  "gousse d'ail": 'ail',
  "gousses d'ail": 'ail',
  "tete d'ail": 'ail',
  'creme fraiche': 'crème fraîche',
};

/**
 * Preparation / format expressions extracted out of canonical name into prep_note.
 * Ordered longest-first so multi-word phrases match before single words.
 */
const WB_START = '(?<![A-Za-zÀ-ÖØ-öø-ÿ])';
const WB_END = '(?![A-Za-zÀ-ÖØ-öø-ÿ])';
const prepRe = (pattern: string) => new RegExp(`${WB_START}${pattern}${WB_END}`, 'gi');

const PREP_PATTERNS: Array<{ regex: RegExp; canonicalNote: string }> = [
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+deux'), canonicalNote: 'coupé en deux' },
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+quatre'), canonicalNote: 'coupé en quatre' },
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+d[ée]s'), canonicalNote: 'en dés' },
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+rondelles'), canonicalNote: 'en rondelles' },
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+lamelles'), canonicalNote: 'en lamelles' },
  { regex: prepRe('coup[ée]e?s?\\s+en\\s+morceaux'), canonicalNote: 'en morceaux' },
  { regex: prepRe('en\\s+fleurettes'), canonicalNote: 'en fleurettes' },
  { regex: prepRe('en\\s+rondelles'), canonicalNote: 'en rondelles' },
  { regex: prepRe('en\\s+lamelles'), canonicalNote: 'en lamelles' },
  { regex: prepRe('en\\s+julienne'), canonicalNote: 'en julienne' },
  { regex: prepRe('en\\s+brunoise'), canonicalNote: 'en brunoise' },
  { regex: prepRe('en\\s+quartiers'), canonicalNote: 'en quartiers' },
  { regex: prepRe('en\\s+morceaux'), canonicalNote: 'en morceaux' },
  { regex: prepRe('en\\s+tranches'), canonicalNote: 'en tranches' },
  { regex: prepRe('en\\s+bloc'), canonicalNote: 'en bloc' },
  { regex: prepRe('en\\s+d[ée]s'), canonicalNote: 'en dés' },
  { regex: prepRe('r[âa]p[ée]e?s?'), canonicalNote: 'râpé' },
  { regex: prepRe('[ée]minc[ée]e?s?'), canonicalNote: 'émincé' },
  { regex: prepRe('hach[ée]e?s?'), canonicalNote: 'haché' },
  { regex: prepRe('fondue?s?'), canonicalNote: 'fondu' },
  { regex: prepRe('grill[ée]e?s?'), canonicalNote: 'grillé' },
  { regex: prepRe('concass[ée]e?s?'), canonicalNote: 'concassé' },
  { regex: prepRe('press[ée]e?s?'), canonicalNote: 'pressé' },
  { regex: prepRe('[ée]cras[ée]e?s?'), canonicalNote: 'écrasé' },
  { regex: prepRe('cisel[ée]e?s?'), canonicalNote: 'ciselé' },
  { regex: prepRe('pel[ée]e?s?'), canonicalNote: 'pelé' },
  { regex: prepRe('d[ée]noyaut[ée]e?s?'), canonicalNote: 'dénoyauté' },
  { regex: prepRe('[ée]goutt[ée]e?s?'), canonicalNote: 'égoutté' },
];

const FUZZY_UNIT_REGEX =
  /^(au\s+go[ûu]t|selon\s+l['’]?envie|selon\s+(le\s+)?go[ûu]t|[àa]\s+pr[ée]ciser|qsp|quelques|un\s+filet|un\s+peu|pour\s+servir|facultatif)$/i;

/**
 * Known compound phrases that should NOT be split on "et".
 */
const NON_COMPOUND_PHRASES = new Set<string>([
  'sel et poivre', // Explicitly handled below, NOT here!
]);
void NON_COMPOUND_PHRASES;

const COMPOUND_SPLIT_WHITELIST_PATTERNS: RegExp[] = [
  /^\s*sel\s*(?:et|&|,|\/)\s*poivre(?:\s+(?:noir|du\s+moulin))?\s*$/i,
  /^\s*poivre\s*(?:et|&|,|\/)\s*sel\s*$/i,
  /^\s*huile(?:\s+d['’]olive)?\s*(?:et|&)\s*vinaigre(?:\s+\w+)?\s*$/i,
  /^\s*ail\s*(?:et|&)\s*(?:oignons?|persil|fines\s+herbes|thym)\s*$/i,
  /^\s*thym\s*(?:et|&)\s*laurier\s*$/i,
];

/**
 * Canonicalize a single ingredient name (without splitting compounds/alternatives),
 * extracting preparation notes and applying aliases.
 */
export function canonicalizeSingleName(
  rawName: string,
  extraPrepNote?: string | null,
  customAliases?: Record<string, string>
): { canonicalName: string; prepNote: string | null; extractedUnit?: string } {
  let working = cleanText(rawName);
  const notes: string[] = [];

  if (extraPrepNote && cleanText(extraPrepNote)) {
    notes.push(cleanText(extraPrepNote));
  }

  // Extract parenthetical prep notes if they match known prep terms or "(facultatif)"
  working = working.replace(/\(([^)]+)\)/g, (full, inner: string) => {
    const cleanedInner = cleanText(inner);
    for (const pattern of PREP_PATTERNS) {
      if (pattern.regex.test(cleanedInner)) {
        pattern.regex.lastIndex = 0;
        notes.push(cleanedInner.toLowerCase());
        return ' ';
      }
      pattern.regex.lastIndex = 0;
    }
    return full;
  });

  // Extract prep patterns from name
  for (const pattern of PREP_PATTERNS) {
    pattern.regex.lastIndex = 0;
    const match = working.match(pattern.regex);
    if (match) {
      notes.push(match[0].trim().toLowerCase());
      working = working.replace(pattern.regex, ' ');
    }
    pattern.regex.lastIndex = 0;
  }

  // Handle "gousse(s) d'ail" -> name = "ail", extractedUnit = "gousses"
  let extractedUnit: string | undefined;
  const gousseMatch = working.match(/^gousses?\s+d['’]ail$/i);
  if (gousseMatch) {
    working = 'ail';
    extractedUnit = 'gousses';
  }

  // Cleanup dangling commas, dashes, trailing prepositions
  working = working
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s*-\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Lowercase unless proper noun is preserved via alias map
  let lower = working.toLowerCase();
  const key = compareKey(lower);

  // Check custom aliases first, then global aliases
  if (customAliases && customAliases[key]) {
    lower = customAliases[key];
  } else if (GLOBAL_ALIASES[key]) {
    lower = GLOBAL_ALIASES[key];
  } else {
    // Preserve well-known French proper nouns in canonical names
    lower = lower
      .replace(/\bde provence\b/gi, 'de Provence')
      .replace(/\bde paris\b/gi, 'de Paris')
      .replace(/\bde dijon\b/gi, 'de Dijon')
      .replace(/\bde bayonne\b/gi, 'de Bayonne')
      .replace(/\bde parme\b/gi, 'de Parme');
  }

  // Deduplicate prep notes preserving order
  const uniqueNotes: string[] = [];
  const seenNoteKeys = new Set<string>();
  for (const n of notes) {
    const nk = compareKey(n);
    if (!nk || seenNoteKeys.has(nk)) continue;
    seenNoteKeys.add(nk);
    uniqueNotes.push(n);
  }

  return {
    canonicalName: lower || cleanText(rawName).toLowerCase(),
    prepNote: uniqueNotes.length > 0 ? uniqueNotes.join(', ') : null,
    extractedUnit,
  };
}

/**
 * Normalize canonical unit string and return compatible base unit + multiplier.
 */
export function normalizeUnit(rawUnit: string | null | undefined): {
  displayUnit: string;
  baseUnit: string;
  factor: number;
  isFuzzy: boolean;
} {
  const cleaned = cleanText(rawUnit ?? '');
  if (!cleaned) {
    return { displayUnit: '', baseUnit: '', factor: 1, isFuzzy: false };
  }

  if (FUZZY_UNIT_REGEX.test(cleaned)) {
    return { displayUnit: cleaned.toLowerCase(), baseUnit: 'fuzzy', factor: 1, isFuzzy: true };
  }

  const key = compareKey(cleaned).replace(/\.$/, '');

  // Mass -> base 'g'
  if (key === 'g' || key === 'gr' || key === 'gramme' || key === 'grammes') {
    return { displayUnit: 'g', baseUnit: 'g', factor: 1, isFuzzy: false };
  }
  if (key === 'kg' || key === 'kilo' || key === 'kilos' || key === 'kilogramme' || key === 'kilogrammes') {
    return { displayUnit: 'kg', baseUnit: 'g', factor: 1000, isFuzzy: false };
  }

  // Volume -> base 'ml'
  if (key === 'ml' || key === 'millilitre' || key === 'millilitres') {
    return { displayUnit: 'ml', baseUnit: 'ml', factor: 1, isFuzzy: false };
  }
  if (key === 'cl' || key === 'centilitre' || key === 'centilitres') {
    return { displayUnit: 'cl', baseUnit: 'ml', factor: 10, isFuzzy: false };
  }
  if (key === 'dl' || key === 'decilitre' || key === 'decilitres') {
    return { displayUnit: 'dl', baseUnit: 'ml', factor: 100, isFuzzy: false };
  }
  if (key === 'l' || key === 'litre' || key === 'litres') {
    return { displayUnit: 'L', baseUnit: 'ml', factor: 1000, isFuzzy: false };
  }

  // Spoons (kept distinct, never force-converted to ml)
  if (
    key === 'c. a s' ||
    key === 'c.a.s' ||
    key === 'c a s' ||
    key === 'cas' ||
    key === 'cs' ||
    key === 'cuillere a soupe' ||
    key === 'cuilleres a soupe'
  ) {
    return { displayUnit: 'c. à s.', baseUnit: 'c. à s.', factor: 1, isFuzzy: false };
  }
  if (
    key === 'c. a c' ||
    key === 'c.a.c' ||
    key === 'c a c' ||
    key === 'cac' ||
    key === 'cc' ||
    key === 'cuillere a cafe' ||
    key === 'cuilleres a cafe'
  ) {
    return { displayUnit: 'c. à c.', baseUnit: 'c. à c.', factor: 1, isFuzzy: false };
  }

  // Discrete count units
  const discreteMap: Record<string, string> = {
    piece: 'pièces',
    pieces: 'pièces',
    pc: 'pièces',
    pcs: 'pièces',
    gousse: 'gousses',
    gousses: 'gousses',
    tranche: 'tranches',
    tranches: 'tranches',
    boite: 'boîtes',
    boites: 'boîtes',
    botte: 'bottes',
    bottes: 'bottes',
    brin: 'brins',
    brins: 'brins',
    sachet: 'sachets',
    sachets: 'sachets',
    feuille: 'feuilles',
    feuilles: 'feuilles',
    pincee: 'pincées',
    pincees: 'pincées',
    pave: 'pavés',
    paves: 'pavés',
    filet: 'filets',
    filets: 'filets',
    bouquet: 'bouquets',
    bouquets: 'bouquets',
    rouleau: 'rouleaux',
    rouleaux: 'rouleaux',
    verre: 'verres',
    verres: 'verres',
    pot: 'pots',
    pots: 'pots',
  };

  if (discreteMap[key]) {
    return {
      displayUnit: discreteMap[key],
      baseUnit: discreteMap[key],
      factor: 1,
      isFuzzy: false,
    };
  }

  return { displayUnit: cleaned, baseUnit: key, factor: 1, isFuzzy: false };
}

/**
 * Infer whether a canonical ingredient name is typically a kitchen staple.
 */
export function isAssumedPantryStaple(canonicalName: string): boolean {
  return PANTRY_ASSUMED_KEYS.has(compareKey(canonicalName));
}

/**
 * Normalize a single raw ingredient into 1 or more atomic NormalizedIngredients.
 * - Splits compound names like "sel et poivre" into ["sel", "poivre"]
 * - Extracts alternatives like "herbes de Provence ou basilic" into name + alternative_name
 * - Extracts preparation notes like "parmesan râpé" into name="parmesan", prep_note="râpé"
 * - Detects optional flag if "(facultatif)" or "(optionnel)" is in name
 */
export function normalizeIngredient(
  raw: RawIngredientLike,
  customAliases?: Record<string, string>
): NormalizedIngredient[] {
  let rawName = cleanText(raw.name || '');
  if (!rawName) return [];

  let optional = Boolean(raw.optional);
  if (/\((?:facultatif|optionnel)\)/i.test(rawName)) {
    optional = true;
    rawName = cleanText(rawName.replace(/\((?:facultatif|optionnel)\)/gi, ' '));
  }

  // 1. Check compound patterns (e.g. "sel et poivre", "thym et laurier")
  for (const pattern of COMPOUND_SPLIT_WHITELIST_PATTERNS) {
    if (pattern.test(rawName)) {
      const parts = rawName
        .split(/\s*(?:\bet\b|&|,|\/)\s*/i)
        .map((p) => cleanText(p))
        .filter(Boolean);
      if (parts.length > 1) {
        return parts.flatMap((part, idx) =>
          normalizeIngredient(
            {
              ...raw,
              id: raw.id ? `${raw.id}-${idx + 1}` : undefined,
              name: part,
              optional,
            },
            customAliases
          )
        );
      }
    }
  }

  // 2. Check explicit alternative ("X ou Y")
  let alternativeName: string | null = raw.alternative_name
    ? canonicalizeSingleName(raw.alternative_name, null, customAliases).canonicalName
    : null;

  const ouMatch = rawName.match(/^(.+?)\s+\bou\b\s+(.+)$/i);
  if (ouMatch) {
    rawName = cleanText(ouMatch[1]);
    if (!alternativeName) {
      alternativeName = canonicalizeSingleName(
        ouMatch[2],
        null,
        customAliases
      ).canonicalName;
    }
  }

  // 3. Canonicalize single name & extract prep_note
  const { canonicalName, prepNote, extractedUnit } = canonicalizeSingleName(
    rawName,
    raw.prep_note,
    customAliases
  );

  const rawUnit = cleanText(raw.unit ?? '') || extractedUnit || '';
  const unitInfo = normalizeUnit(rawUnit);

  const quantity =
    raw.quantity !== undefined && raw.quantity !== null && Number.isFinite(raw.quantity)
      ? raw.quantity
      : null;

  const pantryAssumed =
    raw.pantry_assumed !== undefined
      ? Boolean(raw.pantry_assumed)
      : isAssumedPantryStaple(canonicalName);

  return [
    {
      id: raw.id && raw.id.trim() ? raw.id.trim() : `ing-${compareKey(canonicalName).replace(/[^a-z0-9]+/g, '-')}`,
      name: canonicalName,
      quantity,
      unit: unitInfo.displayUnit,
      prep_note: prepNote,
      optional,
      alternative_name: alternativeName,
      pantry_assumed: pantryAssumed,
    },
  ];
}

/**
 * Normalize a full ingredient array for a recipe.
 */
export function normalizeIngredientsList(
  ingredients: RawIngredientLike[],
  customAliases?: Record<string, string>
): NormalizedIngredient[] {
  const out: NormalizedIngredient[] = [];
  for (let i = 0; i < ingredients.length; i++) {
    const raw = ingredients[i];
    const items = normalizeIngredient(
      { ...raw, id: raw.id || `ing-${i + 1}` },
      customAliases
    );
    out.push(...items);
  }
  return out;
}

/**
 * Infer a French shopping category from a canonical ingredient name.
 */
export function inferShoppingCategory(canonicalName: string): string {
  const k = compareKey(canonicalName);

  if (
    /(tomate|courgette|carotte|oignon|ail|echalote|poivron|citron|endive|champignon|portobello|salade|laitue|epinard|brocoli|chou|poireau|aubergine|avocat|concombre|radis|pomme de terre|patate|basilic|persil|coriandre|ciboulette|menthe|thym|romarin|pomme|poire|banane|fraise|framboise|orange|courge|potimarron|butternut)/.test(
      k
    )
  ) {
    return 'Fruits & légumes';
  }

  if (
    /(poulet|dinde|boeuf|bœuf|veau|porc|lardons|jambon|bacon|saucisse|canard|agneau|saumon|cabillaud|thon|crevette|truite|bar|dorade|maquereau|sardine|tofu|tempeh)/.test(
      k
    )
  ) {
    return 'Viandes & poissons';
  }

  if (
    /(parmesan|feta|halloumi|mozzarella|chevre|comte|gruyere|emmental|ricotta|mascarpone|fromage|beurre|creme|lait|skyr|yaourt|oeuf|œuf)/.test(
      k
    )
  ) {
    return 'Crèmerie & œufs';
  }

  if (
    /(pates|fusilli|rigatoni|linguine|spaghetti|penne|tagliatelle|riz|quinoa|boulgour|semoule|couscous|lentille|pois chiche|haricot|farine|avoine|polenta|gnocchi|nouille)/.test(
      k
    )
  ) {
    return 'Pâtes, riz & céréales';
  }

  if (
    /(sel|poivre|huile|vinaigre|moutarde|sauce soja|miel|sucre|herbes de provence|origan|paprika|cumin|curry|curcuma|cannelle|muscade|piment|laurier|bouillon|concentre|pesto|tahini|sauce)/.test(
      k
    )
  ) {
    return 'Épices & condiments';
  }

  if (/(pain|baguette|pate feuilletee|pate brisee|tortilla|wrap|pita|brioche)/.test(k)) {
    return 'Boulangerie';
  }

  if (/(lait de coco|tomates pelees|pignons|noix|amande|noisette|olive|capres|cornichon|chocolat)/.test(k)) {
    return 'Épicerie salée';
  }

  return 'Autres';
}

/**
 * Format a numeric quantity + unit nicely in French (e.g. "80 g", "1,5 L", "3 pièces").
 */
export function formatFrenchQuantity(qty: number | null, unit: string | null): string {
  if (qty === null || !Number.isFinite(qty)) {
    return (unit ?? '').trim();
  }

  let displayQty = qty;
  let displayUnit = (unit ?? '').trim();

  // Pretty scale g -> kg and ml -> L when >= 1000
  if (displayUnit === 'g' && displayQty >= 1000) {
    displayQty = Math.round((displayQty / 1000) * 100) / 100;
    displayUnit = 'kg';
  } else if (displayUnit === 'ml' && displayQty >= 1000) {
    displayQty = Math.round((displayQty / 1000) * 100) / 100;
    displayUnit = 'L';
  } else {
    displayQty = Math.round(displayQty * 100) / 100;
  }

  let numStr: string;
  if (Number.isInteger(displayQty)) {
    numStr = String(displayQty);
  } else {
    const rounded1 = Math.round(displayQty * 10) / 10;
    const val = Math.abs(displayQty - rounded1) < 0.03 ? rounded1 : displayQty;
    numStr = String(val).replace('.', ',');
  }

  return displayUnit ? `${numStr} ${displayUnit}` : numStr;
}

/**
 * Evaluate a canonical ingredient against the household's pantry items.
 */
export function evaluatePantryAvailability(
  canonicalName: string,
  pantryAssumed: boolean,
  pantryItems: PantryItemLike[]
): {
  availability: ShoppingAvailability;
  pantryItemId: string | null;
  pantryNotice: string | null;
} {
  const key = compareKey(canonicalName);
  const match = pantryItems.find((p) => compareKey(p.name) === key);

  if (match) {
    if (match.status === 'dispo') {
      return {
        availability: 'deja_en_cuisine',
        pantryItemId: match.id,
        pantryNotice: null,
      };
    }
    if (match.status === 'bientot_fini') {
      return {
        availability: 'a_acheter',
        pantryItemId: match.id,
        pantryNotice: 'bientôt fini en cuisine',
      };
    }
    // status === 'fini'
    return {
      availability: 'a_acheter',
      pantryItemId: match.id,
      pantryNotice: null,
    };
  }

  if (pantryAssumed) {
    return {
      availability: 'deja_en_cuisine',
      pantryItemId: null,
      pantryNotice: 'présumé en cuisine, à confirmer',
    };
  }

  return {
    availability: 'a_acheter',
    pantryItemId: null,
    pantryNotice: null,
  };
}

/**
 * Format a shopping item display quantity string combining numeric quantity,
 * fuzzy notes, alternatives, and pantry notices.
 */
export function buildShoppingQuantityDisplay(params: {
  neededQuantity: number | null;
  neededUnit: string | null;
  fuzzyNotes?: string[];
  alternatives?: string[];
  pantryNotice?: string | null;
}): string {
  const parts: string[] = [];
  const baseQty = formatFrenchQuantity(params.neededQuantity, params.neededUnit);
  if (baseQty) parts.push(baseQty);

  if (params.fuzzyNotes && params.fuzzyNotes.length > 0) {
    parts.push(params.fuzzyNotes.join(', '));
  }
  if (params.alternatives && params.alternatives.length > 0) {
    parts.push(`ou ${params.alternatives.join(' / ')}`);
  }
  if (params.pantryNotice) {
    parts.push(params.pantryNotice);
  }
  return parts.join(' · ');
}

/**
 * Generate merged, normalized, pantry-aware shopping lines from one or more recipe sources.
 *
 * Rules:
 * - Splits compounds ("sel et poivre" -> 2 lines)
 * - Extracts prep_notes & merges them without duplicates
 * - Merges identical canonical_name + compatible unit (g/kg -> g, ml/cl/dl/L -> ml)
 * - Keeps fuzzy / null quantities ("au goût", "selon l'envie") as notes, never summed numerically
 * - Keeps alternatives as notes on the principal item
 * - Splits into 'a_acheter' vs 'deja_en_cuisine' based on household pantry_items & pantry_assumed
 */
export function aggregateRecipeIngredients(
  inputs: ShoppingAggregationInput[],
  pantryItems: PantryItemLike[],
  customAliases?: Record<string, string>
): AggregatedShoppingLine[] {
  interface Bucket {
    canonical_name: string;
    compare_key: string;
    baseUnit: string; // 'g', 'ml', 'c. à s.', 'pièces', '', 'fuzzy', etc.
    numericSum: number | null;
    prepNotes: Map<string, string>;
    sources: Map<string, string>;
    alternatives: Map<string, string>;
    fuzzyNotes: Map<string, string>;
    pantryAssumed: boolean;
  }

  const buckets = new Map<string, Bucket>();

  for (const input of inputs) {
    const scale = input.scaleFactor ?? 1;
    const normalizedItems = normalizeIngredient(input.ingredient, customAliases);

    for (const item of normalizedItems) {
      const cKey = compareKey(item.name);
      const unitInfo = normalizeUnit(item.unit);

      const isFuzzyQty =
        item.quantity === null || unitInfo.isFuzzy || !Number.isFinite(item.quantity);

      // Determine bucket key:
      // If an item has a fuzzy/null quantity, attach it to an existing bucket for the same
      // canonical_name if one already exists; otherwise use `${cKey}::fuzzy`.
      // Conversely, if a numeric item arrives and only a fuzzy bucket exists for cKey, upgrade it.
      let bucketKey = `${cKey}::${isFuzzyQty ? 'fuzzy' : unitInfo.baseUnit}`;
      let bucket = buckets.get(bucketKey);

      if (!bucket && isFuzzyQty) {
        // Attach fuzzy note to first existing numeric bucket for same canonical ingredient
        for (const [k, existing] of buckets.entries()) {
          if (existing.compare_key === cKey) {
            bucketKey = k;
            bucket = existing;
            break;
          }
        }
      } else if (!bucket && !isFuzzyQty) {
        // Upgrade existing fuzzy-only bucket for same canonical ingredient
        const fuzzyKey = `${cKey}::fuzzy`;
        const fuzzyBucket = buckets.get(fuzzyKey);
        if (fuzzyBucket) {
          buckets.delete(fuzzyKey);
          fuzzyBucket.baseUnit = unitInfo.baseUnit;
          buckets.set(bucketKey, fuzzyBucket);
          bucket = fuzzyBucket;
        }
      }

      if (!bucket) {
        bucket = {
          canonical_name: item.name,
          compare_key: cKey,
          baseUnit: isFuzzyQty ? '' : unitInfo.baseUnit,
          numericSum: null,
          prepNotes: new Map(),
          sources: new Map(),
          alternatives: new Map(),
          fuzzyNotes: new Map(),
          pantryAssumed: item.pantry_assumed,
        };
        buckets.set(bucketKey, bucket);
      }

      // Accumulate numeric quantity in base unit
      if (!isFuzzyQty && item.quantity !== null) {
        const scaled = item.quantity * scale * unitInfo.factor;
        bucket.numericSum = (bucket.numericSum ?? 0) + scaled;
      } else {
        const fuzzyLabel = unitInfo.displayUnit || 'au goût';
        const fKey = compareKey(fuzzyLabel);
        if (fKey && !bucket.fuzzyNotes.has(fKey)) {
          bucket.fuzzyNotes.set(fKey, fuzzyLabel);
        }
      }

      if (item.prep_note) {
        const pKey = compareKey(item.prep_note);
        if (pKey && !bucket.prepNotes.has(pKey)) {
          bucket.prepNotes.set(pKey, item.prep_note);
        }
      }

      if (input.sourceLabel) {
        const sKey = compareKey(input.sourceLabel);
        if (sKey && !bucket.sources.has(sKey)) {
          bucket.sources.set(sKey, input.sourceLabel);
        }
      }

      if (item.alternative_name) {
        const aKey = compareKey(item.alternative_name);
        if (aKey && !bucket.alternatives.has(aKey)) {
          bucket.alternatives.set(aKey, item.alternative_name);
        }
      }

      if (item.pantry_assumed) {
        bucket.pantryAssumed = true;
      }
    }
  }

  const lines: AggregatedShoppingLine[] = [];

  for (const bucket of buckets.values()) {
    const pantryEval = evaluatePantryAvailability(
      bucket.canonical_name,
      bucket.pantryAssumed,
      pantryItems
    );

    const neededQty =
      bucket.numericSum !== null ? Math.round(bucket.numericSum * 100) / 100 : null;
    const neededUnit = neededQty !== null ? bucket.baseUnit || null : null;
    const prepNotes = Array.from(bucket.prepNotes.values());
    const sources = Array.from(bucket.sources.values());
    const alternatives = Array.from(bucket.alternatives.values());
    const fuzzyNotes = Array.from(bucket.fuzzyNotes.values());

    const quantityDisplay = buildShoppingQuantityDisplay({
      neededQuantity: neededQty,
      neededUnit,
      fuzzyNotes,
      alternatives,
      pantryNotice: pantryEval.pantryNotice,
    });

    const displayName =
      bucket.canonical_name.charAt(0).toUpperCase() + bucket.canonical_name.slice(1);

    lines.push({
      canonical_name: bucket.canonical_name,
      compare_key: bucket.compare_key,
      name: displayName,
      needed_quantity: neededQty,
      needed_unit: neededUnit,
      quantity: quantityDisplay,
      prep_notes: prepNotes,
      sources,
      alternatives,
      fuzzy_notes: fuzzyNotes,
      availability: pantryEval.availability,
      pantry_item_id: pantryEval.pantryItemId,
      pantry_assumed: bucket.pantryAssumed,
      pantry_notice: pantryEval.pantryNotice,
      forced_to_buy: false,
      category: inferShoppingCategory(bucket.canonical_name),
      unit_group: neededUnit ?? 'fuzzy',
    });
  }

  // Sort by category then canonical_name
  lines.sort((a, b) => {
    const catCmp = a.category.localeCompare(b.category, 'fr');
    if (catCmp !== 0) return catCmp;
    return a.canonical_name.localeCompare(b.canonical_name, 'fr');
  });

  return lines;
}

/**
 * Combine an existing active shopping item with a newly aggregated line
 * when they share the same canonical_name + availability and compatible units.
 */
export function mergeIntoExistingShoppingLine(
  existing: {
    needed_quantity?: number | null;
    needed_unit?: string | null;
    prep_notes?: string[];
    sources?: string[];
    quantity?: string;
  },
  incoming: AggregatedShoppingLine
): {
  needed_quantity: number | null;
  needed_unit: string | null;
  prep_notes: string[];
  sources: string[];
  quantity: string;
} {
  const existingUnitInfo = normalizeUnit(existing.needed_unit);
  const incomingUnitInfo = normalizeUnit(incoming.needed_unit);

  let neededQuantity: number | null = incoming.needed_quantity;
  let neededUnit: string | null = incoming.needed_unit;

  const bothNumeric =
    existing.needed_quantity !== undefined &&
    existing.needed_quantity !== null &&
    Number.isFinite(existing.needed_quantity) &&
    incoming.needed_quantity !== null &&
    Number.isFinite(incoming.needed_quantity);

  if (bothNumeric && existingUnitInfo.baseUnit === incomingUnitInfo.baseUnit) {
    const sum =
      existing.needed_quantity! * existingUnitInfo.factor +
      incoming.needed_quantity! * incomingUnitInfo.factor;
    neededQuantity = Math.round(sum * 100) / 100;
    neededUnit = existingUnitInfo.baseUnit || incomingUnitInfo.baseUnit || null;
  } else if (
    existing.needed_quantity !== undefined &&
    existing.needed_quantity !== null &&
    incoming.needed_quantity === null
  ) {
    neededQuantity = existing.needed_quantity;
    neededUnit = existing.needed_unit ?? null;
  }

  const prepMap = new Map<string, string>();
  for (const p of [...(existing.prep_notes ?? []), ...incoming.prep_notes]) {
    const k = compareKey(p);
    if (k && !prepMap.has(k)) prepMap.set(k, p);
  }

  const sourceMap = new Map<string, string>();
  for (const s of [...(existing.sources ?? []), ...incoming.sources]) {
    const k = compareKey(s);
    if (k && !sourceMap.has(k)) sourceMap.set(k, s);
  }

  const quantity = buildShoppingQuantityDisplay({
    neededQuantity,
    neededUnit,
    fuzzyNotes: incoming.fuzzy_notes,
    alternatives: incoming.alternatives,
    pantryNotice: incoming.pantry_notice,
  });

  return {
    needed_quantity: neededQuantity,
    needed_unit: neededUnit,
    prep_notes: Array.from(prepMap.values()),
    sources: Array.from(sourceMap.values()),
    quantity,
  };
}

/**
 * Build deterministic external_id for Muse from-recipes generation, e.g.:
 * "muse:2026-W51:parmesan" (or with unit suffix if same ingredient appears in incompatible units).
 */
export function buildDeterministicExternalId(
  scopeTag: string,
  canonicalName: string,
  unitSuffix?: string
): string {
  const slug = compareKey(canonicalName)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (unitSuffix && unitSuffix !== 'fuzzy') {
    const uSlug = compareKey(unitSuffix).replace(/[^a-z0-9]+/g, '-');
    return `muse:${scopeTag}:${slug}:${uSlug}`;
  }
  return `muse:${scopeTag}:${slug}`;
}
