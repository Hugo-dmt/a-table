import { useEffect, useState } from 'react';
import { Check, Minus, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/store';
import {
  formatQuantityForInput,
  normalizeIngredientsList,
  parseIngredientQuantity,
  stepIngredientQuantity,
} from '../lib/ingredients';
import type { Ingredient, Recipe } from '../types';

export interface RecipeEditorSheetProps {
  open: boolean;
  recipe?: Recipe | null;
  onClose: () => void;
  onSaved?: (recipe: Recipe) => void;
}

const FOOD_EMOJIS = [
  '🍝',
  '🍗',
  '🥗',
  '🍲',
  '🥘',
  '🐟',
  '🥧',
  '🍛',
  '🌮',
  '🍜',
  '🥩',
  '🍔',
  '🍕',
  '🥙',
  '🥞',
  '🥐',
];

const ACCENT_COLORS = [
  '#F6E4D8',
  '#E4EFE6',
  '#F7EED3',
  '#F3E2E5',
  '#E3ECF2',
  '#EDE6F2',
];

const NEW_TAG_PALETTE = [
  '#C85A32',
  '#3A7D5C',
  '#B87D20',
  '#8C4A6E',
  '#3D6B8C',
  '#6B5494',
];

const UNIT_GROUPS: Array<{ label: string; units: Array<{ value: string; label: string }> }> = [
  {
    label: 'Poids',
    units: [
      { value: 'g', label: 'g' },
      { value: 'kg', label: 'kg' },
    ],
  },
  {
    label: 'Volume',
    units: [
      { value: 'ml', label: 'ml' },
      { value: 'cl', label: 'cl' },
      { value: 'L', label: 'L' },
    ],
  },
  {
    label: 'Cuillères',
    units: [
      { value: 'c. à s.', label: 'c. à s.' },
      { value: 'c. à c.', label: 'c. à c.' },
    ],
  },
  {
    label: 'Pièces & portions',
    units: [
      { value: 'pièces', label: 'pièces' },
      { value: 'gousses', label: 'gousses' },
      { value: 'tranches', label: 'tranches' },
      { value: 'pincées', label: 'pincées' },
      { value: 'bottes', label: 'bottes' },
      { value: 'sachets', label: 'sachets' },
      { value: 'boîtes', label: 'boîtes' },
      { value: 'pots', label: 'pots' },
      { value: 'brins', label: 'brins' },
      { value: 'filets', label: 'filets' },
      { value: 'pavés', label: 'pavés' },
    ],
  },
  {
    label: 'Libre',
    units: [{ value: 'au goût', label: 'au goût' }],
  },
];

const KNOWN_UNIT_VALUES = new Set(
  UNIT_GROUPS.flatMap((g) => g.units.map((u) => u.value))
);

interface IngredientDraft {
  id: string;
  quantityStr: string;
  unit: string;
  name: string;
  prepNote: string;
  optional: boolean;
  alternativeName: string;
}

function makeTempId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyIngredient(): IngredientDraft {
  return {
    id: makeTempId('ing'),
    quantityStr: '',
    unit: '',
    name: '',
    prepNote: '',
    optional: false,
    alternativeName: '',
  };
}

function sanitizeQuantityInput(raw: string): string {
  // Allow digits, comma, dot, slash, and spaces (for mixed fractions like "1 1/2")
  return raw.replace(/[^\d.,/\s]/g, '');
}

function sanitizeIntegerInput(raw: string): string {
  return raw.replace(/[^\d]/g, '').slice(0, 4);
}

export function RecipeEditorSheet({
  open,
  recipe,
  onClose,
  onSaved,
}: RecipeEditorSheetProps) {
  if (!open) return null;

  return (
    <RecipeEditorForm
      key={recipe ? `${recipe.id}-${recipe.updatedAt}` : 'new-recipe'}
      recipe={recipe}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

interface RecipeEditorFormProps {
  recipe?: Recipe | null;
  onClose: () => void;
  onSaved?: (recipe: Recipe) => void;
}

function RecipeEditorForm({
  recipe,
  onClose,
  onSaved,
}: RecipeEditorFormProps) {
  const { tags, createTag, createRecipe, updateRecipe } = useApp();

  const isEditing = Boolean(recipe);

  const [title, setTitle] = useState(recipe?.title ?? '');
  const [description, setDescription] = useState(recipe?.description ?? '');
  const [emoji, setEmoji] = useState(recipe?.emoji || FOOD_EMOJIS[0]);
  const [accentColor, setAccentColor] = useState(
    recipe?.accentColor || ACCENT_COLORS[0]
  );
  const [servings, setServings] = useState(recipe?.servings || 2);
  const [prepTimeStr, setPrepTimeStr] = useState(
    recipe ? String(recipe.prepTime) : '15'
  );
  const [cookTimeStr, setCookTimeStr] = useState(
    recipe ? String(recipe.cookTime) : '20'
  );
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() =>
    recipe ? [...recipe.tagIds] : []
  );
  const [newTagName, setNewTagName] = useState('');
  const [creatingTag, setCreatingTag] = useState(false);
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    recipe && recipe.ingredients.length > 0
      ? recipe.ingredients.map((ing) => ({
          id: ing.id,
          quantityStr: formatQuantityForInput(ing.quantity),
          unit: ing.unit ?? '',
          name: ing.name,
          prepNote: ing.prep_note ?? '',
          optional: Boolean(ing.optional),
          alternativeName: ing.alternative_name ?? '',
        }))
      : [emptyIngredient()]
  );
  const [steps, setSteps] = useState<string[]>(() =>
    recipe && recipe.steps.length > 0 ? [...recipe.steps] : ['']
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
  };

  const handleCreateTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed || creatingTag) return;

    const existing = tags.find(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      if (!selectedTagIds.includes(existing.id)) {
        setSelectedTagIds((prev) => [...prev, existing.id]);
      }
      setNewTagName('');
      return;
    }

    setCreatingTag(true);
    try {
      const color = NEW_TAG_PALETTE[tags.length % NEW_TAG_PALETTE.length];
      const created = await createTag(trimmed, color);
      if (created) {
        setSelectedTagIds((prev) =>
          prev.includes(created.id) ? prev : [...prev, created.id]
        );
        setNewTagName('');
      }
    } finally {
      setCreatingTag(false);
    }
  };

  const updateIngredient = <K extends keyof Omit<IngredientDraft, 'id'>>(
    id: string,
    field: K,
    value: IngredientDraft[K]
  ) => {
    setIngredients((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const removeIngredient = (id: string) => {
    setIngredients((prev) =>
      prev.length <= 1 ? [emptyIngredient()] : prev.filter((r) => r.id !== id)
    );
  };

  const updateStep = (index: number, value: string) => {
    setSteps((prev) => prev.map((s, i) => (i === index ? value : s)));
  };

  const removeStep = (index: number) => {
    setSteps((prev) =>
      prev.length <= 1 ? [''] : prev.filter((_, i) => i !== index)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Veuillez donner un titre à votre recette.');
      return;
    }

    setError(null);
    setSaving(true);

    const rawIngredients = ingredients
      .filter((row) => row.name.trim().length > 0)
      .map((row) => {
        const cleanUnit = row.unit.trim();
        const isFuzzyUnit = cleanUnit.toLowerCase() === 'au goût';
        const parsedQty = isFuzzyUnit
          ? null
          : parseIngredientQuantity(row.quantityStr);
        return {
          id: row.id,
          name: row.name.trim(),
          quantity: parsedQty,
          unit: cleanUnit,
          prep_note: row.prepNote.trim() || null,
          optional: row.optional,
          alternative_name: row.alternativeName.trim() || null,
        };
      });

    const parsedIngredients: Ingredient[] =
      normalizeIngredientsList(rawIngredients);

    const parsedSteps = steps.map((s) => s.trim()).filter((s) => s.length > 0);

    const parsedPrep = prepTimeStr.trim() === '' ? 0 : Number.parseInt(prepTimeStr, 10);
    const parsedCook = cookTimeStr.trim() === '' ? 0 : Number.parseInt(cookTimeStr, 10);

    const payload = {
      title: cleanTitle,
      description: description.trim(),
      servings: Math.max(1, Math.min(24, Math.round(servings) || 2)),
      prepTime: Number.isFinite(parsedPrep) && parsedPrep >= 0 ? parsedPrep : 0,
      cookTime: Number.isFinite(parsedCook) && parsedCook >= 0 ? parsedCook : 0,
      ingredients: parsedIngredients,
      steps: parsedSteps,
      tagIds: selectedTagIds,
      rating: recipe?.rating ?? null,
      accentColor,
      emoji,
    };

    try {
      if (recipe) {
        await updateRecipe(recipe.id, payload);
        const updated: Recipe = {
          ...recipe,
          ...payload,
          updatedAt: new Date().toISOString(),
        };
        onSaved?.(updated);
        onClose();
      } else {
        const created = await createRecipe(payload);
        if (created) {
          onSaved?.(created);
          onClose();
        }
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Modifier la recette' : 'Nouvelle recette'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="sheet-panel sheet-panel--tall recipe-editor-sheet"
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        noValidate
      >
        <div className="sheet-handle-bar">
          <div className="sheet-handle" />
          <div className="sheet-header-row">
            <h2 className="sheet-title">
              {isEditing ? 'Modifier la recette' : 'Nouvelle recette'}
            </h2>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={onClose}
              aria-label="Fermer l'éditeur"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="sheet-body recipe-editor-body">
          {error && (
            <div className="field-error-banner" role="alert">
              {error}
            </div>
          )}

          {/* Title & Description */}
          <div className="field-group">
            <label className="field-label" htmlFor="recipe-title-input">
              Titre de la recette *
            </label>
            <input
              id="recipe-title-input"
              type="text"
              className="field-input"
              placeholder="Ex. Gratin dauphinois maison"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="recipe-desc-input">
              Courte description
            </label>
            <input
              id="recipe-desc-input"
              type="text"
              className="field-input"
              placeholder="Un petit mot sur ce plat..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {/* Emoji & Accent Color Picker */}
          <div className="field-group">
            <span className="field-label">Icône et couleur</span>
            <div className="recipe-emoji-grid" role="radiogroup" aria-label="Choisir une icône">
              {FOOD_EMOJIS.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={emoji === item}
                  className={`recipe-emoji-btn${emoji === item ? ' is-selected' : ''}`}
                  style={
                    emoji === item ? { backgroundColor: accentColor } : undefined
                  }
                  onClick={() => setEmoji(item)}
                >
                  {item}
                </button>
              ))}
            </div>

            <div className="recipe-swatch-row" role="radiogroup" aria-label="Choisir une couleur de fond">
              {ACCENT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={accentColor === color}
                  aria-label={`Couleur ${color}`}
                  className={`recipe-swatch-btn${accentColor === color ? ' is-selected' : ''}`}
                  style={{ backgroundColor: color }}
                  onClick={() => setAccentColor(color)}
                >
                  {accentColor === color && <Check size={14} strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>

          {/* Numeric Meta Inputs */}
          <div className="field-grid-3">
            <div className="field-group">
              <span className="field-label" id="recipe-servings-label">
                Personnes
              </span>
              <div
                className="recipe-meta-stepper"
                role="group"
                aria-labelledby="recipe-servings-label"
              >
                <button
                  type="button"
                  className="recipe-meta-stepper-btn"
                  onClick={() => setServings((s) => Math.max(1, s - 1))}
                  disabled={servings <= 1}
                  aria-label="Moins de personnes"
                >
                  <Minus size={14} />
                </button>
                <span className="recipe-meta-stepper-val">{servings}</span>
                <button
                  type="button"
                  className="recipe-meta-stepper-btn"
                  onClick={() => setServings((s) => Math.min(24, s + 1))}
                  disabled={servings >= 24}
                  aria-label="Plus de personnes"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="recipe-prep-input">
                Prép. (min)
              </label>
              <input
                id="recipe-prep-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="field-input field-input--meta-num"
                placeholder="0"
                value={prepTimeStr}
                onChange={(e) => setPrepTimeStr(sanitizeIntegerInput(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="recipe-cook-input">
                Cuisson (min)
              </label>
              <input
                id="recipe-cook-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="field-input field-input--meta-num"
                placeholder="0"
                value={cookTimeStr}
                onChange={(e) => setCookTimeStr(sanitizeIntegerInput(e.target.value))}
              />
            </div>
          </div>

          {/* Tags section */}
          <div className="field-group">
            <span className="field-label">Tags</span>
            <div className="recipe-tags-picker">
              {tags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    className={`chip chip--toggle${selected ? ' is-selected' : ''}`}
                    style={
                      selected
                        ? {
                            backgroundColor: tag.color,
                            borderColor: tag.color,
                            color: '#FFFFFF',
                          }
                        : {
                            borderColor: `${tag.color}55`,
                            color: tag.color,
                          }
                    }
                    onClick={() => toggleTag(tag.id)}
                    aria-pressed={selected}
                  >
                    {selected && <Check size={12} strokeWidth={3} />}
                    {tag.name}
                  </button>
                );
              })}
            </div>

            <div className="recipe-new-tag-row">
              <input
                type="text"
                className="field-input field-input--sm"
                placeholder="Nouveau tag (ex. Végétarien, Rapide)"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCreateTag();
                  }
                }}
              />
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  void handleCreateTag();
                }}
                disabled={!newTagName.trim() || creatingTag}
              >
                <Plus size={15} />
                Nouveau tag
              </button>
            </div>
          </div>

          {/* Ingredients editor */}
          <div className="field-group">
            <span className="field-label">Ingrédients</span>

            <div className="recipe-editor-rows">
              {ingredients.map((row, idx) => {
                const isFuzzyUnit = row.unit.trim().toLowerCase() === 'au goût';
                const hasCustomUnit =
                  row.unit.trim().length > 0 && !KNOWN_UNIT_VALUES.has(row.unit);

                return (
                  <div key={row.id} className="recipe-ingredient-editor-item">
                    {/* Row 1: Name + Delete */}
                    <div className="recipe-ingredient-row-top">
                      <input
                        type="text"
                        className="field-input field-input--name"
                        placeholder="Nom de l'ingrédient (ex. parmesan, œufs)"
                        aria-label={`Nom ingrédient ${idx + 1}`}
                        value={row.name}
                        onChange={(e) =>
                          updateIngredient(row.id, 'name', e.target.value)
                        }
                      />
                      <button
                        type="button"
                        className="btn-icon btn-icon--danger"
                        onClick={() => removeIngredient(row.id)}
                        aria-label={`Supprimer l'ingrédient ${idx + 1}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    {/* Row 2: Quantity stepper + Native Unit select */}
                    <div className="recipe-ingredient-row-measure">
                      <div
                        className={`ing-qty-stepper${isFuzzyUnit ? ' is-disabled' : ''}`}
                      >
                        <button
                          type="button"
                          className="ing-qty-step-btn"
                          disabled={isFuzzyUnit || !row.quantityStr.trim()}
                          onClick={() =>
                            updateIngredient(
                              row.id,
                              'quantityStr',
                              stepIngredientQuantity(row.quantityStr, row.unit, -1)
                            )
                          }
                          aria-label={`Diminuer la quantité ingrédient ${idx + 1}`}
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="ing-qty-input"
                          placeholder={isFuzzyUnit ? '—' : 'Qté'}
                          disabled={isFuzzyUnit}
                          aria-label={`Quantité ingrédient ${idx + 1}`}
                          value={isFuzzyUnit ? '' : row.quantityStr}
                          onChange={(e) =>
                            updateIngredient(
                              row.id,
                              'quantityStr',
                              sanitizeQuantityInput(e.target.value)
                            )
                          }
                        />
                        <button
                          type="button"
                          className="ing-qty-step-btn"
                          disabled={isFuzzyUnit}
                          onClick={() =>
                            updateIngredient(
                              row.id,
                              'quantityStr',
                              stepIngredientQuantity(row.quantityStr, row.unit, 1)
                            )
                          }
                          aria-label={`Augmenter la quantité ingrédient ${idx + 1}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>

                      <select
                        className="field-input field-select--unit"
                        aria-label={`Unité ingrédient ${idx + 1}`}
                        value={row.unit}
                        onChange={(e) => {
                          const nextUnit = e.target.value;
                          updateIngredient(row.id, 'unit', nextUnit);
                          if (nextUnit === 'au goût') {
                            updateIngredient(row.id, 'quantityStr', '');
                          }
                        }}
                      >
                        <option value="">Sans unité (pièce)</option>
                        {hasCustomUnit && (
                          <option value={row.unit}>{row.unit}</option>
                        )}
                        {UNIT_GROUPS.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.units.map((u) => (
                              <option key={u.value} value={u.value}>
                                {u.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    {/* Row 3: Prep note + Optional */}
                    <div className="recipe-ingredient-subrow">
                      <input
                        type="text"
                        className="field-input field-input--prep"
                        placeholder="Préparation (ex. râpé, émincé)"
                        aria-label={`Note de préparation ingrédient ${idx + 1}`}
                        value={row.prepNote}
                        onChange={(e) =>
                          updateIngredient(row.id, 'prepNote', e.target.value)
                        }
                      />
                      <button
                        type="button"
                        className={`ing-optional-toggle${row.optional ? ' is-active' : ''}`}
                        onClick={() =>
                          updateIngredient(row.id, 'optional', !row.optional)
                        }
                        aria-pressed={row.optional}
                      >
                        {row.optional && <Check size={12} strokeWidth={3} />}
                        <span>Facultatif</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className="btn-ghost recipe-add-row-btn"
              onClick={() =>
                setIngredients((prev) => [...prev, emptyIngredient()])
              }
            >
              <Plus size={16} />
              Ajouter un ingrédient
            </button>
          </div>

          {/* Steps editor */}
          <div className="field-group">
            <span className="field-label">Étapes de préparation</span>
            <div className="recipe-editor-rows">
              {steps.map((step, idx) => (
                <div key={idx} className="recipe-step-row">
                  <span className="recipe-step-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <textarea
                    className="field-textarea"
                    rows={2}
                    placeholder={`Décrivez l'étape ${idx + 1}...`}
                    aria-label={`Étape ${idx + 1}`}
                    value={step}
                    onChange={(e) => updateStep(idx, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-icon btn-icon--danger"
                    onClick={() => removeStep(idx)}
                    aria-label={`Supprimer l'étape ${idx + 1}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn-ghost recipe-add-row-btn"
              onClick={() => setSteps((prev) => [...prev, ''])}
            >
              <Plus size={16} />
              Ajouter une étape
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="sheet-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={saving}
          >
            Annuler
          </button>
          <button
            type="submit"
            className="btn-primary recipe-save-btn"
            disabled={saving}
          >
            {saving
              ? 'Enregistrement...'
              : isEditing
                ? 'Enregistrer la recette'
                : 'Créer la recette'}
          </button>
        </div>
      </form>
    </div>
  );
}
