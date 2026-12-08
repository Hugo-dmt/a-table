import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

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

const INGREDIENT_ALLOWED_KEYS = new Set(['id', 'name', 'quantity', 'unit']);

const PATCH_ALLOWED_KEYS = new Set(['rating', 'status', 'notes', 'tags']);

const MAX_BULK_RECIPES = 200;

interface IngredientInput {
  id: string;
  name: string;
  quantity: number | null;
  unit: string;
}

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
  const result: IngredientInput[] = [];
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
    if (raw.unit !== undefined) {
      if (typeof raw.unit !== 'string') {
        return {
          ok: false,
          error: `'ingredients[${i}].unit' doit être une chaîne.`,
        };
      }
      unit = raw.unit.trim();
    }

    result.push({
      id,
      name: raw.name.trim(),
      quantity,
      unit,
    });
  }
  return { ok: true, value: result };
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
    // Best-effort last_used_at update without blocking the response
    void admin
      .from('household_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', apiKeyId);
  }

  const url = new URL(req.url);
  const route = normalizeRoute(url.pathname);

  try {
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

    return errorResponse('Route introuvable.', 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur interne.';
    return errorResponse(message, 500);
  }
});
