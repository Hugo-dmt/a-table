import { useEffect, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Clock,
  Flame,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  ShoppingBasket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import type { Recipe } from '../types';
import { formatQuantity, scaleQuantity } from '../utils/dates';
import { StarRating } from './StarRating';

export interface RecipeDetailSheetProps {
  recipe: Recipe | null;
  initialServings?: number;
  onClose: () => void;
  onEdit: (recipe: Recipe) => void;
  onPlan?: (recipe: Recipe, servings: number) => void;
}

const MIN_SERVINGS = 1;
const MAX_SERVINGS = 24;

export function RecipeDetailSheet({
  recipe,
  initialServings,
  onClose,
  onEdit,
  onPlan,
}: RecipeDetailSheetProps) {
  const { recipes } = useApp();

  // Keep synced with store updates (e.g. rating or edits while open)
  const liveRecipe = recipe
    ? (recipes.find((r) => r.id === recipe.id) ?? recipe)
    : null;

  if (!liveRecipe) return null;

  return (
    <RecipeDetailContent
      key={`${liveRecipe.id}-${initialServings ?? liveRecipe.servings}`}
      liveRecipe={liveRecipe}
      initialServings={initialServings}
      onClose={onClose}
      onEdit={onEdit}
      onPlan={onPlan}
    />
  );
}

interface RecipeDetailContentProps {
  liveRecipe: Recipe;
  initialServings?: number;
  onClose: () => void;
  onEdit: (recipe: Recipe) => void;
  onPlan?: (recipe: Recipe, servings: number) => void;
}

function RecipeDetailContent({
  liveRecipe,
  initialServings,
  onClose,
  onEdit,
  onPlan,
}: RecipeDetailContentProps) {
  const {
    tags,
    rateRecipe,
    deleteRecipe,
    addRecipeIngredientsToShopping,
    showToast,
  } = useApp();

  const [servings, setServings] = useState<number>(
    initialServings ?? liveRecipe.servings
  );
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addingToShopping, setAddingToShopping] = useState(false);
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const recipeTags = tags.filter((t) => liveRecipe.tagIds.includes(t.id));
  const totalTime = liveRecipe.prepTime + liveRecipe.cookTime;

  const toggleIngredient = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleAddToShopping = async () => {
    if (addingToShopping) return;
    setAddingToShopping(true);
    try {
      const addedCount = await addRecipeIngredientsToShopping(
        liveRecipe,
        servings
      );
      setJustAdded(true);
      showToast(
        addedCount > 0
          ? `${addedCount} ingrédient${addedCount > 1 ? 's' : ''} ajouté${addedCount > 1 ? 's' : ''} aux courses`
          : 'Ingrédients déjà dans la liste de courses'
      );
      window.setTimeout(() => setJustAdded(false), 1800);
    } finally {
      setAddingToShopping(false);
    }
  };

  const handleDeleteConfirm = async () => {
    await deleteRecipe(liveRecipe.id);
    onClose();
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={liveRecipe.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel sheet-panel--tall recipe-detail-sheet">
        <div className="sheet-handle-bar">
          <div className="sheet-handle" />
          <button
            type="button"
            className="sheet-close-btn"
            onClick={onClose}
            aria-label="Fermer la recette"
          >
            <X size={20} />
          </button>
        </div>

        <div className="sheet-body">
          {/* Warm tinted hero header */}
          <div
            className="recipe-hero"
            style={{ backgroundColor: liveRecipe.accentColor }}
          >
            <div className="recipe-hero-emoji" aria-hidden="true">
              {liveRecipe.emoji}
            </div>
            <h2 className="recipe-hero-title">{liveRecipe.title}</h2>
            {liveRecipe.description && (
              <p className="recipe-hero-desc">{liveRecipe.description}</p>
            )}

            {recipeTags.length > 0 && (
              <div className="recipe-tags">
                {recipeTags.map((tag) => (
                  <span
                    key={tag.id}
                    className="chip chip--sm"
                    style={{
                      backgroundColor: `${tag.color}22`,
                      color: tag.color,
                      borderColor: `${tag.color}44`,
                    }}
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            )}

            <div className="recipe-meta-row">
              <span className="recipe-meta-badge">
                <Clock size={14} />
                Prép. {liveRecipe.prepTime} min
              </span>
              <span className="recipe-meta-badge">
                <Flame size={14} />
                Cuisson {liveRecipe.cookTime} min
              </span>
              <span className="recipe-meta-badge recipe-meta-badge--strong">
                Total {totalTime} min
              </span>
            </div>
          </div>

          {/* Household rating bar */}
          <div className="recipe-rating-bar">
            <span className="recipe-rating-label">Note du foyer</span>
            <StarRating
              value={liveRecipe.rating}
              onChange={(r) => {
                void rateRecipe(liveRecipe.id, r);
              }}
              size="md"
              showLabel
            />
          </div>

          {/* Dynamic servings adapter */}
          <div className="recipe-servings-card">
            <div className="recipe-servings-main">
              <div className="recipe-servings-info">
                <span className="recipe-servings-title">
                  <Users size={16} />
                  Pour {servings} pers.
                </span>
                <span className="recipe-servings-caption">
                  Recette de base : {liveRecipe.servings} pers.
                </span>
              </div>

              <div className="recipe-servings-controls">
                <button
                  type="button"
                  className="btn-icon recipe-servings-btn"
                  onClick={() =>
                    setServings((s) => Math.max(MIN_SERVINGS, s - 1))
                  }
                  disabled={servings <= MIN_SERVINGS}
                  aria-label="Diminuer le nombre de personnes"
                >
                  <Minus size={16} />
                </button>
                <span className="recipe-servings-value">{servings}</span>
                <button
                  type="button"
                  className="btn-icon recipe-servings-btn"
                  onClick={() =>
                    setServings((s) => Math.min(MAX_SERVINGS, s + 1))
                  }
                  disabled={servings >= MAX_SERVINGS}
                  aria-label="Augmenter le nombre de personnes"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            {servings !== liveRecipe.servings && (
              <button
                type="button"
                className="recipe-servings-reset"
                onClick={() => setServings(liveRecipe.servings)}
              >
                <RotateCcw size={13} />
                Réinitialiser ({liveRecipe.servings} pers.)
              </button>
            )}
          </div>

          {/* Ingredients section */}
          <section className="recipe-section">
            <div className="recipe-section-header">
              <h3 className="recipe-section-title">
                Ingrédients
                <span className="recipe-section-count">
                  {liveRecipe.ingredients.length}
                </span>
              </h3>
            </div>

            {liveRecipe.ingredients.length === 0 ? (
              <p className="recipe-empty-note">Aucun ingrédient renseigné.</p>
            ) : (
              <ul className="recipe-ingredient-list">
                {liveRecipe.ingredients.map((ing) => {
                  const scaled = scaleQuantity(
                    ing.quantity,
                    liveRecipe.servings,
                    servings
                  );
                  const qtyLabel = formatQuantity(scaled, ing.unit);
                  const checked = checkedIds.has(ing.id);

                  return (
                    <li
                      key={ing.id}
                      className={`recipe-ingredient-item${checked ? ' is-checked' : ''}`}
                    >
                      <button
                        type="button"
                        className="recipe-ingredient-toggle"
                        onClick={() => toggleIngredient(ing.id)}
                        aria-pressed={checked}
                      >
                        <span
                          className={`recipe-ingredient-check${checked ? ' is-checked' : ''}`}
                          aria-hidden="true"
                        >
                          {checked && <Check size={13} strokeWidth={3} />}
                        </span>
                        <span className="recipe-ingredient-text">
                          <span className="recipe-ingredient-name">
                            {ing.name}
                            {ing.prep_note && (
                              <span className="ing-prep-note">
                                {' · '}
                                {ing.prep_note}
                              </span>
                            )}
                          </span>
                          {(ing.alternative_name || ing.optional) && (
                            <span className="ing-meta-row">
                              {ing.alternative_name && (
                                <span className="ing-meta-tag ing-meta-tag--alt">
                                  ou {ing.alternative_name}
                                </span>
                              )}
                              {ing.optional && (
                                <span className="ing-meta-tag ing-meta-tag--optional">
                                  facultatif
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                        {qtyLabel && (
                          <span className="recipe-ingredient-qty">
                            {qtyLabel}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <button
              type="button"
              className={`btn-primary recipe-shopping-btn${justAdded ? ' is-success' : ''}`}
              onClick={() => {
                void handleAddToShopping();
              }}
              disabled={addingToShopping || liveRecipe.ingredients.length === 0}
            >
              {justAdded ? (
                <>
                  <Check size={18} />
                  Ajouté aux courses
                </>
              ) : (
                <>
                  <ShoppingBasket size={18} />
                  Ajouter aux courses
                </>
              )}
            </button>
          </section>

          {/* Preparation steps section */}
          <section className="recipe-section">
            <div className="recipe-section-header">
              <h3 className="recipe-section-title">Préparation</h3>
            </div>

            {liveRecipe.steps.length === 0 ? (
              <p className="recipe-empty-note">Aucune étape renseignée.</p>
            ) : (
              <ol className="recipe-steps-list">
                {liveRecipe.steps.map((step, idx) => (
                  <li key={idx} className="recipe-step-item">
                    <span className="recipe-step-num" aria-hidden="true">
                      {idx + 1}
                    </span>
                    <p className="recipe-step-text">{step}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* Footer actions */}
        <div className="sheet-footer recipe-detail-footer">
          {confirmDelete ? (
            <div className="recipe-delete-confirm">
              <span className="recipe-delete-confirm-text">
                Supprimer cette recette ?
              </span>
              <div className="recipe-delete-confirm-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setConfirmDelete(false)}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => {
                    void handleDeleteConfirm();
                  }}
                >
                  <Trash2 size={16} />
                  Confirmer
                </button>
              </div>
            </div>
          ) : (
            <div className="recipe-footer-actions">
              {onPlan && (
                <button
                  type="button"
                  className="btn-primary recipe-footer-plan"
                  onClick={() => onPlan(liveRecipe, servings)}
                >
                  <CalendarPlus size={17} />
                  Planifier
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onEdit(liveRecipe)}
              >
                <Pencil size={16} />
                Modifier
              </button>
              <button
                type="button"
                className="btn-ghost btn-ghost--danger"
                onClick={() => setConfirmDelete(true)}
                aria-label="Supprimer la recette"
              >
                <Trash2 size={16} />
                Supprimer
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
