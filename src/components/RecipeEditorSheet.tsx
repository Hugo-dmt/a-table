import { useEffect, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/store';
import { normalizeIngredientsList } from '../lib/ingredients';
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

const COMMON_UNITS = [
  'g',
  'kg',
  'ml',
  'cl',
  'L',
  'c. à s.',
  'c. à c.',
  'pièces',
  'tranches',
  'gousses',
  'pincées',
  'au goût',
];

interface IngredientDraft {
  id: string;
  quantityStr: string;
  unit: string;
  name: string;
  prepNote: string;
  optional: boolean;
  alternativeName: string;
  pantryAssumed?: boolean;
}

function makeTempId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyIngredient(): IngredientDraft {
  return {
    id: makeTempId('ing'),
    quantityStr: '',
    unit: 'g',
    name: '',
    prepNote: '',
    optional: false,
    alternativeName: '',
  };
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
  const [prepTime, setPrepTime] = useState(recipe?.prepTime ?? 15);
  const [cookTime, setCookTime] = useState(recipe?.cookTime ?? 20);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() =>
    recipe ? [...recipe.tagIds] : []
  );
  const [newTagName, setNewTagName] = useState('');
  const [creatingTag, setCreatingTag] = useState(false);
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    recipe && recipe.ingredients.length > 0
      ? recipe.ingredients.map((ing) => ({
          id: ing.id,
          quantityStr: ing.quantity === null ? '' : String(ing.quantity),
          unit: ing.unit,
          name: ing.name,
          prepNote: ing.prep_note ?? '',
          optional: Boolean(ing.optional),
          alternativeName: ing.alternative_name ?? '',
          pantryAssumed: ing.pantry_assumed,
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
        const normalizedQty = row.quantityStr.trim().replace(',', '.');
        const parsedNum =
          normalizedQty === '' ? null : Number.parseFloat(normalizedQty);
        return {
          id: row.id,
          name: row.name.trim(),
          quantity:
            parsedNum !== null && !Number.isNaN(parsedNum) ? parsedNum : null,
          unit: row.unit.trim(),
          prep_note: row.prepNote.trim() || null,
          optional: row.optional,
          alternative_name: row.alternativeName.trim() || null,
          pantry_assumed: row.pantryAssumed,
        };
      });

    const parsedIngredients: Ingredient[] =
      normalizeIngredientsList(rawIngredients);

    const parsedSteps = steps.map((s) => s.trim()).filter((s) => s.length > 0);

    const payload = {
      title: cleanTitle,
      description: description.trim(),
      servings: Math.max(1, Math.min(24, Number(servings) || 2)),
      prepTime: Math.max(0, Number(prepTime) || 0),
      cookTime: Math.max(0, Number(cookTime) || 0),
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
              <label className="field-label" htmlFor="recipe-servings-input">
                Personnes (base)
              </label>
              <input
                id="recipe-servings-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={24}
                className="field-input"
                value={servings}
                onChange={(e) => setServings(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="recipe-prep-input">
                Prép. (min)
              </label>
              <input
                id="recipe-prep-input"
                type="number"
                inputMode="numeric"
                min={0}
                className="field-input"
                value={prepTime}
                onChange={(e) => setPrepTime(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="recipe-cook-input">
                Cuisson (min)
              </label>
              <input
                id="recipe-cook-input"
                type="number"
                inputMode="numeric"
                min={0}
                className="field-input"
                value={cookTime}
                onChange={(e) => setCookTime(Number(e.target.value))}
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
            <datalist id="recipe-unit-suggestions">
              {COMMON_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>

            <div className="recipe-editor-rows">
              {ingredients.map((row, idx) => (
                <div key={row.id} className="recipe-ingredient-editor-item">
                  <div className="recipe-ingredient-row">
                    <input
                      type="text"
                      inputMode="decimal"
                      className="field-input field-input--qty"
                      placeholder="Qté"
                      aria-label={`Quantité ingrédient ${idx + 1}`}
                      value={row.quantityStr}
                      onChange={(e) =>
                        updateIngredient(row.id, 'quantityStr', e.target.value)
                      }
                    />
                    <input
                      type="text"
                      list="recipe-unit-suggestions"
                      className="field-input field-input--unit"
                      placeholder="Unité"
                      aria-label={`Unité ingrédient ${idx + 1}`}
                      value={row.unit}
                      onChange={(e) =>
                        updateIngredient(row.id, 'unit', e.target.value)
                      }
                    />
                    <input
                      type="text"
                      className="field-input field-input--name"
                      placeholder="Nom de l'ingrédient"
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
              ))}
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
