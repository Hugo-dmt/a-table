import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  aggregateRecipeIngredients,
  buildDeterministicExternalId,
  canonicalizeSingleName,
  compareKey,
  isInPantry,
  normalizeIngredientsList,
  type NormalizedIngredient,
  type PantryItemLike,
  type RawIngredientLike,
  type ShoppingAggregationInput,
} from '../_shared/ingredients.ts';

const ALLOWED_STATUSES = ['a_tester', 'favorite', 'archivee', 'a_completer'] as const;
type RecipeStatus = (typeof ALLOWED_STATUSES)[number];

const ALLOWED_EFFORTS = ['express', 'semaine', 'plaisir'] as const;
type RecipeEffort = (typeof ALLOWED_EFFORTS)[number];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TAG_PALETTE = [
  '#D95D39',
  '#3D7A5A',
  '#C88A2E',
  '#7A5490',
  '#3B6E8C',
  '#B8505C',
];

const POST_ALLOWED_KEYS = new Set([
  'external_id',
  'title',
  'description',
  'servings',
  'prep_time',
  'cook_time',
  'ingredients',
  'steps',
  'tags',
  'rating',
  'emoji',
  'accent_color',
  'source_url',
  'source_name',
  'status',
  'season',
  'effort',
  'notes',
]);

const INGREDIENT_ALLOWED_KEYS = new Set([
  'id',
  'name',
  'quantity',
  'unit',
  'prep_note',
  'optional',
  'alternative_name',
]);

const PATCH_ALLOWED_KEYS = new Set(['rating', 'status', 'notes', 'tags']);

const MAX_BULK_RECIPES = 200;

type IngredientInput = NormalizedIngredient;

interface ValidatedRecipePayload {
  external_id: string | null;
  title: string;
  description: string;
  servings: number;
  prep_time: number;
  cook_time: number;
  ingredients: IngredientInput[];
  steps: string[];
  tags?: string[];
  rating: number | null;
  emoji: string;
  accent_color: string;
  source_url: string | null;
  source_name: string | null;
  status: RecipeStatus;
  season: string[];
  effort: RecipeEffort | null;
  notes: string;
}

interface ValidatedPatchPayload {
  rating?: number | null;
  status?: RecipeStatus;
  notes?: string;
  tags?: string[];
}

interface RecipeDbRow {
  id: string;
  household_id: string;
  external_id: string | null;
  title: string;
  description: string;
  servings: number;
  prep_time: number;
  cook_time: number;
  ingredients: IngredientInput[];
  steps: string[];
  rating: number | null;
  accent_color: string;
  emoji: string;
  source_url: string | null;
  source_name: string | null;
  status: RecipeStatus;
  season: string[];
  effort: RecipeEffort | null;
  notes: string;
  created_at: string;
  updated_at: string;
  recipe_tags?: Array<{ tags: { id: string; name: string; color: string } | null }>;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-api-key',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(message: string, status: number, details?: unknown): Response {
  const payload: Record<string, unknown> = { error: message };
  if (details !== undefined) {
    payload.details = details;
  }
  return jsonResponse(payload, status);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests so neither
 * length nor prefix timing leaks information about the secret.
 */
async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeRoute(pathname: string): string[] {
  const segments = pathname.split('/').filter(Boolean);
  // Strip optional /functions/v1 prefix and /muse-api function slug
  let idx = 0;
  if (segments[idx] === 'functions' && segments[idx + 1] === 'v1') {
    idx += 2;
  }
  if (segments[idx] === 'muse-api') {
    idx += 1;
  }
  return segments.slice(idx);
}

function validateStringArray(
  value: unknown,
  field: string,
  options: { allowEmptyItems?: boolean; deduplicate?: boolean } = {}
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: `'${field}' doit être un tableau de chaînes.` };
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item !== 'string') {
      return { ok: false, error: `'${field}[${i}]' doit être une chaîne.` };
    }
    const trimmed = item.trim();
    if (!options.allowEmptyItems && trimmed.length === 0) {
      return { ok: false, error: `'${field}[${i}]' ne peut pas être vide.` };
    }
    if (options.deduplicate) {
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
    }
    result.push(trimmed);
  }
  return { ok: true, value: result };
}

function validateIngredients(
  value: unknown
): { ok: true; value: IngredientInput[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: `'ingredients' doit être un tableau.` };
  }
  const rawResult: RawIngredientLike[] = [];
  for (let i = 0; i < value.length; i++) {
    const raw = value[i];
    if (!isPlainObject(raw)) {
      return { ok: false, error: `'ingredients[${i}]' doit être un objet.` };
    }
    for (const key of Object.keys(raw)) {
      if (!INGREDIENT_ALLOWED_KEYS.has(key)) {
        return {
          ok: false,
          error: `Champ non autorisé '${key}' dans 'ingredients[${i}]'.`,
        };
      }
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
      return {
        ok: false,
        error: `'ingredients[${i}].name' est requis et doit être une chaîne non vide.`,
      };
    }
    let id: string;
    if (raw.id === undefined) {
      id = crypto.randomUUID();
    } else if (typeof raw.id === 'string' && raw.id.trim().length > 0) {
      id = raw.id.trim();
    } else {
      return {
        ok: false,
        error: `'ingredients[${i}].id' doit être une chaîne non vide.`,
      };
    }

    let quantity: number | null = null;
    if (raw.quantity !== undefined && raw.quantity !== null) {
      if (typeof raw.quantity !== 'number' || !Number.isFinite(raw.quantity)) {
        return {
          ok: false,
          error: `'ingredients[${i}].quantity' doit être un nombre fini ou null.`,
        };
      }
      quantity = raw.quantity;
    }

    let unit = '';
    if (raw.unit !== undefined && raw.unit !== null) {
      if (typeof raw.unit !== 'string') {
        return {
          ok: false,
          error: `'ingredients[${i}].unit' doit être une chaîne ou null.`,
        };
      }
      unit = raw.unit.trim();
    }

    let prep_note: string | null = null;
    if (raw.prep_note !== undefined && raw.prep_note !== null) {
      if (typeof raw.prep_note !== 'string') {
        return {
          ok: false,
          error: `'ingredients[${i}].prep_note' doit être une chaîne ou null.`,
        };
      }
      prep_note = raw.prep_note.trim() || null;
    }

    let optional: boolean | undefined;
    if (raw.optional !== undefined) {
      if (typeof raw.optional !== 'boolean') {
        return {
          ok: false,
          error: `'ingredients[${i}].optional' doit être un booléen.`,
        };
      }
      optional = raw.optional;
    }

    let alternative_name: string | null = null;
    if (raw.alternative_name !== undefined && raw.alternative_name !== null) {
      if (typeof raw.alternative_name !== 'string') {
        return {
          ok: false,
          error: `'ingredients[${i}].alternative_name' doit être une chaîne ou null.`,
        };
      }
      alternative_name = raw.alternative_name.trim() || null;
    }

    rawResult.push({
      id,
      name: raw.name.trim(),
      quantity,
      unit,
      prep_note,
      optional,
      alternative_name,
    });
  }

  return { ok: true, value: normalizeIngredientsList(rawResult) };
}

function validateRecipeInput(
  raw: unknown,
  indexLabel?: string
): { ok: true; value: ValidatedRecipePayload } | { ok: false; error: string } {
  const prefix = indexLabel ? `${indexLabel}: ` : '';
  if (!isPlainObject(raw)) {
    return { ok: false, error: `${prefix}La recette doit être un objet JSON.` };
  }

  for (const key of Object.keys(raw)) {
    if (!POST_ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        error: `${prefix}Champ non autorisé '${key}'.`,
      };
    }
  }

  if (typeof raw.title !== 'string' || raw.title.trim().length === 0) {
    return {
      ok: false,
      error: `${prefix}'title' est requis et doit être une chaîne non vide.`,
    };
  }

  let external_id: string | null = null;
  if (raw.external_id !== undefined && raw.external_id !== null) {
    if (typeof raw.external_id !== 'string' || raw.external_id.trim().length === 0) {
      return {
        ok: false,
        error: `${prefix}'external_id' doit être une chaîne non vide ou null.`,
      };
    }
    external_id = raw.external_id.trim();
  }

  let description = '';
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') {
      return { ok: false, error: `${prefix}'description' doit être une chaîne.` };
    }
    description = raw.description;
  }

  let servings = 2;
  if (raw.servings !== undefined) {
    if (
      typeof raw.servings !== 'number' ||
      !Number.isInteger(raw.servings) ||
      raw.servings <= 0
    ) {
      return {
        ok: false,
        error: `${prefix}'servings' doit être un entier strictement positif.`,
      };
    }
    servings = raw.servings;
  }

  let prep_time = 15;
  if (raw.prep_time !== undefined) {
    if (
      typeof raw.prep_time !== 'number' ||
      !Number.isInteger(raw.prep_time) ||
      raw.prep_time < 0
    ) {
      return {
        ok: false,
        error: `${prefix}'prep_time' doit être un entier positif ou nul.`,
      };
    }
    prep_time = raw.prep_time;
  }

  let cook_time = 20;
  if (raw.cook_time !== undefined) {
    if (
      typeof raw.cook_time !== 'number' ||
      !Number.isInteger(raw.cook_time) ||
      raw.cook_time < 0
    ) {
      return {
        ok: false,
        error: `${prefix}'cook_time' doit être un entier positif ou nul.`,
      };
    }
    cook_time = raw.cook_time;
  }

  let ingredients: IngredientInput[] = [];
  if (raw.ingredients !== undefined) {
    const ingRes = validateIngredients(raw.ingredients);
    if (!ingRes.ok) return { ok: false, error: `${prefix}${ingRes.error}` };
    ingredients = ingRes.value;
  }

  let steps: string[] = [];
  if (raw.steps !== undefined) {
    const stepsRes = validateStringArray(raw.steps, 'steps');
    if (!stepsRes.ok) return { ok: false, error: `${prefix}${stepsRes.error}` };
    steps = stepsRes.value;
  }

  let tags: string[] | undefined;
  if (raw.tags !== undefined) {
    const tagsRes = validateStringArray(raw.tags, 'tags', { deduplicate: true });
    if (!tagsRes.ok) return { ok: false, error: `${prefix}${tagsRes.error}` };
    tags = tagsRes.value;
  }

  let rating: number | null = null;
  if (raw.rating !== undefined && raw.rating !== null) {
    if (
      typeof raw.rating !== 'number' ||
      !Number.isInteger(raw.rating) ||
      raw.rating < 1 ||
      raw.rating > 5
    ) {
      return {
        ok: false,
        error: `${prefix}'rating' doit être un entier entre 1 et 5, ou null.`,
      };
    }
    rating = raw.rating;
  }

  let emoji = '🍽️';
  if (raw.emoji !== undefined) {
    if (typeof raw.emoji !== 'string' || raw.emoji.trim().length === 0) {
      return {
        ok: false,
        error: `${prefix}'emoji' doit être une chaîne non vide.`,
      };
    }
    emoji = raw.emoji.trim();
  }

  let accent_color = '#F3E5DC';
  if (raw.accent_color !== undefined) {
    if (
      typeof raw.accent_color !== 'string' ||
      raw.accent_color.trim().length === 0
    ) {
      return {
        ok: false,
        error: `${prefix}'accent_color' doit être une chaîne non vide.`,
      };
    }
    accent_color = raw.accent_color.trim();
  }

  let source_url: string | null = null;
  if (raw.source_url !== undefined && raw.source_url !== null) {
    if (typeof raw.source_url !== 'string') {
      return {
        ok: false,
        error: `${prefix}'source_url' doit être une URL valide ou null.`,
      };
    }
    const trimmedUrl = raw.source_url.trim();
    if (trimmedUrl.length > 0) {
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return {
            ok: false,
            error: `${prefix}'source_url' doit utiliser http:// ou https://.`,
          };
        }
        source_url = parsed.toString();
      } catch {
        return {
          ok: false,
          error: `${prefix}'source_url' n'est pas une URL valide.`,
        };
      }
    }
  }

  let source_name: string | null = null;
  if (raw.source_name !== undefined && raw.source_name !== null) {
    if (typeof raw.source_name !== 'string') {
      return {
        ok: false,
        error: `${prefix}'source_name' doit être une chaîne ou null.`,
      };
    }
    source_name = raw.source_name.trim() || null;
  }

  let status: RecipeStatus = 'a_tester';
  if (raw.status !== undefined) {
    if (
      typeof raw.status !== 'string' ||
      !(ALLOWED_STATUSES as readonly string[]).includes(raw.status)
    ) {
      return {
        ok: false,
        error: `${prefix}'status' doit être parmi : ${ALLOWED_STATUSES.join(', ')}.`,
      };
    }
    status = raw.status as RecipeStatus;
  }

  let season: string[] = [];
  if (raw.season !== undefined) {
    const seasonRes = validateStringArray(raw.season, 'season', {
      deduplicate: true,
    });
    if (!seasonRes.ok) return { ok: false, error: `${prefix}${seasonRes.error}` };
    season = seasonRes.value;
  }

  let effort: RecipeEffort | null = null;
  if (raw.effort !== undefined && raw.effort !== null) {
    if (
      typeof raw.effort !== 'string' ||
      !(ALLOWED_EFFORTS as readonly string[]).includes(raw.effort)
    ) {
      return {
        ok: false,
        error: `${prefix}'effort' doit être parmi : ${ALLOWED_EFFORTS.join(', ')}, ou null.`,
      };
    }
    effort = raw.effort as RecipeEffort;
  }

  let notes = '';
  if (raw.notes !== undefined) {
    if (typeof raw.notes !== 'string') {
      return { ok: false, error: `${prefix}'notes' doit être une chaîne.` };
    }
    notes = raw.notes;
  }

  return {
    ok: true,
    value: {
      external_id,
      title: raw.title.trim(),
      description,
      servings,
      prep_time,
      cook_time,
      ingredients,
      steps,
      tags,
      rating,
      emoji,
      accent_color,
      source_url,
      source_name,
      status,
      season,
      effort,
      notes,
    },
  };
}

function validatePatchInput(
  raw: unknown
): { ok: true; value: ValidatedPatchPayload } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Le corps de la requête doit être un objet JSON.' };
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return {
      ok: false,
      error: 'Au moins un champ parmi rating, status, notes ou tags est requis.',
    };
  }
  for (const key of keys) {
    if (!PATCH_ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        error: `Champ non autorisé '${key}' pour PATCH (autorisés : rating, status, notes, tags).`,
      };
    }
  }

  const out: ValidatedPatchPayload = {};

  if ('rating' in raw) {
    if (raw.rating === null) {
      out.rating = null;
    } else if (
      typeof raw.rating === 'number' &&
      Number.isInteger(raw.rating) &&
      raw.rating >= 1 &&
      raw.rating <= 5
    ) {
      out.rating = raw.rating;
    } else {
      return {
        ok: false,
        error: `'rating' doit être un entier entre 1 et 5, ou null.`,
      };
    }
  }

  if ('status' in raw) {
    if (
      typeof raw.status === 'string' &&
      (ALLOWED_STATUSES as readonly string[]).includes(raw.status)
    ) {
      out.status = raw.status as RecipeStatus;
    } else {
      return {
        ok: false,
        error: `'status' doit être parmi : ${ALLOWED_STATUSES.join(', ')}.`,
      };
    }
  }

  if ('notes' in raw) {
    if (typeof raw.notes !== 'string') {
      return { ok: false, error: `'notes' doit être une chaîne.` };
    }
    out.notes = raw.notes;
  }

  if ('tags' in raw) {
    const tagsRes = validateStringArray(raw.tags, 'tags', { deduplicate: true });
    if (!tagsRes.ok) return { ok: false, error: tagsRes.error };
    out.tags = tagsRes.value;
  }

  return { ok: true, value: out };
}

function serializeRecipe(row: RecipeDbRow) {
  const tags = (row.recipe_tags ?? [])
    .map((rt) => rt.tags?.name)
    .filter((name): name is string => typeof name === 'string')
    .sort((a, b) => a.localeCompare(b, 'fr'));

  return {
    id: row.id,
    external_id: row.external_id,
    title: row.title,
    description: row.description,
    servings: row.servings,
    prep_time: row.prep_time,
    cook_time: row.cook_time,
    ingredients: row.ingredients ?? [],
    steps: row.steps ?? [],
    tags,
    rating: row.rating,
    emoji: row.emoji,
    accent_color: row.accent_color,
    source_url: row.source_url,
    source_name: row.source_name,
    status: row.status,
    season: row.season ?? [],
    effort: row.effort,
    notes: row.notes ?? '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const RECIPE_SELECT = `
  id,
  household_id,
  external_id,
  title,
  description,
  servings,
  prep_time,
  cook_time,
  ingredients,
  steps,
  rating,
  accent_color,
  emoji,
  source_url,
  source_name,
  status,
  season,
  effort,
  notes,
  created_at,
  updated_at,
  recipe_tags (
    tags (
      id,
      name,
      color
    )
  )
`;

async function ensureTags(
  admin: SupabaseClient,
  householdId: string,
  tagNames: string[]
): Promise<Map<string, string>> {
  const uniqueNames = Array.from(new Set(tagNames.map((t) => t.trim()).filter(Boolean)));
  const tagMap = new Map<string, string>();
  if (uniqueNames.length === 0) return tagMap;

  const { data: existingTags, error: fetchError } = await admin
    .from('tags')
    .select('id, name')
    .eq('household_id', householdId);

  if (fetchError) {
    throw new Error(`Erreur lecture des tags: ${fetchError.message}`);
  }

  for (const t of existingTags ?? []) {
    tagMap.set((t.name as string).toLowerCase(), t.id as string);
  }

  const missing = uniqueNames.filter((name) => !tagMap.has(name.toLowerCase()));
  if (missing.length > 0) {
    const startIdx = (existingTags ?? []).length;
    const toInsert = missing.map((name, i) => ({
      household_id: householdId,
      name,
      color: TAG_PALETTE[(startIdx + i) % TAG_PALETTE.length],
    }));

    const { data: inserted, error: insertError } = await admin
      .from('tags')
      .upsert(toInsert, { onConflict: 'household_id,name', ignoreDuplicates: true })
      .select('id, name');

    if (insertError) {
      throw new Error(`Erreur création des tags: ${insertError.message}`);
    }

    for (const t of inserted ?? []) {
      tagMap.set((t.name as string).toLowerCase(), t.id as string);
    }

    // Re-fetch any tag that was skipped by ignoreDuplicates due to case/race
    if (missing.some((name) => !tagMap.has(name.toLowerCase()))) {
      const { data: refreshed, error: refreshError } = await admin
        .from('tags')
        .select('id, name')
        .eq('household_id', householdId);
      if (refreshError) {
        throw new Error(`Erreur synchronisation des tags: ${refreshError.message}`);
      }
      for (const t of refreshed ?? []) {
        tagMap.set((t.name as string).toLowerCase(), t.id as string);
      }
    }
  }

  return tagMap;
}

async function replaceRecipeTags(
  admin: SupabaseClient,
  recipeId: string,
  tagNames: string[],
  tagMap: Map<string, string>
): Promise<void> {
  const { error: clearError } = await admin
    .from('recipe_tags')
    .delete()
    .eq('recipe_id', recipeId);

  if (clearError) {
    throw new Error(`Erreur mise à jour des liens tags: ${clearError.message}`);
  }

  const tagIds = Array.from(
    new Set(
      tagNames
        .map((name) => tagMap.get(name.toLowerCase()))
        .filter((id): id is string => typeof id === 'string')
    )
  );

  if (tagIds.length > 0) {
    const { error: linkError } = await admin.from('recipe_tags').insert(
      tagIds.map((tag_id) => ({ recipe_id: recipeId, tag_id }))
    );
    if (linkError) {
      throw new Error(`Erreur liaison des tags: ${linkError.message}`);
    }
  }
}

async function handleGetRecipes(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  const statusParam = url.searchParams.get('status')?.trim();
  const seasonParam = url.searchParams.get('season')?.trim();
  const effortParam = url.searchParams.get('effort')?.trim();
  const qParam = url.searchParams.get('q')?.trim();

  if (
    statusParam &&
    !(ALLOWED_STATUSES as readonly string[]).includes(statusParam)
  ) {
    return errorResponse(
      `Paramètre 'status' invalide. Valeurs autorisées : ${ALLOWED_STATUSES.join(', ')}.`,
      400
    );
  }

  if (
    effortParam &&
    !(ALLOWED_EFFORTS as readonly string[]).includes(effortParam)
  ) {
    return errorResponse(
      `Paramètre 'effort' invalide. Valeurs autorisées : ${ALLOWED_EFFORTS.join(', ')}.`,
      400
    );
  }

  let query = admin
    .from('recipes')
    .select(RECIPE_SELECT)
    .eq('household_id', householdId)
    .order('updated_at', { ascending: false });

  if (statusParam) {
    query = query.eq('status', statusParam);
  }
  if (effortParam) {
    query = query.eq('effort', effortParam);
  }
  if (seasonParam) {
    const seasons = seasonParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (seasons.length > 0) {
      query = query.overlaps('season', seasons);
    }
  }

  const { data, error } = await query;
  if (error) {
    return errorResponse('Erreur lors de la lecture des recettes.', 500, error.message);
  }

  let recipes = ((data ?? []) as unknown as RecipeDbRow[]).map(serializeRecipe);

  if (qParam) {
    const needle = qParam.toLowerCase();
    recipes = recipes.filter((r) => {
      if (r.title.toLowerCase().includes(needle)) return true;
      if (r.description.toLowerCase().includes(needle)) return true;
      if (r.notes.toLowerCase().includes(needle)) return true;
      if (r.source_name?.toLowerCase().includes(needle)) return true;
      if (r.tags.some((t) => t.toLowerCase().includes(needle))) return true;
      if (r.ingredients.some((ing) => ing.name.toLowerCase().includes(needle))) {
        return true;
      }
      return false;
    });
  }

  return jsonResponse({ recipes, count: recipes.length });
}

async function handlePostRecipes(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const isBulk = Array.isArray(rawBody);
  const rawItems: unknown[] = isBulk ? rawBody : [rawBody];

  if (rawItems.length === 0) {
    return errorResponse('La liste de recettes ne peut pas être vide.', 400);
  }
  if (rawItems.length > MAX_BULK_RECIPES) {
    return errorResponse(
      `Import limité à ${MAX_BULK_RECIPES} recettes par requête.`,
      400
    );
  }

  const validated: ValidatedRecipePayload[] = [];
  const seenExternalIds = new Set<string>();
  for (let i = 0; i < rawItems.length; i++) {
    const label = isBulk ? `recipes[${i}]` : undefined;
    const res = validateRecipeInput(rawItems[i], label);
    if (!res.ok) {
      return errorResponse(res.error, 400);
    }
    if (res.value.external_id !== null) {
      if (seenExternalIds.has(res.value.external_id)) {
        return errorResponse(
          `Doublon 'external_id' dans la requête : '${res.value.external_id}'.`,
          400
        );
      }
      seenExternalIds.add(res.value.external_id);
    }
    validated.push(res.value);
  }

  // Pre-fetch existing recipes matching external_ids in this household
  const externalIds = validated
    .map((r) => r.external_id)
    .filter((id): id is string => id !== null);

  const existingByExternalId = new Map<string, string>();
  if (externalIds.length > 0) {
    const { data: existingRows, error: existingError } = await admin
      .from('recipes')
      .select('id, external_id')
      .eq('household_id', householdId)
      .in('external_id', externalIds);

    if (existingError) {
      return errorResponse(
        'Erreur lors de la vérification des recettes existantes.',
        500,
        existingError.message
      );
    }

    for (const row of existingRows ?? []) {
      if (typeof row.external_id === 'string') {
        existingByExternalId.set(row.external_id, row.id as string);
      }
    }
  }

  // Ensure all referenced tags exist once for the entire batch
  const allTagNames = validated.flatMap((r) => r.tags ?? []);
  const tagMap = await ensureTags(admin, householdId, allTagNames);

  const results: Array<{
    id: string;
    external_id: string | null;
    action: 'created' | 'updated';
  }> = [];

  for (const item of validated) {
    const dbPayload = {
      household_id: householdId,
      external_id: item.external_id,
      title: item.title,
      description: item.description,
      servings: item.servings,
      prep_time: item.prep_time,
      cook_time: item.cook_time,
      ingredients: item.ingredients,
      steps: item.steps,
      rating: item.rating,
      emoji: item.emoji,
      accent_color: item.accent_color,
      source_url: item.source_url,
      source_name: item.source_name,
      status: item.status,
      season: item.season,
      effort: item.effort,
      notes: item.notes,
    };

    const existingId =
      item.external_id !== null
        ? existingByExternalId.get(item.external_id)
        : undefined;

    let recipeId: string;
    let action: 'created' | 'updated';

    if (existingId) {
      const { data: updated, error: updateError } = await admin
        .from('recipes')
        .update(dbPayload)
        .eq('id', existingId)
        .eq('household_id', householdId)
        .select('id')
        .single();

      if (updateError || !updated) {
        return errorResponse(
          'Erreur lors de la mise à jour de la recette.',
          500,
          updateError?.message
        );
      }
      recipeId = updated.id as string;
      action = 'updated';
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('recipes')
        .insert(dbPayload)
        .select('id')
        .single();

      if (insertError || !inserted) {
        return errorResponse(
          'Erreur lors de la création de la recette.',
          500,
          insertError?.message
        );
      }
      recipeId = inserted.id as string;
      action = 'created';
    }

    if (item.tags !== undefined) {
      await replaceRecipeTags(admin, recipeId, item.tags, tagMap);
    }

    results.push({ id: recipeId, external_id: item.external_id, action });
  }

  return jsonResponse(
    {
      ids: results.map((r) => r.id),
      recipes: results,
      count: results.length,
    },
    isBulk ? 200 : results[0].action === 'created' ? 201 : 200
  );
}

async function handlePatchRecipe(
  admin: SupabaseClient,
  householdId: string,
  recipeId: string,
  req: Request
): Promise<Response> {
  if (!UUID_REGEX.test(recipeId)) {
    return errorResponse('Identifiant de recette invalide (UUID attendu).', 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const validation = validatePatchInput(rawBody);
  if (!validation.ok) {
    return errorResponse(validation.error, 400);
  }
  const patch = validation.value;

  // Verify the recipe belongs to the locked household
  const { data: existing, error: fetchError } = await admin
    .from('recipes')
    .select('id')
    .eq('id', recipeId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (fetchError) {
    return errorResponse(
      'Erreur lors de la vérification de la recette.',
      500,
      fetchError.message
    );
  }
  if (!existing) {
    return errorResponse('Recette introuvable pour ce foyer.', 404);
  }

  const dbUpdate: Record<string, unknown> = {};
  if ('rating' in patch) dbUpdate.rating = patch.rating;
  if ('status' in patch) dbUpdate.status = patch.status;
  if ('notes' in patch) dbUpdate.notes = patch.notes;

  if (Object.keys(dbUpdate).length > 0) {
    const { error: updateError } = await admin
      .from('recipes')
      .update(dbUpdate)
      .eq('id', recipeId)
      .eq('household_id', householdId);

    if (updateError) {
      return errorResponse(
        'Erreur lors de la mise à jour de la recette.',
        500,
        updateError.message
      );
    }
  }

  if (patch.tags !== undefined) {
    const tagMap = await ensureTags(admin, householdId, patch.tags);
    await replaceRecipeTags(admin, recipeId, patch.tags, tagMap);
  }

  const { data: updatedRow, error: reloadError } = await admin
    .from('recipes')
    .select(RECIPE_SELECT)
    .eq('id', recipeId)
    .eq('household_id', householdId)
    .single();

  if (reloadError || !updatedRow) {
    return errorResponse(
      'Erreur lors du rechargement de la recette.',
      500,
      reloadError?.message
    );
  }

  return jsonResponse({
    recipe: serializeRecipe(updatedRow as unknown as RecipeDbRow),
  });
}

// =============================================================================
// Meal Plans Endpoints (/meal-plans, /meal-plans/:id)
// =============================================================================

const ALLOWED_MEAL_SLOTS = ['midi', 'soir'] as const;
type MealSlot = (typeof ALLOWED_MEAL_SLOTS)[number];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_WEEK_REGEX = /^(\d{4})-W(\d{2})$/;
const MAX_MEAL_PLAN_RANGE_DAYS = 62;

const MEAL_PLAN_POST_ALLOWED_KEYS = new Set([
  'external_id',
  'planned_date',
  'meal_slot',
  'recipe_id',
  'servings_override',
  'position',
]);

const MEAL_PLAN_PATCH_ALLOWED_KEYS = new Set([
  'planned_date',
  'meal_slot',
  'recipe_id',
  'servings_override',
  'position',
]);

interface MealPlanRecipeSummaryRow {
  id: string;
  external_id: string | null;
  title: string;
  status: RecipeStatus;
  effort: RecipeEffort | null;
  season: string[];
  prep_time: number;
  cook_time: number;
  servings: number;
  emoji: string;
}

interface MealPlanDbRow {
  id: string;
  household_id: string;
  external_id: string | null;
  planned_date: string;
  meal_slot: MealSlot;
  position: number;
  servings_override: number | null;
  created_at: string;
  recipes: MealPlanRecipeSummaryRow | null;
}

interface ValidatedMealPlanPost {
  external_id: string;
  planned_date: string;
  meal_slot: MealSlot;
  recipe_id: string;
  servings_override: number | null;
  position: number;
}

interface ValidatedMealPlanPatch {
  planned_date?: string;
  meal_slot?: MealSlot;
  recipe_id?: string;
  servings_override?: number | null;
  position?: number;
}

const MEAL_PLAN_SELECT = `
  id,
  household_id,
  external_id,
  planned_date,
  meal_slot,
  position,
  servings_override,
  created_at,
  recipes (
    id,
    external_id,
    title,
    status,
    effort,
    season,
    prep_time,
    cook_time,
    servings,
    emoji
  )
`;

function parseStrictIsoDate(value: string): Date | null {
  if (!ISO_DATE_REGEX.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date;
}

function formatIsoDateUTC(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getIsoWeekInfoUTC(date: Date): { year: number; week: number; label: string } {
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const isoYear = target.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return {
    year: isoYear,
    week,
    label: `${isoYear}-W${String(week).padStart(2, '0')}`,
  };
}

function getIsoWeekBounds(
  weekStr: string
): { from: string; to: string; week: string } | null {
  const match = ISO_WEEK_REGEX.exec(weekStr);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > 53) return null;

  // Jan 4 is always in ISO week 1
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4.getTime());
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));

  const monday = new Date(week1Monday.getTime());
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);

  // Verify the computed Monday actually belongs to the requested ISO year/week
  const check = getIsoWeekInfoUTC(monday);
  if (check.year !== year || check.week !== week) {
    return null;
  }

  const sunday = new Date(monday.getTime());
  sunday.setUTCDate(monday.getUTCDate() + 6);

  return {
    from: formatIsoDateUTC(monday),
    to: formatIsoDateUTC(sunday),
    week: check.label,
  };
}

function serializeMealPlan(row: MealPlanDbRow) {
  const r = row.recipes;
  return {
    id: row.id,
    external_id: row.external_id,
    planned_date: row.planned_date,
    meal_slot: row.meal_slot,
    position: row.position,
    servings_override: row.servings_override,
    recipe: r
      ? {
          id: r.id,
          external_id: r.external_id,
          title: r.title,
          status: r.status,
          effort: r.effort,
          season: r.season ?? [],
          prep_time: r.prep_time,
          cook_time: r.cook_time,
          servings: r.servings,
          emoji: r.emoji,
        }
      : null,
  };
}

function validateMealPlanPost(
  raw: unknown,
  indexLabel?: string
): { ok: true; value: ValidatedMealPlanPost } | { ok: false; error: string } {
  const prefix = indexLabel ? `${indexLabel}: ` : '';
  if (!isPlainObject(raw)) {
    return { ok: false, error: `${prefix}L'entrée de calendrier doit être un objet JSON.` };
  }
  for (const key of Object.keys(raw)) {
    if (!MEAL_PLAN_POST_ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `${prefix}Champ non autorisé '${key}'.` };
    }
  }
  if (typeof raw.external_id !== 'string' || raw.external_id.trim().length === 0) {
    return {
      ok: false,
      error: `${prefix}'external_id' est requis et doit être une chaîne non vide.`,
    };
  }
  if (typeof raw.planned_date !== 'string' || !parseStrictIsoDate(raw.planned_date)) {
    return {
      ok: false,
      error: `${prefix}'planned_date' est requis au format YYYY-MM-DD valide.`,
    };
  }
  let meal_slot: MealSlot = 'soir';
  if (raw.meal_slot !== undefined) {
    if (
      typeof raw.meal_slot !== 'string' ||
      !(ALLOWED_MEAL_SLOTS as readonly string[]).includes(raw.meal_slot)
    ) {
      return {
        ok: false,
        error: `${prefix}'meal_slot' doit être 'midi' ou 'soir'.`,
      };
    }
    meal_slot = raw.meal_slot as MealSlot;
  }
  if (typeof raw.recipe_id !== 'string' || !UUID_REGEX.test(raw.recipe_id)) {
    return {
      ok: false,
      error: `${prefix}'recipe_id' est requis et doit être un UUID valide.`,
    };
  }
  let servings_override: number | null = null;
  if (raw.servings_override !== undefined && raw.servings_override !== null) {
    if (
      typeof raw.servings_override !== 'number' ||
      !Number.isInteger(raw.servings_override) ||
      raw.servings_override <= 0
    ) {
      return {
        ok: false,
        error: `${prefix}'servings_override' doit être null ou un entier strictement positif.`,
      };
    }
    servings_override = raw.servings_override;
  }
  let position = 0;
  if (raw.position !== undefined) {
    if (
      typeof raw.position !== 'number' ||
      !Number.isInteger(raw.position) ||
      raw.position < 0
    ) {
      return {
        ok: false,
        error: `${prefix}'position' doit être un entier supérieur ou égal à 0.`,
      };
    }
    position = raw.position;
  }

  return {
    ok: true,
    value: {
      external_id: raw.external_id.trim(),
      planned_date: raw.planned_date,
      meal_slot,
      recipe_id: raw.recipe_id,
      servings_override,
      position,
    },
  };
}

function validateMealPlanPatch(
  raw: unknown
): { ok: true; value: ValidatedMealPlanPatch } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Le corps de la requête doit être un objet JSON.' };
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return {
      ok: false,
      error:
        'Au moins un champ parmi planned_date, meal_slot, recipe_id, servings_override ou position est requis.',
    };
  }
  for (const key of keys) {
    if (!MEAL_PLAN_PATCH_ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        error: `Champ non autorisé '${key}' pour PATCH /meal-plans/:id.`,
      };
    }
  }

  const out: ValidatedMealPlanPatch = {};

  if ('planned_date' in raw) {
    if (typeof raw.planned_date !== 'string' || !parseStrictIsoDate(raw.planned_date)) {
      return { ok: false, error: `'planned_date' doit être au format YYYY-MM-DD valide.` };
    }
    out.planned_date = raw.planned_date;
  }

  if ('meal_slot' in raw) {
    if (
      typeof raw.meal_slot !== 'string' ||
      !(ALLOWED_MEAL_SLOTS as readonly string[]).includes(raw.meal_slot)
    ) {
      return { ok: false, error: `'meal_slot' doit être 'midi' ou 'soir'.` };
    }
    out.meal_slot = raw.meal_slot as MealSlot;
  }

  if ('recipe_id' in raw) {
    if (typeof raw.recipe_id !== 'string' || !UUID_REGEX.test(raw.recipe_id)) {
      return { ok: false, error: `'recipe_id' doit être un UUID valide.` };
    }
    out.recipe_id = raw.recipe_id;
  }

  if ('servings_override' in raw) {
    if (raw.servings_override === null) {
      out.servings_override = null;
    } else if (
      typeof raw.servings_override === 'number' &&
      Number.isInteger(raw.servings_override) &&
      raw.servings_override > 0
    ) {
      out.servings_override = raw.servings_override;
    } else {
      return {
        ok: false,
        error: `'servings_override' doit être null ou un entier strictement positif.`,
      };
    }
  }

  if ('position' in raw) {
    if (
      typeof raw.position !== 'number' ||
      !Number.isInteger(raw.position) ||
      raw.position < 0
    ) {
      return {
        ok: false,
        error: `'position' doit être un entier supérieur ou égal à 0.`,
      };
    }
    out.position = raw.position;
  }

  return { ok: true, value: out };
}

async function handleGetMealPlans(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  if (url.searchParams.has('household_id')) {
    return errorResponse("Paramètre 'household_id' non autorisé.", 400);
  }

  const weekParam = url.searchParams.get('week')?.trim();
  const fromParam = url.searchParams.get('from')?.trim();
  const toParam = url.searchParams.get('to')?.trim();

  if (weekParam && (fromParam || toParam)) {
    return errorResponse(
      "Utilisez soit 'week', soit 'from' et 'to', mais pas les deux.",
      400
    );
  }
  if ((fromParam && !toParam) || (!fromParam && toParam)) {
    return errorResponse("Les paramètres 'from' et 'to' doivent être fournis ensemble.", 400);
  }

  let from: string;
  let to: string;
  let week: string | null = null;

  if (weekParam) {
    const bounds = getIsoWeekBounds(weekParam);
    if (!bounds) {
      return errorResponse(
        "Paramètre 'week' invalide (format attendu : YYYY-Www, ex. 2026-W51).",
        400
      );
    }
    from = bounds.from;
    to = bounds.to;
    week = bounds.week;
  } else if (fromParam && toParam) {
    const fromDate = parseStrictIsoDate(fromParam);
    const toDate = parseStrictIsoDate(toParam);
    if (!fromDate || !toDate) {
      return errorResponse(
        "Paramètres 'from' et 'to' invalides (format attendu : YYYY-MM-DD).",
        400
      );
    }
    if (fromDate.getTime() > toDate.getTime()) {
      return errorResponse("'from' doit être antérieur ou égal à 'to'.", 400);
    }
    const inclusiveDays =
      Math.round((toDate.getTime() - fromDate.getTime()) / 86400000) + 1;
    if (inclusiveDays > MAX_MEAL_PLAN_RANGE_DAYS) {
      return errorResponse(
        `La plage demandée dépasse le maximum autorisé (${MAX_MEAL_PLAN_RANGE_DAYS} jours).`,
        400
      );
    }
    from = fromParam;
    to = toParam;
    // Populate ISO week label if the range is an exact Monday-Sunday ISO week
    if (inclusiveDays === 7 && fromDate.getUTCDay() === 1) {
      week = getIsoWeekInfoUTC(fromDate).label;
    }
  } else {
    const currentWeek = getIsoWeekInfoUTC(new Date());
    const bounds = getIsoWeekBounds(currentWeek.label)!;
    from = bounds.from;
    to = bounds.to;
    week = bounds.week;
  }

  const { data, error } = await admin
    .from('meal_plans')
    .select(MEAL_PLAN_SELECT)
    .eq('household_id', householdId)
    .gte('planned_date', from)
    .lte('planned_date', to)
    .order('planned_date', { ascending: true })
    .order('meal_slot', { ascending: true })
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    return errorResponse('Erreur lors de la lecture du calendrier.', 500);
  }

  const mealPlans = ((data ?? []) as unknown as MealPlanDbRow[]).map(serializeMealPlan);

  return jsonResponse({
    from,
    to,
    week,
    count: mealPlans.length,
    meal_plans: mealPlans,
  });
}

async function handlePostMealPlans(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const isBulk = Array.isArray(rawBody);
  const rawItems: unknown[] = isBulk ? rawBody : [rawBody];

  if (rawItems.length === 0) {
    return errorResponse('La liste de repas ne peut pas être vide.', 400);
  }
  if (rawItems.length > MAX_BULK_RECIPES) {
    return errorResponse(
      `Import limité à ${MAX_BULK_RECIPES} entrées par requête.`,
      400
    );
  }

  const validated: ValidatedMealPlanPost[] = [];
  const seenExternalIds = new Set<string>();
  for (let i = 0; i < rawItems.length; i++) {
    const label = isBulk ? `meal_plans[${i}]` : undefined;
    const res = validateMealPlanPost(rawItems[i], label);
    if (!res.ok) {
      return errorResponse(res.error, 400);
    }
    if (seenExternalIds.has(res.value.external_id)) {
      return errorResponse(
        `Doublon 'external_id' dans la requête : '${res.value.external_id}'.`,
        400
      );
    }
    seenExternalIds.add(res.value.external_id);
    validated.push(res.value);
  }

  // Verify every recipe_id belongs to the locked household
  const uniqueRecipeIds = Array.from(new Set(validated.map((m) => m.recipe_id)));
  const { data: validRecipes, error: recipeCheckError } = await admin
    .from('recipes')
    .select('id')
    .eq('household_id', householdId)
    .in('id', uniqueRecipeIds);

  if (recipeCheckError) {
    return errorResponse('Erreur lors de la vérification des recettes.', 500);
  }

  const validRecipeSet = new Set((validRecipes ?? []).map((r) => r.id as string));
  const missingRecipeId = uniqueRecipeIds.find((id) => !validRecipeSet.has(id));
  if (missingRecipeId) {
    return errorResponse(`Recette introuvable pour ce foyer : ${missingRecipeId}.`, 404);
  }

  // Pre-fetch existing meal_plans by external_id for safe upsert with partial unique index
  const externalIds = validated.map((m) => m.external_id);
  const { data: existingRows, error: existingError } = await admin
    .from('meal_plans')
    .select('id, external_id')
    .eq('household_id', householdId)
    .in('external_id', externalIds);

  if (existingError) {
    return errorResponse('Erreur lors de la vérification du calendrier.', 500);
  }

  const existingByExternalId = new Map<string, string>();
  for (const row of existingRows ?? []) {
    if (typeof row.external_id === 'string') {
      existingByExternalId.set(row.external_id, row.id as string);
    }
  }

  const results: Array<{
    id: string;
    external_id: string;
    action: 'created' | 'updated';
  }> = [];

  for (const item of validated) {
    const dbPayload = {
      household_id: householdId,
      external_id: item.external_id,
      planned_date: item.planned_date,
      meal_slot: item.meal_slot,
      recipe_id: item.recipe_id,
      servings_override: item.servings_override,
      position: item.position,
    };

    const existingId = existingByExternalId.get(item.external_id);
    if (existingId) {
      const { data: updated, error: updateError } = await admin
        .from('meal_plans')
        .update(dbPayload)
        .eq('id', existingId)
        .eq('household_id', householdId)
        .select('id')
        .single();

      if (updateError || !updated) {
        return errorResponse('Erreur lors de la mise à jour du repas.', 500);
      }
      results.push({
        id: updated.id as string,
        external_id: item.external_id,
        action: 'updated',
      });
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('meal_plans')
        .insert(dbPayload)
        .select('id')
        .single();

      if (insertError || !inserted) {
        return errorResponse('Erreur lors de la création du repas.', 500);
      }
      results.push({
        id: inserted.id as string,
        external_id: item.external_id,
        action: 'created',
      });
    }
  }

  return jsonResponse(
    {
      ids: results.map((r) => r.id),
      meal_plans: results,
      count: results.length,
    },
    isBulk ? 200 : results[0].action === 'created' ? 201 : 200
  );
}

async function handlePatchMealPlan(
  admin: SupabaseClient,
  householdId: string,
  mealPlanId: string,
  req: Request
): Promise<Response> {
  if (!UUID_REGEX.test(mealPlanId)) {
    return errorResponse("Identifiant d'entrée calendrier invalide (UUID attendu).", 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const validation = validateMealPlanPatch(rawBody);
  if (!validation.ok) {
    return errorResponse(validation.error, 400);
  }
  const patch = validation.value;

  const { data: existing, error: fetchError } = await admin
    .from('meal_plans')
    .select('id')
    .eq('id', mealPlanId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (fetchError) {
    return errorResponse("Erreur lors de la vérification de l'entrée.", 500);
  }
  if (!existing) {
    return errorResponse('Entrée calendrier introuvable pour ce foyer.', 404);
  }

  if (patch.recipe_id !== undefined) {
    const { data: recipeRow, error: recipeError } = await admin
      .from('recipes')
      .select('id')
      .eq('id', patch.recipe_id)
      .eq('household_id', householdId)
      .maybeSingle();

    if (recipeError) {
      return errorResponse('Erreur lors de la vérification de la recette.', 500);
    }
    if (!recipeRow) {
      return errorResponse('Recette introuvable pour ce foyer.', 404);
    }
  }

  const { data: updatedRow, error: updateError } = await admin
    .from('meal_plans')
    .update(patch)
    .eq('id', mealPlanId)
    .eq('household_id', householdId)
    .select(MEAL_PLAN_SELECT)
    .single();

  if (updateError || !updatedRow) {
    return errorResponse("Erreur lors de la mise à jour de l'entrée.", 500);
  }

  return jsonResponse({
    meal_plan: serializeMealPlan(updatedRow as unknown as MealPlanDbRow),
  });
}

// =============================================================================
// Pantry ("En cuisine") Endpoints (/pantry, /pantry/:id)
// =============================================================================

const PANTRY_POST_ALLOWED_KEYS = new Set([
  'name',
  'quantity',
  'unit',
  'quantity_label',
  'is_staple',
]);

const PANTRY_PATCH_ALLOWED_KEYS = new Set([
  'quantity',
  'unit',
  'quantity_label',
  'is_staple',
]);

interface PantryItemDbRow {
  id: string;
  household_id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  quantity_label: string | null;
  is_staple: boolean;
  last_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ValidatedPantryPost {
  name: string;
  quantity: number | null;
  unit: string | null;
  quantity_label: string | null;
  is_staple: boolean;
}

interface ValidatedPantryPatch {
  quantity?: number | null;
  unit?: string | null;
  quantity_label?: string | null;
  is_staple?: boolean;
}

const PANTRY_ITEM_SELECT =
  'id, household_id, name, quantity, unit, quantity_label, is_staple, last_confirmed_at, created_at, updated_at';

function cleanText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function serializePantryItem(row: PantryItemDbRow) {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity !== null && row.quantity !== undefined ? Number(row.quantity) : null,
    unit: row.unit ?? null,
    quantity_label: row.quantity_label ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function fetchHouseholdPantryItems(
  admin: SupabaseClient,
  householdId: string
): Promise<PantryItemLike[]> {
  const { data, error } = await admin
    .from('pantry_items')
    .select('id, name, quantity, unit, quantity_label')
    .eq('household_id', householdId);

  if (error) {
    throw new Error('Erreur lors de la lecture du garde-manger.');
  }

  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    quantity:
      row.quantity !== null && row.quantity !== undefined ? Number(row.quantity) : null,
    unit: (row.unit as string | null) ?? null,
    quantity_label: (row.quantity_label as string | null) ?? null,
  }));
}

function validatePantryPost(
  raw: unknown,
  indexLabel?: string
): { ok: true; value: ValidatedPantryPost } | { ok: false; error: string } {
  const prefix = indexLabel ? `${indexLabel}: ` : '';
  if (!isPlainObject(raw)) {
    return { ok: false, error: `${prefix}L'élément du garde-manger doit être un objet JSON.` };
  }
  for (const key of Object.keys(raw)) {
    if (!PANTRY_POST_ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `${prefix}Champ non autorisé '${key}'.` };
    }
  }
  if (typeof raw.name !== 'string' || cleanText(raw.name).length === 0) {
    return {
      ok: false,
      error: `${prefix}'name' est requis et doit être une chaîne non vide.`,
    };
  }

  let quantity: number | null = null;
  if (raw.quantity !== undefined && raw.quantity !== null) {
    if (typeof raw.quantity !== 'number' || !Number.isFinite(raw.quantity)) {
      return { ok: false, error: `${prefix}'quantity' doit être un nombre fini ou null.` };
    }
    quantity = raw.quantity;
  }

  let unit: string | null = null;
  if (raw.unit !== undefined && raw.unit !== null) {
    if (typeof raw.unit !== 'string') {
      return { ok: false, error: `${prefix}'unit' doit être une chaîne ou null.` };
    }
    const cleaned = cleanText(raw.unit);
    unit = cleaned.length > 0 ? cleaned : null;
  }

  let quantity_label: string | null = null;
  if (raw.quantity_label !== undefined && raw.quantity_label !== null) {
    if (typeof raw.quantity_label !== 'string') {
      return { ok: false, error: `${prefix}'quantity_label' doit être une chaîne ou null.` };
    }
    const cleaned = cleanText(raw.quantity_label);
    quantity_label = cleaned.length > 0 ? cleaned : null;
  }

  let is_staple = false;
  if (raw.is_staple !== undefined) {
    if (typeof raw.is_staple !== 'boolean') {
      return { ok: false, error: `${prefix}'is_staple' doit être un booléen.` };
    }
    is_staple = raw.is_staple;
  }

  const canonical = canonicalizeSingleName(raw.name).canonicalName;

  return {
    ok: true,
    value: {
      name: canonical,
      quantity,
      unit,
      quantity_label,
      is_staple,
    },
  };
}

function validatePantryPatch(
  raw: unknown
): { ok: true; value: ValidatedPantryPatch } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Le corps de la requête doit être un objet JSON.' };
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return {
      ok: false,
      error: 'Au moins un champ parmi quantity, unit, quantity_label ou is_staple est requis.',
    };
  }
  for (const key of keys) {
    if (!PANTRY_PATCH_ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        error: `Champ non autorisé '${key}' pour PATCH /pantry/:id.`,
      };
    }
  }

  const out: ValidatedPantryPatch = {};

  if ('quantity' in raw) {
    if (raw.quantity === null) {
      out.quantity = null;
    } else if (typeof raw.quantity === 'number' && Number.isFinite(raw.quantity)) {
      out.quantity = raw.quantity;
    } else {
      return { ok: false, error: `'quantity' doit être un nombre fini ou null.` };
    }
  }

  if ('unit' in raw) {
    if (raw.unit === null) {
      out.unit = null;
    } else if (typeof raw.unit === 'string') {
      const cleaned = cleanText(raw.unit);
      out.unit = cleaned.length > 0 ? cleaned : null;
    } else {
      return { ok: false, error: `'unit' doit être une chaîne ou null.` };
    }
  }

  if ('quantity_label' in raw) {
    if (raw.quantity_label === null) {
      out.quantity_label = null;
    } else if (typeof raw.quantity_label === 'string') {
      const cleaned = cleanText(raw.quantity_label);
      out.quantity_label = cleaned.length > 0 ? cleaned : null;
    } else {
      return { ok: false, error: `'quantity_label' doit être une chaîne ou null.` };
    }
  }

  if ('is_staple' in raw) {
    if (typeof raw.is_staple !== 'boolean') {
      return { ok: false, error: `'is_staple' doit être un booléen.` };
    }
    out.is_staple = raw.is_staple;
  }

  return { ok: true, value: out };
}

async function handleGetPantry(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  if (url.searchParams.has('household_id')) {
    return errorResponse("Paramètre 'household_id' non autorisé.", 400);
  }
  if (url.searchParams.has('status')) {
    return errorResponse("Paramètre 'status' supprimé (présence dans /pantry = produit en cuisine).", 400);
  }

  const qParam = url.searchParams.get('q')?.trim();

  const { data, error } = await admin
    .from('pantry_items')
    .select(PANTRY_ITEM_SELECT)
    .eq('household_id', householdId)
    .order('name', { ascending: true });

  if (error) {
    return errorResponse('Erreur lors de la lecture du garde-manger.', 500);
  }

  let items = ((data ?? []) as unknown as PantryItemDbRow[]).map(serializePantryItem);
  if (qParam) {
    const needle = compareKey(qParam);
    items = items.filter((item) => compareKey(item.name).includes(needle));
  }

  return jsonResponse({ count: items.length, items });
}

async function handlePostPantry(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const isBulk = Array.isArray(rawBody);
  const rawItems: unknown[] = isBulk ? rawBody : [rawBody];

  if (rawItems.length === 0) {
    return errorResponse('La liste du garde-manger ne peut pas être vide.', 400);
  }
  if (rawItems.length > MAX_BULK_RECIPES) {
    return errorResponse(
      `Import limité à ${MAX_BULK_RECIPES} éléments par requête.`,
      400
    );
  }

  const validated: ValidatedPantryPost[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < rawItems.length; i++) {
    const label = isBulk ? `pantry[${i}]` : undefined;
    const res = validatePantryPost(rawItems[i], label);
    if (!res.ok) return errorResponse(res.error, 400);
    const key = compareKey(res.value.name);
    if (seenNames.has(key)) {
      return errorResponse(
        `Doublon d'ingrédient dans la requête : '${res.value.name}'.`,
        400
      );
    }
    seenNames.add(key);
    validated.push(res.value);
  }

  const canonicalNames = validated.map((item) => item.name);
  const { data: existingRows, error: existingError } = await admin
    .from('pantry_items')
    .select('id, name')
    .eq('household_id', householdId)
    .in('name', canonicalNames);

  if (existingError) {
    return errorResponse('Erreur lors de la vérification du garde-manger.', 500);
  }

  const existingByName = new Map<string, string>();
  for (const row of existingRows ?? []) {
    existingByName.set(row.name as string, row.id as string);
  }

  const nowIso = new Date().toISOString();
  const results: Array<{
    id: string;
    name: string;
    action: 'created' | 'updated';
  }> = [];

  for (const item of validated) {
    const dbPayload = {
      household_id: householdId,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      quantity_label: item.quantity_label,
      is_staple: item.is_staple,
      last_confirmed_at: nowIso,
    };

    const existingId = existingByName.get(item.name);
    if (existingId) {
      const { data: updated, error: updateError } = await admin
        .from('pantry_items')
        .update(dbPayload)
        .eq('id', existingId)
        .eq('household_id', householdId)
        .select('id, name')
        .single();

      if (updateError || !updated) {
        return errorResponse("Erreur lors de la mise à jour de l'élément du garde-manger.", 500);
      }
      results.push({
        id: updated.id as string,
        name: updated.name as string,
        action: 'updated',
      });
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('pantry_items')
        .insert(dbPayload)
        .select('id, name')
        .single();

      if (insertError || !inserted) {
        return errorResponse("Erreur lors de l'ajout au garde-manger.", 500);
      }
      results.push({
        id: inserted.id as string,
        name: inserted.name as string,
        action: 'created',
      });
    }
  }

  return jsonResponse(
    {
      ids: results.map((r) => r.id),
      items: results,
      count: results.length,
    },
    isBulk ? 200 : results[0].action === 'created' ? 201 : 200
  );
}

async function handlePatchPantryItem(
  admin: SupabaseClient,
  householdId: string,
  pantryItemId: string,
  req: Request
): Promise<Response> {
  if (!UUID_REGEX.test(pantryItemId)) {
    return errorResponse("Identifiant d'élément garde-manger invalide (UUID attendu).", 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const validation = validatePantryPatch(rawBody);
  if (!validation.ok) {
    return errorResponse(validation.error, 400);
  }
  const patch = validation.value;

  const { data: existing, error: fetchError } = await admin
    .from('pantry_items')
    .select('id')
    .eq('id', pantryItemId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (fetchError) {
    return errorResponse("Erreur lors de la vérification de l'élément.", 500);
  }
  if (!existing) {
    return errorResponse('Élément du garde-manger introuvable pour ce foyer.', 404);
  }

  const dbUpdate: Record<string, unknown> = {
    ...patch,
    last_confirmed_at: new Date().toISOString(),
  };

  const { data: updatedRow, error: updateError } = await admin
    .from('pantry_items')
    .update(dbUpdate)
    .eq('id', pantryItemId)
    .eq('household_id', householdId)
    .select(PANTRY_ITEM_SELECT)
    .single();

  if (updateError || !updatedRow) {
    return errorResponse("Erreur lors de la mise à jour de l'élément.", 500);
  }

  return jsonResponse({
    item: serializePantryItem(updatedRow as unknown as PantryItemDbRow),
  });
}

// =============================================================================
// Shopping Items & History Endpoints
// (/shopping-items, /shopping-items/:id, /shopping-items/from-recipes,
//  /shopping-items/archive-checked, /shopping-history)
// =============================================================================

const SHOPPING_POST_ALLOWED_KEYS = new Set([
  'external_id',
  'name',
  'canonical_name',
  'quantity',
  'category',
  'source',
  'prep_notes',
  'sources',
  'needed_quantity',
  'needed_unit',
  'in_cart',
  'checked',
]);

const SHOPPING_PATCH_ALLOWED_KEYS = new Set([
  'name',
  'canonical_name',
  'quantity',
  'category',
  'source',
  'prep_notes',
  'sources',
  'needed_quantity',
  'needed_unit',
  'in_cart',
  'checked',
]);

const FROM_RECIPES_ALLOWED_KEYS = new Set([
  'recipe_ids',
  'meal_plan_ids',
  'week',
  'servings_overrides',
]);

interface ShoppingItemDbRow {
  id: string;
  household_id: string;
  external_id: string | null;
  name: string;
  canonical_name: string | null;
  quantity: string;
  category: string | null;
  source: string | null;
  prep_notes: string[] | null;
  sources: string[] | null;
  needed_quantity: number | null;
  needed_unit: string | null;
  in_cart: boolean;
  checked: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ValidatedShoppingPost {
  external_id: string;
  name: string;
  canonical_name: string;
  quantity: string;
  category: string | null;
  source: string | null;
  prep_notes: string[];
  sources: string[];
  needed_quantity: number | null;
  needed_unit: string | null;
  in_cart: boolean;
  checked: boolean;
}

interface ValidatedShoppingPatch {
  name?: string;
  canonical_name?: string;
  quantity?: string;
  category?: string | null;
  source?: string | null;
  prep_notes?: string[];
  sources?: string[];
  needed_quantity?: number | null;
  needed_unit?: string | null;
  in_cart?: boolean;
  checked?: boolean;
}

const SHOPPING_ITEM_SELECT = `
  id,
  household_id,
  external_id,
  name,
  canonical_name,
  quantity,
  category,
  source,
  prep_notes,
  sources,
  needed_quantity,
  needed_unit,
  in_cart,
  checked,
  archived_at,
  created_at,
  updated_at
`;

function serializeShoppingItem(row: ShoppingItemDbRow, pantryItems: PantryItemLike[]) {
  const canonicalName =
    row.canonical_name ?? canonicalizeSingleName(row.name).canonicalName;
  return {
    id: row.id,
    external_id: row.external_id,
    name: row.name,
    canonical_name: canonicalName,
    quantity: row.quantity ?? '',
    category: row.category ?? null,
    source: row.source ?? null,
    prep_notes: Array.isArray(row.prep_notes) ? row.prep_notes : [],
    sources: Array.isArray(row.sources) ? row.sources : [],
    needed_quantity:
      row.needed_quantity !== null && row.needed_quantity !== undefined
        ? Number(row.needed_quantity)
        : null,
    needed_unit: row.needed_unit ?? null,
    in_cart: Boolean(row.in_cart),
    in_pantry: isInPantry(canonicalName, pantryItems),
    checked: Boolean(row.checked),
    archived_at: row.archived_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function parseBooleanParam(
  raw: string | null,
  field: string
): { ok: true; value: boolean | undefined } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: undefined };
  const lower = raw.trim().toLowerCase();
  if (lower === 'true') return { ok: true, value: true };
  if (lower === 'false') return { ok: true, value: false };
  return { ok: false, error: `Paramètre '${field}' invalide (attendu : true ou false).` };
}

function validateShoppingPost(
  raw: unknown,
  indexLabel?: string
): { ok: true; value: ValidatedShoppingPost } | { ok: false; error: string } {
  const prefix = indexLabel ? `${indexLabel}: ` : '';
  if (!isPlainObject(raw)) {
    return { ok: false, error: `${prefix}L'article doit être un objet JSON.` };
  }
  for (const key of Object.keys(raw)) {
    if (!SHOPPING_POST_ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `${prefix}Champ non autorisé '${key}'.` };
    }
  }
  if (typeof raw.external_id !== 'string' || raw.external_id.trim().length === 0) {
    return {
      ok: false,
      error: `${prefix}'external_id' est requis et doit être une chaîne non vide.`,
    };
  }
  if (typeof raw.name !== 'string' || cleanText(raw.name).length === 0) {
    return {
      ok: false,
      error: `${prefix}'name' est requis et doit être une chaîne non vide.`,
    };
  }

  const nameCleaned = cleanText(raw.name);
  const nameCanon = canonicalizeSingleName(nameCleaned);

  let canonical_name = nameCanon.canonicalName;
  if (raw.canonical_name !== undefined && raw.canonical_name !== null) {
    if (typeof raw.canonical_name !== 'string' || cleanText(raw.canonical_name).length === 0) {
      return {
        ok: false,
        error: `${prefix}'canonical_name' doit être une chaîne non vide ou null.`,
      };
    }
    canonical_name = canonicalizeSingleName(raw.canonical_name).canonicalName;
  }

  let quantity = '';
  if (raw.quantity !== undefined && raw.quantity !== null) {
    if (typeof raw.quantity !== 'string') {
      return { ok: false, error: `${prefix}'quantity' doit être une chaîne ou null.` };
    }
    quantity = cleanText(raw.quantity);
  }

  let category: string | null = null;
  if (raw.category !== undefined && raw.category !== null) {
    if (typeof raw.category !== 'string') {
      return { ok: false, error: `${prefix}'category' doit être une chaîne ou null.` };
    }
    const cleaned = cleanText(raw.category);
    category = cleaned.length > 0 ? cleaned : null;
  }

  let source: string | null = null;
  if (raw.source !== undefined && raw.source !== null) {
    if (typeof raw.source !== 'string') {
      return { ok: false, error: `${prefix}'source' doit être une chaîne ou null.` };
    }
    const cleaned = cleanText(raw.source);
    source = cleaned.length > 0 ? cleaned : null;
  }

  let prep_notes: string[] = nameCanon.prepNote ? [nameCanon.prepNote] : [];
  if (raw.prep_notes !== undefined) {
    const prepRes = validateStringArray(raw.prep_notes, 'prep_notes', { deduplicate: true });
    if (!prepRes.ok) return { ok: false, error: `${prefix}${prepRes.error}` };
    prep_notes = prepRes.value;
  }

  let sources: string[] = source ? [source] : [];
  if (raw.sources !== undefined) {
    const srcRes = validateStringArray(raw.sources, 'sources', { deduplicate: true });
    if (!srcRes.ok) return { ok: false, error: `${prefix}${srcRes.error}` };
    sources = srcRes.value;
  }

  let needed_quantity: number | null = null;
  if (raw.needed_quantity !== undefined && raw.needed_quantity !== null) {
    if (typeof raw.needed_quantity !== 'number' || !Number.isFinite(raw.needed_quantity)) {
      return { ok: false, error: `${prefix}'needed_quantity' doit être un nombre fini ou null.` };
    }
    needed_quantity = raw.needed_quantity;
  }

  let needed_unit: string | null = null;
  if (raw.needed_unit !== undefined && raw.needed_unit !== null) {
    if (typeof raw.needed_unit !== 'string') {
      return { ok: false, error: `${prefix}'needed_unit' doit être une chaîne ou null.` };
    }
    const cleaned = cleanText(raw.needed_unit);
    needed_unit = cleaned.length > 0 ? cleaned : null;
  }

  // Direct POST /shopping-items defaults to in_cart = true unless explicitly false
  let in_cart = true;
  if (raw.in_cart !== undefined) {
    if (typeof raw.in_cart !== 'boolean') {
      return { ok: false, error: `${prefix}'in_cart' doit être un booléen.` };
    }
    in_cart = raw.in_cart;
  }

  let checked = false;
  if (raw.checked !== undefined) {
    if (typeof raw.checked !== 'boolean') {
      return { ok: false, error: `${prefix}'checked' doit être un booléen.` };
    }
    checked = raw.checked;
  }

  return {
    ok: true,
    value: {
      external_id: raw.external_id.trim(),
      name: nameCleaned,
      canonical_name,
      quantity,
      category,
      source,
      prep_notes,
      sources,
      needed_quantity,
      needed_unit,
      in_cart,
      checked,
    },
  };
}

function validateShoppingPatch(
  raw: unknown
): { ok: true; value: ValidatedShoppingPatch } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Le corps de la requête doit être un objet JSON.' };
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return {
      ok: false,
      error:
        'Au moins un champ autorisé est requis (name, canonical_name, quantity, category, source, prep_notes, sources, needed_quantity, needed_unit, in_cart, checked).',
    };
  }
  for (const key of keys) {
    if (!SHOPPING_PATCH_ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        error: `Champ non autorisé '${key}' pour PATCH /shopping-items/:id.`,
      };
    }
  }

  const out: ValidatedShoppingPatch = {};

  if ('name' in raw) {
    if (typeof raw.name !== 'string' || cleanText(raw.name).length === 0) {
      return { ok: false, error: `'name' doit être une chaîne non vide.` };
    }
    out.name = cleanText(raw.name);
  }

  if ('canonical_name' in raw) {
    if (typeof raw.canonical_name !== 'string' || cleanText(raw.canonical_name).length === 0) {
      return { ok: false, error: `'canonical_name' doit être une chaîne non vide.` };
    }
    out.canonical_name = canonicalizeSingleName(raw.canonical_name).canonicalName;
  }

  if ('quantity' in raw) {
    if (raw.quantity === null) {
      out.quantity = '';
    } else if (typeof raw.quantity === 'string') {
      out.quantity = cleanText(raw.quantity);
    } else {
      return { ok: false, error: `'quantity' doit être une chaîne ou null.` };
    }
  }

  if ('category' in raw) {
    if (raw.category === null) {
      out.category = null;
    } else if (typeof raw.category === 'string') {
      const cleaned = cleanText(raw.category);
      out.category = cleaned.length > 0 ? cleaned : null;
    } else {
      return { ok: false, error: `'category' doit être une chaîne ou null.` };
    }
  }

  if ('source' in raw) {
    if (raw.source === null) {
      out.source = null;
    } else if (typeof raw.source === 'string') {
      const cleaned = cleanText(raw.source);
      out.source = cleaned.length > 0 ? cleaned : null;
    } else {
      return { ok: false, error: `'source' doit être une chaîne ou null.` };
    }
  }

  if ('prep_notes' in raw) {
    const prepRes = validateStringArray(raw.prep_notes, 'prep_notes', { deduplicate: true });
    if (!prepRes.ok) return { ok: false, error: prepRes.error };
    out.prep_notes = prepRes.value;
  }

  if ('sources' in raw) {
    const srcRes = validateStringArray(raw.sources, 'sources', { deduplicate: true });
    if (!srcRes.ok) return { ok: false, error: srcRes.error };
    out.sources = srcRes.value;
  }

  if ('needed_quantity' in raw) {
    if (raw.needed_quantity === null) {
      out.needed_quantity = null;
    } else if (typeof raw.needed_quantity === 'number' && Number.isFinite(raw.needed_quantity)) {
      out.needed_quantity = raw.needed_quantity;
    } else {
      return { ok: false, error: `'needed_quantity' doit être un nombre fini ou null.` };
    }
  }

  if ('needed_unit' in raw) {
    if (raw.needed_unit === null) {
      out.needed_unit = null;
    } else if (typeof raw.needed_unit === 'string') {
      const cleaned = cleanText(raw.needed_unit);
      out.needed_unit = cleaned.length > 0 ? cleaned : null;
    } else {
      return { ok: false, error: `'needed_unit' doit être une chaîne ou null.` };
    }
  }

  if ('in_cart' in raw) {
    if (typeof raw.in_cart !== 'boolean') {
      return { ok: false, error: `'in_cart' doit être un booléen.` };
    }
    out.in_cart = raw.in_cart;
  }

  if ('checked' in raw) {
    if (typeof raw.checked !== 'boolean') {
      return { ok: false, error: `'checked' doit être un booléen.` };
    }
    out.checked = raw.checked;
  }

  return { ok: true, value: out };
}

async function recordShoppingHistory(
  admin: SupabaseClient,
  householdId: string,
  names: string[]
): Promise<void> {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const cleaned = cleanText(raw);
    if (!cleaned) continue;
    counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
  }
  if (counts.size === 0) return;

  const uniqueNames = Array.from(counts.keys());
  const { data: existingRows, error: fetchError } = await admin
    .from('shopping_history')
    .select('id, name, use_count')
    .eq('household_id', householdId)
    .in('name', uniqueNames);

  if (fetchError) {
    throw new Error('Erreur lors de la mise à jour de shopping_history.');
  }

  const existingByName = new Map<string, { id: string; use_count: number }>();
  for (const row of existingRows ?? []) {
    existingByName.set(row.name as string, {
      id: row.id as string,
      use_count: row.use_count as number,
    });
  }

  const nowIso = new Date().toISOString();
  const toInsert: Array<{
    household_id: string;
    name: string;
    use_count: number;
    last_used_at: string;
  }> = [];

  for (const [name, delta] of counts.entries()) {
    const existing = existingByName.get(name);
    if (existing) {
      await admin
        .from('shopping_history')
        .update({
          use_count: existing.use_count + delta,
          last_used_at: nowIso,
        })
        .eq('id', existing.id)
        .eq('household_id', householdId);
    } else {
      toInsert.push({
        household_id: householdId,
        name,
        use_count: delta,
        last_used_at: nowIso,
      });
    }
  }

  if (toInsert.length > 0) {
    await admin
      .from('shopping_history')
      .upsert(toInsert, { onConflict: 'household_id,name' });
  }
}

async function handleGetShoppingItems(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  if (url.searchParams.has('household_id')) {
    return errorResponse("Paramètre 'household_id' non autorisé.", 400);
  }
  if (url.searchParams.has('availability')) {
    return errorResponse(
      "Paramètre 'availability' supprimé. Utilisez 'in_cart=true|false' ou 'in_pantry=true|false'.",
      400
    );
  }

  const checkedParsed = parseBooleanParam(url.searchParams.get('checked'), 'checked');
  if (!checkedParsed.ok) return errorResponse(checkedParsed.error, 400);

  const includeArchivedParsed = parseBooleanParam(
    url.searchParams.get('include_archived'),
    'include_archived'
  );
  if (!includeArchivedParsed.ok) return errorResponse(includeArchivedParsed.error, 400);

  const inCartParsed = parseBooleanParam(url.searchParams.get('in_cart'), 'in_cart');
  if (!inCartParsed.ok) return errorResponse(inCartParsed.error, 400);

  const inPantryParsed = parseBooleanParam(url.searchParams.get('in_pantry'), 'in_pantry');
  if (!inPantryParsed.ok) return errorResponse(inPantryParsed.error, 400);

  const includeArchived = includeArchivedParsed.value ?? false;
  const qParam = url.searchParams.get('q')?.trim();

  let query = admin
    .from('shopping_items')
    .select(SHOPPING_ITEM_SELECT)
    .eq('household_id', householdId);

  if (!includeArchived) {
    query = query.is('archived_at', null);
  }
  if (checkedParsed.value !== undefined) {
    query = query.eq('checked', checkedParsed.value);
  }
  if (inCartParsed.value !== undefined) {
    query = query.eq('in_cart', inCartParsed.value);
  }

  const [{ data, error }, pantryItems] = await Promise.all([
    query,
    fetchHouseholdPantryItems(admin, householdId),
  ]);
  if (error) {
    return errorResponse('Erreur lors de la lecture de la liste de courses.', 500);
  }

  let items = ((data ?? []) as unknown as ShoppingItemDbRow[]).map((row) =>
    serializeShoppingItem(row, pantryItems)
  );

  if (inPantryParsed.value !== undefined) {
    items = items.filter((item) => item.in_pantry === inPantryParsed.value);
  }

  if (qParam) {
    const needle = qParam.toLowerCase();
    items = items.filter((item) => {
      if (item.name.toLowerCase().includes(needle)) return true;
      if (item.canonical_name.toLowerCase().includes(needle)) return true;
      if (item.category?.toLowerCase().includes(needle)) return true;
      if (item.source?.toLowerCase().includes(needle)) return true;
      if (item.sources.some((s) => s.toLowerCase().includes(needle))) return true;
      return false;
    });
  }

  // Sort: unchecked first, then category (null last), then name, then created_at
  items.sort((a, b) => {
    if (a.checked !== b.checked) return a.checked ? 1 : -1;
    const catA = a.category ?? '\uffff';
    const catB = b.category ?? '\uffff';
    const catCmp = catA.localeCompare(catB, 'fr');
    if (catCmp !== 0) return catCmp;
    const nameCmp = a.name.localeCompare(b.name, 'fr');
    if (nameCmp !== 0) return nameCmp;
    return a.created_at.localeCompare(b.created_at);
  });

  return jsonResponse({ count: items.length, items });
}

async function handlePostShoppingItems(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const isBulk = Array.isArray(rawBody);
  const rawItems: unknown[] = isBulk ? rawBody : [rawBody];

  if (rawItems.length === 0) {
    return errorResponse("La liste d'articles ne peut pas être vide.", 400);
  }
  if (rawItems.length > MAX_BULK_RECIPES) {
    return errorResponse(
      `Import limité à ${MAX_BULK_RECIPES} articles par requête.`,
      400
    );
  }

  const validated: ValidatedShoppingPost[] = [];
  const seenExternalIds = new Set<string>();
  for (let i = 0; i < rawItems.length; i++) {
    const label = isBulk ? `items[${i}]` : undefined;
    const res = validateShoppingPost(rawItems[i], label);
    if (!res.ok) return errorResponse(res.error, 400);
    if (seenExternalIds.has(res.value.external_id)) {
      return errorResponse(
        `Doublon 'external_id' dans la requête : '${res.value.external_id}'.`,
        400
      );
    }
    seenExternalIds.add(res.value.external_id);
    validated.push(res.value);
  }

  const pantryItems = await fetchHouseholdPantryItems(admin, householdId);

  const externalIds = validated.map((item) => item.external_id);
  const { data: existingRows, error: existingError } = await admin
    .from('shopping_items')
    .select('id, external_id, archived_at')
    .eq('household_id', householdId)
    .in('external_id', externalIds);

  if (existingError) {
    return errorResponse('Erreur lors de la vérification des articles existants.', 500);
  }

  const existingByExternalId = new Map<
    string,
    { id: string; archived_at: string | null }
  >();
  for (const row of existingRows ?? []) {
    if (typeof row.external_id === 'string') {
      existingByExternalId.set(row.external_id, {
        id: row.id as string,
        archived_at: (row.archived_at as string | null) ?? null,
      });
    }
  }

  const results: Array<{
    id: string;
    external_id: string;
    in_cart: boolean;
    in_pantry: boolean;
    action: 'created' | 'updated';
  }> = [];
  const historyNamesToRecord: string[] = [];

  for (const item of validated) {
    const inPantry = isInPantry(item.canonical_name, pantryItems);

    const dbPayload = {
      household_id: householdId,
      external_id: item.external_id,
      name: item.name,
      canonical_name: item.canonical_name,
      quantity: item.quantity,
      category: item.category,
      source: item.source ?? (item.sources[0] ?? null),
      prep_notes: item.prep_notes,
      sources: item.sources,
      needed_quantity: item.needed_quantity,
      needed_unit: item.needed_unit,
      in_cart: item.in_cart,
      checked: item.checked,
      archived_at: null,
    };

    const existing = existingByExternalId.get(item.external_id);
    if (existing) {
      const { data: updated, error: updateError } = await admin
        .from('shopping_items')
        .update(dbPayload)
        .eq('id', existing.id)
        .eq('household_id', householdId)
        .select('id')
        .single();

      if (updateError || !updated) {
        return errorResponse("Erreur lors de la mise à jour de l'article.", 500);
      }
      if (existing.archived_at !== null) {
        historyNamesToRecord.push(item.name);
      }
      results.push({
        id: updated.id as string,
        external_id: item.external_id,
        in_cart: item.in_cart,
        in_pantry: inPantry,
        action: 'updated',
      });
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('shopping_items')
        .insert(dbPayload)
        .select('id')
        .single();

      if (insertError || !inserted) {
        return errorResponse("Erreur lors de la création de l'article.", 500);
      }
      historyNamesToRecord.push(item.name);
      results.push({
        id: inserted.id as string,
        external_id: item.external_id,
        in_cart: item.in_cart,
        in_pantry: inPantry,
        action: 'created',
      });
    }
  }

  if (historyNamesToRecord.length > 0) {
    await recordShoppingHistory(admin, householdId, historyNamesToRecord);
  }

  return jsonResponse(
    {
      ids: results.map((r) => r.id),
      items: results,
      count: results.length,
    },
    isBulk ? 200 : results[0].action === 'created' ? 201 : 200
  );
}

async function handlePostShoppingItemsFromRecipes(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  if (!isPlainObject(rawBody)) {
    return errorResponse('Le corps de la requête doit être un objet JSON.', 400);
  }

  for (const key of Object.keys(rawBody)) {
    if (!FROM_RECIPES_ALLOWED_KEYS.has(key)) {
      return errorResponse(`Champ non autorisé '${key}'.`, 400);
    }
  }

  let recipeIds: string[] | undefined;
  if (rawBody.recipe_ids !== undefined) {
    if (!Array.isArray(rawBody.recipe_ids) || rawBody.recipe_ids.length === 0) {
      return errorResponse("'recipe_ids' doit être un tableau non vide d'UUID.", 400);
    }
    const dedup = new Set<string>();
    for (let i = 0; i < rawBody.recipe_ids.length; i++) {
      const id = rawBody.recipe_ids[i];
      if (typeof id !== 'string' || !UUID_REGEX.test(id)) {
        return errorResponse(`'recipe_ids[${i}]' doit être un UUID valide.`, 400);
      }
      dedup.add(id);
    }
    recipeIds = Array.from(dedup);
  }

  let mealPlanIds: string[] | undefined;
  if (rawBody.meal_plan_ids !== undefined) {
    if (!Array.isArray(rawBody.meal_plan_ids) || rawBody.meal_plan_ids.length === 0) {
      return errorResponse("'meal_plan_ids' doit être un tableau non vide d'UUID.", 400);
    }
    const dedup = new Set<string>();
    for (let i = 0; i < rawBody.meal_plan_ids.length; i++) {
      const id = rawBody.meal_plan_ids[i];
      if (typeof id !== 'string' || !UUID_REGEX.test(id)) {
        return errorResponse(`'meal_plan_ids[${i}]' doit être un UUID valide.`, 400);
      }
      dedup.add(id);
    }
    mealPlanIds = Array.from(dedup);
  }

  if (recipeIds && mealPlanIds) {
    return errorResponse(
      "Utilisez soit 'recipe_ids', soit 'meal_plan_ids', mais pas les deux.",
      400
    );
  }

  let weekBounds: { from: string; to: string; week: string } | null = null;
  if (rawBody.week !== undefined && rawBody.week !== null) {
    if (typeof rawBody.week !== 'string') {
      return errorResponse("'week' doit être une chaîne au format YYYY-Www.", 400);
    }
    weekBounds = getIsoWeekBounds(rawBody.week.trim());
    if (!weekBounds) {
      return errorResponse(
        "Paramètre 'week' invalide (format attendu : YYYY-Www, ex. 2026-W51).",
        400
      );
    }
  }

  if (!recipeIds && !mealPlanIds && !weekBounds) {
    return errorResponse(
      "Au moins 'recipe_ids', 'meal_plan_ids' ou 'week' doit être fourni.",
      400
    );
  }

  const servingsOverrides: Record<string, number> = {};
  if (rawBody.servings_overrides !== undefined && rawBody.servings_overrides !== null) {
    if (!isPlainObject(rawBody.servings_overrides)) {
      return errorResponse("'servings_overrides' doit être un objet { id: entier > 0 }.", 400);
    }
    for (const [k, v] of Object.entries(rawBody.servings_overrides)) {
      if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
        return errorResponse(
          `'servings_overrides[${k}]' doit être un entier strictement positif.`,
          400
        );
      }
      servingsOverrides[k] = v;
    }
  }

  const aggregationInputs: ShoppingAggregationInput[] = [];
  let scopeTag: string;

  if (recipeIds) {
    const { data: recipes, error: recipesError } = await admin
      .from('recipes')
      .select('id, title, servings, ingredients')
      .eq('household_id', householdId)
      .in('id', recipeIds);

    if (recipesError) {
      return errorResponse('Erreur lors de la lecture des recettes.', 500);
    }

    const recipeMap = new Map<
      string,
      { id: string; title: string; servings: number; ingredients: RawIngredientLike[] }
    >();
    for (const r of recipes ?? []) {
      recipeMap.set(r.id as string, {
        id: r.id as string,
        title: r.title as string,
        servings: (r.servings as number) || 2,
        ingredients: Array.isArray(r.ingredients) ? (r.ingredients as RawIngredientLike[]) : [],
      });
    }

    const missingId = recipeIds.find((id) => !recipeMap.has(id));
    if (missingId) {
      return errorResponse(`Recette introuvable pour ce foyer : ${missingId}.`, 404);
    }

    for (const id of recipeIds) {
      const rec = recipeMap.get(id)!;
      const targetServings = servingsOverrides[rec.id] ?? rec.servings;
      const scaleFactor = rec.servings > 0 ? targetServings / rec.servings : 1;
      for (const ing of rec.ingredients) {
        aggregationInputs.push({
          ingredient: ing,
          sourceLabel: rec.title,
          scaleFactor,
        });
      }
    }

    if (weekBounds) {
      scopeTag = weekBounds.week;
    } else {
      const hash = await sha256Hex([...recipeIds].sort().join(','));
      scopeTag = `recipes-${hash.slice(0, 12)}`;
    }
  } else {
    let mpQuery = admin
      .from('meal_plans')
      .select(
        `
        id,
        servings_override,
        recipes (
          id,
          title,
          servings,
          ingredients
        )
      `
      )
      .eq('household_id', householdId);

    if (mealPlanIds) {
      mpQuery = mpQuery.in('id', mealPlanIds);
    } else if (weekBounds) {
      mpQuery = mpQuery
        .gte('planned_date', weekBounds.from)
        .lte('planned_date', weekBounds.to);
    }

    const { data: mealPlans, error: mpError } = await mpQuery;
    if (mpError) {
      return errorResponse('Erreur lors de la lecture du calendrier.', 500);
    }

    const rows = (mealPlans ?? []) as unknown as Array<{
      id: string;
      servings_override: number | null;
      recipes: {
        id: string;
        title: string;
        servings: number;
        ingredients: RawIngredientLike[];
      } | null;
    }>;

    if (mealPlanIds) {
      const foundSet = new Set(rows.map((r) => r.id));
      const missingMp = mealPlanIds.find((id) => !foundSet.has(id));
      if (missingMp) {
        return errorResponse(`Entrée calendrier introuvable pour ce foyer : ${missingMp}.`, 404);
      }
    }

    for (const mp of rows) {
      const rec = mp.recipes;
      if (!rec) continue;
      const baseServings = rec.servings || 2;
      const targetServings =
        servingsOverrides[mp.id] ??
        servingsOverrides[rec.id] ??
        mp.servings_override ??
        baseServings;
      const scaleFactor = baseServings > 0 ? targetServings / baseServings : 1;
      const ingredients = Array.isArray(rec.ingredients) ? rec.ingredients : [];
      for (const ing of ingredients) {
        aggregationInputs.push({
          ingredient: ing,
          sourceLabel: rec.title,
          scaleFactor,
        });
      }
    }

    if (weekBounds) {
      scopeTag = weekBounds.week;
    } else {
      const hash = await sha256Hex([...(mealPlanIds ?? [])].sort().join(','));
      scopeTag = `plans-${hash.slice(0, 12)}`;
    }
  }

  const pantryItems = await fetchHouseholdPantryItems(admin, householdId);
  const aggregated = aggregateRecipeIngredients(aggregationInputs, pantryItems);

  // Detect canonical_name collisions across incompatible unit groups so external_ids stay unique
  const nameCounts = new Map<string, number>();
  for (const line of aggregated) {
    nameCounts.set(line.compare_key, (nameCounts.get(line.compare_key) ?? 0) + 1);
  }

  const linesWithExternalId = aggregated.map((line) => {
    const needsUnitSuffix = (nameCounts.get(line.compare_key) ?? 0) > 1;
    const external_id = buildDeterministicExternalId(
      scopeTag,
      line.canonical_name,
      needsUnitSuffix ? line.unit_group : undefined
    );
    return { line, external_id };
  });

  const externalIds = linesWithExternalId.map((x) => x.external_id);
  const existingByExternalId = new Map<
    string,
    { id: string; archived_at: string | null; in_cart: boolean }
  >();

  if (externalIds.length > 0) {
    const { data: existingRows, error: existingError } = await admin
      .from('shopping_items')
      .select('id, external_id, archived_at, in_cart')
      .eq('household_id', householdId)
      .in('external_id', externalIds);

    if (existingError) {
      return errorResponse('Erreur lors de la vérification des articles existants.', 500);
    }

    for (const row of existingRows ?? []) {
      if (typeof row.external_id === 'string') {
        existingByExternalId.set(row.external_id, {
          id: row.id as string,
          archived_at: (row.archived_at as string | null) ?? null,
          in_cart: Boolean(row.in_cart),
        });
      }
    }
  }

  let created = 0;
  let updated = 0;
  const savedRows: ShoppingItemDbRow[] = [];
  const historyNamesToRecord: string[] = [];

  for (const { line, external_id } of linesWithExternalId) {
    const existing = existingByExternalId.get(external_id);
    const keepInCart = Boolean(existing?.in_cart);

    const dbPayload = {
      household_id: householdId,
      external_id,
      name: line.name,
      canonical_name: line.canonical_name,
      quantity: line.quantity,
      category: line.category,
      source: line.sources[0] ?? null,
      prep_notes: line.prep_notes,
      sources: line.sources,
      needed_quantity: line.needed_quantity,
      needed_unit: line.needed_unit,
      in_cart: keepInCart,
      archived_at: null,
    };

    if (existing) {
      const { data: updatedRow, error: updateError } = await admin
        .from('shopping_items')
        .update(dbPayload)
        .eq('id', existing.id)
        .eq('household_id', householdId)
        .select(SHOPPING_ITEM_SELECT)
        .single();

      if (updateError || !updatedRow) {
        return errorResponse("Erreur lors de la mise à jour de l'article.", 500);
      }
      if (existing.archived_at !== null) {
        historyNamesToRecord.push(line.name);
      }
      updated += 1;
      savedRows.push(updatedRow as unknown as ShoppingItemDbRow);
    } else {
      const { data: insertedRow, error: insertError } = await admin
        .from('shopping_items')
        .insert({ ...dbPayload, checked: false })
        .select(SHOPPING_ITEM_SELECT)
        .single();

      if (insertError || !insertedRow) {
        return errorResponse("Erreur lors de la création de l'article.", 500);
      }
      created += 1;
      historyNamesToRecord.push(line.name);
      savedRows.push(insertedRow as unknown as ShoppingItemDbRow);
    }
  }

  if (historyNamesToRecord.length > 0) {
    await recordShoppingHistory(admin, householdId, historyNamesToRecord);
  }

  const serializedItems = savedRows.map((row) =>
    serializeShoppingItem(row, pantryItems)
  );
  const missingCount = serializedItems.filter((i) => !i.in_pantry).length;
  const inPantryCount = serializedItems.filter((i) => i.in_pantry).length;
  const inCartCount = serializedItems.filter((i) => i.in_cart).length;

  return jsonResponse({
    scope: scopeTag,
    counts: {
      missing: missingCount,
      in_pantry: inPantryCount,
      in_cart: inCartCount,
      total: serializedItems.length,
    },
    created,
    updated,
    items: serializedItems,
  });
}

async function handlePatchShoppingItem(
  admin: SupabaseClient,
  householdId: string,
  itemId: string,
  req: Request
): Promise<Response> {
  if (!UUID_REGEX.test(itemId)) {
    return errorResponse("Identifiant d'article invalide (UUID attendu).", 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  const validation = validateShoppingPatch(rawBody);
  if (!validation.ok) {
    return errorResponse(validation.error, 400);
  }
  const patch = validation.value;

  const { data: existing, error: fetchError } = await admin
    .from('shopping_items')
    .select('id, name')
    .eq('id', itemId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (fetchError) {
    return errorResponse("Erreur lors de la vérification de l'article.", 500);
  }
  if (!existing) {
    return errorResponse('Article introuvable pour ce foyer.', 404);
  }

  const [{ data: updatedRow, error: updateError }, pantryItems] = await Promise.all([
    admin
      .from('shopping_items')
      .update(patch)
      .eq('id', itemId)
      .eq('household_id', householdId)
      .select(SHOPPING_ITEM_SELECT)
      .single(),
    fetchHouseholdPantryItems(admin, householdId),
  ]);

  if (updateError || !updatedRow) {
    return errorResponse("Erreur lors de la mise à jour de l'article.", 500);
  }

  if (patch.name !== undefined && patch.name !== (existing.name as string)) {
    await recordShoppingHistory(admin, householdId, [patch.name]);
  }

  return jsonResponse({
    item: serializeShoppingItem(
      updatedRow as unknown as ShoppingItemDbRow,
      pantryItems
    ),
  });
}

async function handleArchiveCheckedShoppingItems(
  admin: SupabaseClient,
  householdId: string
): Promise<Response> {
  const { data, error } = await admin
    .from('shopping_items')
    .update({ archived_at: new Date().toISOString() })
    .eq('household_id', householdId)
    .eq('checked', true)
    .is('archived_at', null)
    .select('id');

  if (error) {
    return errorResponse("Erreur lors de l'archivage des articles cochés.", 500);
  }

  return jsonResponse({ archived_count: (data ?? []).length });
}

async function handleGetShoppingHistory(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  if (url.searchParams.has('household_id')) {
    return errorResponse("Paramètre 'household_id' non autorisé.", 400);
  }

  const qParam = url.searchParams.get('q')?.trim();
  const limitRaw = url.searchParams.get('limit')?.trim();

  let limit = 20;
  if (limitRaw !== undefined && limitRaw !== '') {
    const parsed = Number(limitRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      return errorResponse("Paramètre 'limit' invalide (entier entre 1 et 100).", 400);
    }
    limit = parsed;
  }

  let query = admin
    .from('shopping_history')
    .select('name, use_count, last_used_at')
    .eq('household_id', householdId)
    .order('use_count', { ascending: false })
    .order('last_used_at', { ascending: false });

  if (!qParam) {
    query = query.limit(limit);
  }

  const { data, error } = await query;
  if (error) {
    return errorResponse("Erreur lors de la lecture de l'historique de courses.", 500);
  }

  let history = (data ?? []).map((row) => ({
    name: row.name as string,
    use_count: row.use_count as number,
    last_used_at: row.last_used_at as string,
  }));

  if (qParam) {
    const needle = qParam.toLowerCase();
    history = history
      .filter((h) => h.name.toLowerCase().includes(needle))
      .slice(0, limit);
  }

  return jsonResponse({ count: history.length, history });
}

// =============================================================================
// Shopping Cart Status (/cart)
// =============================================================================

const CART_STATUSES = ['draft', 'validated', 'processing', 'ordered'] as const;
type CartStatus = (typeof CART_STATUSES)[number];
const ALLOWED_CART_PATCH_FIELDS = new Set(['status']);

async function buildCartPayload(
  admin: SupabaseClient,
  householdId: string,
  cartRow: { status: string; validated_at: string | null; updated_at: string | null } | null
) {
  const [{ data: itemRows, error: itemsError }, pantryItems] = await Promise.all([
    admin
      .from('shopping_items')
      .select(SHOPPING_ITEM_SELECT)
      .eq('household_id', householdId)
      .eq('in_cart', true)
      .eq('checked', false)
      .is('archived_at', null),
    fetchHouseholdPantryItems(admin, householdId),
  ]);

  if (itemsError) {
    throw new Error('Erreur lors de la lecture des articles du panier.');
  }

  const items = (itemRows ?? [])
    .map((row) => serializeShoppingItem(row as unknown as ShoppingItemDbRow, pantryItems))
    .sort((a, b) => {
      const catA = a.category ?? '\uffff';
      const catB = b.category ?? '\uffff';
      const catCmp = catA.localeCompare(catB, 'fr');
      if (catCmp !== 0) return catCmp;
      return a.name.localeCompare(b.name, 'fr');
    });

  const status = (cartRow?.status ?? 'draft') as CartStatus;
  return {
    status,
    validated: status === 'validated',
    validated_at: cartRow?.validated_at ?? null,
    updated_at: cartRow?.updated_at ?? null,
    item_count: items.length,
    items,
  };
}

async function handleGetCart(
  admin: SupabaseClient,
  householdId: string,
  url: URL
): Promise<Response> {
  if (url.searchParams.has('household_id')) {
    return errorResponse(`Paramètre 'household_id' non autorisé.`, 400);
  }

  const { data: cartRow, error: cartError } = await admin
    .from('shopping_carts')
    .select('status, validated_at, updated_at')
    .eq('household_id', householdId)
    .maybeSingle();

  if (cartError) {
    return errorResponse('Erreur lors de la lecture du statut du panier.', 500);
  }

  const cart = await buildCartPayload(
    admin,
    householdId,
    cartRow
      ? {
          status: cartRow.status as string,
          validated_at: (cartRow.validated_at as string | null) ?? null,
          updated_at: (cartRow.updated_at as string | null) ?? null,
        }
      : null
  );

  return jsonResponse({ cart });
}

async function handlePatchCart(
  admin: SupabaseClient,
  householdId: string,
  req: Request
): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse('Corps JSON invalide.', 400);
  }

  if (!isPlainObject(body)) {
    return errorResponse('Le corps de la requête doit être un objet JSON.', 400);
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    return errorResponse(`Le champ 'status' est requis (${CART_STATUSES.join(', ')}).`, 400);
  }
  for (const key of keys) {
    if (!ALLOWED_CART_PATCH_FIELDS.has(key)) {
      return errorResponse(
        `Champ non autorisé '${key}' pour PATCH /cart (autorisé : status).`,
        400
      );
    }
  }

  if (
    typeof body.status !== 'string' ||
    !CART_STATUSES.includes(body.status as CartStatus)
  ) {
    return errorResponse(
      `'status' doit être parmi : ${CART_STATUSES.join(', ')}.`,
      400
    );
  }

  const nextStatus = body.status as CartStatus;

  const { data: existing, error: fetchError } = await admin
    .from('shopping_carts')
    .select('validated_at')
    .eq('household_id', householdId)
    .maybeSingle();

  if (fetchError) {
    return errorResponse('Erreur lors de la lecture du statut du panier.', 500);
  }

  const nowIso = new Date().toISOString();
  let validatedAt: string | null = (existing?.validated_at as string | null) ?? null;
  if (nextStatus === 'draft') {
    validatedAt = null;
  } else if (nextStatus === 'validated') {
    validatedAt = nowIso;
  } else if (!validatedAt) {
    validatedAt = nowIso;
  }

  const { data: saved, error: upsertError } = await admin
    .from('shopping_carts')
    .upsert(
      {
        household_id: householdId,
        status: nextStatus,
        validated_at: validatedAt,
      },
      { onConflict: 'household_id' }
    )
    .select('status, validated_at, updated_at')
    .single();

  if (upsertError || !saved) {
    return errorResponse('Erreur lors de la mise à jour du statut du panier.', 500);
  }

  const cart = await buildCartPayload(admin, householdId, {
    status: saved.status as string,
    validated_at: (saved.validated_at as string | null) ?? null,
    updated_at: (saved.updated_at as string | null) ?? null,
  });

  return jsonResponse({ cart });
}

// =============================================================================
// Auth & Main Router
// =============================================================================

async function resolveHouseholdFromApiKey(
  admin: SupabaseClient,
  providedApiKey: string
): Promise<{ householdId: string; apiKeyId?: string } | null> {
  // 1. Check per-household API keys (SHA-256 hash stored in public.household_api_keys)
  const keyHash = await sha256Hex(providedApiKey);
  const { data: keyRow, error: keyError } = await admin
    .from('household_api_keys')
    .select('id, household_id, key_hash')
    .eq('key_hash', keyHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (
    !keyError &&
    keyRow &&
    typeof keyRow.household_id === 'string' &&
    typeof keyRow.key_hash === 'string' &&
    (await timingSafeEqual(keyHash, keyRow.key_hash))
  ) {
    return {
      householdId: keyRow.household_id,
      apiKeyId: keyRow.id as string,
    };
  }

  // 2. Fallback to project-level MUSE_API_KEY + MUSE_HOUSEHOLD_ID env secrets
  const expectedApiKey = Deno.env.get('MUSE_API_KEY');
  const envHouseholdId = Deno.env.get('MUSE_HOUSEHOLD_ID');
  if (
    expectedApiKey &&
    envHouseholdId &&
    UUID_REGEX.test(envHouseholdId) &&
    (await timingSafeEqual(providedApiKey, expectedApiKey))
  ) {
    return { householdId: envHouseholdId };
  }

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SB_SECRET_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return errorResponse('Configuration serveur incomplète.', 500);
  }

  const providedApiKey = req.headers.get('x-api-key')?.trim();
  if (!providedApiKey) {
    return errorResponse('Clé API manquante (header x-api-key requis).', 401);
  }

  // Admin client created only inside this Edge Function with the project secret key
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const auth = await resolveHouseholdFromApiKey(admin, providedApiKey);
  if (!auth) {
    return errorResponse('Clé API invalide ou révoquée.', 401);
  }

  const { householdId, apiKeyId } = auth;

  if (apiKeyId) {
    void admin
      .from('household_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', apiKeyId);
  }

  const url = new URL(req.url);
  const route = normalizeRoute(url.pathname);

  try {
    // Recipes
    if (route.length === 1 && route[0] === 'recipes') {
      if (req.method === 'GET') {
        return await handleGetRecipes(admin, householdId, url);
      }
      if (req.method === 'POST') {
        return await handlePostRecipes(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /recipes.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'recipes') {
      if (req.method === 'PATCH') {
        return await handlePatchRecipe(admin, householdId, route[1], req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /recipes/:id.`,
        405
      );
    }

    // Meal Plans
    if (route.length === 1 && route[0] === 'meal-plans') {
      if (req.method === 'GET') {
        return await handleGetMealPlans(admin, householdId, url);
      }
      if (req.method === 'POST') {
        return await handlePostMealPlans(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /meal-plans.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'meal-plans') {
      if (req.method === 'PATCH') {
        return await handlePatchMealPlan(admin, householdId, route[1], req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /meal-plans/:id.`,
        405
      );
    }

    // Pantry ("En cuisine")
    if (route.length === 1 && route[0] === 'pantry') {
      if (req.method === 'GET') {
        return await handleGetPantry(admin, householdId, url);
      }
      if (req.method === 'POST') {
        return await handlePostPantry(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /pantry.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'pantry') {
      if (req.method === 'PATCH') {
        return await handlePatchPantryItem(admin, householdId, route[1], req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /pantry/:id.`,
        405
      );
    }

    // Shopping Items
    if (route.length === 1 && route[0] === 'shopping-items') {
      if (req.method === 'GET') {
        return await handleGetShoppingItems(admin, householdId, url);
      }
      if (req.method === 'POST') {
        return await handlePostShoppingItems(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /shopping-items.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'shopping-items' && route[1] === 'from-recipes') {
      if (req.method === 'POST') {
        return await handlePostShoppingItemsFromRecipes(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /shopping-items/from-recipes.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'shopping-items' && route[1] === 'archive-checked') {
      if (req.method === 'POST') {
        return await handleArchiveCheckedShoppingItems(admin, householdId);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /shopping-items/archive-checked.`,
        405
      );
    }

    if (route.length === 2 && route[0] === 'shopping-items') {
      if (req.method === 'PATCH') {
        return await handlePatchShoppingItem(admin, householdId, route[1], req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /shopping-items/:id.`,
        405
      );
    }

    // Shopping History
    if (route.length === 1 && route[0] === 'shopping-history') {
      if (req.method === 'GET') {
        return await handleGetShoppingHistory(admin, householdId, url);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /shopping-history.`,
        405
      );
    }

    // Shopping Cart Status
    if (route.length === 1 && route[0] === 'cart') {
      if (req.method === 'GET') {
        return await handleGetCart(admin, householdId, url);
      }
      if (req.method === 'PATCH') {
        return await handlePatchCart(admin, householdId, req);
      }
      return errorResponse(
        `Méthode ${req.method} non autorisée sur /cart.`,
        405
      );
    }

    return errorResponse('Route introuvable.', 404);
  } catch {
    return errorResponse('Erreur interne du serveur.', 500);
  }
});
