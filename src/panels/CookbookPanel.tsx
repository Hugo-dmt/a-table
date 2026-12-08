import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  Clock,
  Plus,
  Search,
  Tag as TagIcon,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import { StarRating } from '../components/StarRating';
import type { Recipe, Tag } from '../types';

interface CookbookPanelProps {
  onOpenRecipe: (recipe: Recipe) => void;
  onCreateRecipe: () => void;
  onPlanRecipe: (recipe: Recipe) => void;
}

type SortMode = 'recent' | 'rating' | 'quick';

const TAG_SWATCHES = [
  '#D95D39',
  '#4A7C59',
  '#E5A024',
  '#7C4D7A',
  '#3B7A9E',
  '#B84A62',
  '#7A8B3C',
  '#6B4E3D',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const CookbookPanel: React.FC<CookbookPanelProps> = ({
  onOpenRecipe,
  onCreateRecipe,
  onPlanRecipe,
}) => {
  const { recipes, tags, createTag, deleteTag } = useApp();

  const [query, setQuery] = useState('');
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  // Manage Tags bottom sheet state
  const [tagSheetOpen, setTagSheetOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_SWATCHES[0]);
  const [creatingTag, setCreatingTag] = useState(false);

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    for (const t of tags) {
      map.set(t.id, t);
    }
    return map;
  }, [tags]);

  const recipeCountByTag = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of recipes) {
      for (const tid of r.tagIds) {
        counts.set(tid, (counts.get(tid) ?? 0) + 1);
      }
    }
    return counts;
  }, [recipes]);

  const filteredRecipes = useMemo(() => {
    const q = normalizeText(query.trim());
    const matches = recipes.filter((recipe) => {
      if (selectedTagId && !recipe.tagIds.includes(selectedTagId)) {
        return false;
      }
      if (!q) return true;
      if (normalizeText(recipe.title).includes(q)) return true;
      if (normalizeText(recipe.description).includes(q)) return true;
      return recipe.ingredients.some((ing) =>
        normalizeText(ing.name).includes(q)
      );
    });

    const sorted = [...matches];
    if (sortMode === 'rating') {
      sorted.sort((a, b) => {
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (rb !== ra) return rb - ra;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    } else if (sortMode === 'quick') {
      sorted.sort((a, b) => {
        const ta = a.prepTime + a.cookTime;
        const tb = b.prepTime + b.cookTime;
        if (ta !== tb) return ta - tb;
        return a.title.localeCompare(b.title, 'fr');
      });
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [recipes, query, selectedTagId, sortMode]);

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed || creatingTag) return;
    setCreatingTag(true);
    try {
      await createTag(trimmed, newTagColor);
      setNewTagName('');
      const nextIdx = (TAG_SWATCHES.indexOf(newTagColor) + 1) % TAG_SWATCHES.length;
      setNewTagColor(TAG_SWATCHES[nextIdx]);
    } finally {
      setCreatingTag(false);
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    if (selectedTagId === tagId) {
      setSelectedTagId(null);
    }
    await deleteTag(tagId);
  };

  return (
    <div className="panel panel-cookbook">
      {/* Search Bar */}
      <div className="cookbook-search-wrap">
        <div className="search-field">
          <Search size={17} className="search-field-icon" />
          <input
            type="text"
            className="search-field-input"
            placeholder="Rechercher une recette, un ingrédient..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Rechercher une recette"
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setQuery('')}
              aria-label="Effacer la recherche"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Tag Filter Strip */}
      <div className="tag-strip" role="tablist" aria-label="Filtrer par tag">
        <button
          type="button"
          role="tab"
          aria-selected={selectedTagId === null}
          className={`tag-chip${selectedTagId === null ? ' is-active' : ''}`}
          onClick={() => setSelectedTagId(null)}
        >
          Tous
        </button>

        {tags.map((tag) => {
          const isActive = selectedTagId === tag.id;
          return (
            <button
              key={tag.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`tag-chip${isActive ? ' is-active' : ''}`}
              onClick={() =>
                setSelectedTagId((prev) => (prev === tag.id ? null : tag.id))
              }
            >
              <span
                className="tag-dot"
                style={{ backgroundColor: tag.color }}
              />
              <span>{tag.name}</span>
            </button>
          );
        })}

        <button
          type="button"
          className="tag-chip tag-chip--manage"
          onClick={() => setTagSheetOpen(true)}
        >
          <TagIcon size={13} />
          <span>Tags</span>
        </button>
      </div>

      {/* Sort & Count Bar */}
      <div className="cookbook-toolbar">
        <span className="cookbook-count">
          {filteredRecipes.length === 0
            ? 'Aucune recette'
            : filteredRecipes.length === 1
              ? '1 recette'
              : `${filteredRecipes.length} recettes`}
        </span>

        <div className="sort-pills" role="group" aria-label="Trier les recettes">
          <button
            type="button"
            className={`sort-pill${sortMode === 'recent' ? ' is-active' : ''}`}
            onClick={() => setSortMode('recent')}
          >
            Récents
          </button>
          <button
            type="button"
            className={`sort-pill${sortMode === 'rating' ? ' is-active' : ''}`}
            onClick={() => setSortMode('rating')}
          >
            Mieux notées
          </button>
          <button
            type="button"
            className={`sort-pill${sortMode === 'quick' ? ' is-active' : ''}`}
            onClick={() => setSortMode('quick')}
          >
            Rapides
          </button>
        </div>
      </div>

      {/* Recipe Cards List */}
      {filteredRecipes.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <BookOpen size={28} />
          </div>
          <h3 className="empty-state-title font-display">
            {recipes.length === 0
              ? 'Votre livre est encore vierge'
              : 'Aucune recette ne correspond'}
          </h3>
          <p className="empty-state-text">
            {recipes.length === 0
              ? 'Ajoutez vos plats préférés pour les planifier facilement chaque semaine.'
              : 'Essayez de retirer un filtre ou de chercher un autre ingrédient.'}
          </p>
          {recipes.length === 0 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={onCreateRecipe}
            >
              <Plus size={18} />
              Nouvelle recette
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('');
                setSelectedTagId(null);
              }}
            >
              Réinitialiser les filtres
            </button>
          )}
        </div>
      ) : (
        <div className="recipe-list">
          {filteredRecipes.map((recipe) => {
            const totalMin = recipe.prepTime + recipe.cookTime;
            const recipeTags = recipe.tagIds
              .map((id) => tagMap.get(id))
              .filter((t): t is Tag => Boolean(t));

            return (
              <article
                key={recipe.id}
                className="recipe-card"
                role="button"
                tabIndex={0}
                onClick={() => onOpenRecipe(recipe)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenRecipe(recipe);
                  }
                }}
              >
                <div
                  className="recipe-card-thumb"
                  style={{ backgroundColor: recipe.accentColor || '#FCECE7' }}
                >
                  <span aria-hidden="true">{recipe.emoji || '🍽️'}</span>
                </div>

                <div className="recipe-card-content">
                  <div className="recipe-card-header">
                    <h3 className="recipe-card-title">{recipe.title}</h3>
                    <button
                      type="button"
                      className="icon-btn recipe-plan-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlanRecipe(recipe);
                      }}
                      aria-label={`Planifier ${recipe.title}`}
                      title="Planifier dans la semaine"
                    >
                      <CalendarPlus size={18} />
                    </button>
                  </div>

                  {recipe.description && (
                    <p className="recipe-card-desc">{recipe.description}</p>
                  )}

                  <div className="recipe-card-meta-row">
                    <StarRating value={recipe.rating} size="sm" readonly />
                    <span className="recipe-card-meta">
                      <Users size={12} />
                      {recipe.servings} pers.
                      {totalMin > 0 && (
                        <>
                          {' · '}
                          <Clock size={12} />
                          {totalMin} min
                        </>
                      )}
                    </span>
                  </div>

                  {recipeTags.length > 0 && (
                    <div className="recipe-card-tags">
                      {recipeTags.slice(0, 3).map((tag) => (
                        <span key={tag.id} className="recipe-tag-pill">
                          <span
                            className="tag-dot tag-dot--xs"
                            style={{ backgroundColor: tag.color }}
                          />
                          {tag.name}
                        </span>
                      ))}
                      {recipeTags.length > 3 && (
                        <span className="recipe-tag-pill recipe-tag-pill--more">
                          +{recipeTags.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Floating Action Button */}
      <button
        type="button"
        className="fab"
        onClick={onCreateRecipe}
        aria-label="Créer une nouvelle recette"
      >
        <Plus size={24} />
      </button>

      {/* Manage Tags Bottom Sheet */}
      {tagSheetOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setTagSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Gérer les tags"
        >
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <h2 className="sheet-title font-display">Gérer les tags</h2>
                <p className="sheet-subtitle">
                  Classez les recettes du foyer selon vos envies
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTagSheetOpen(false)}
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="sheet-body tag-manager-body">
              <form className="tag-create-form" onSubmit={handleAddTag}>
                <div className="tag-create-row">
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Nouveau tag (ex. Végétarien, Express...)"
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    maxLength={28}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!newTagName.trim() || creatingTag}
                  >
                    Ajouter
                  </button>
                </div>

                <div className="color-swatches" role="radiogroup" aria-label="Couleur du tag">
                  {TAG_SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={newTagColor === color}
                      aria-label={`Couleur ${color}`}
                      className={`color-swatch${newTagColor === color ? ' is-selected' : ''}`}
                      style={{ backgroundColor: color }}
                      onClick={() => setNewTagColor(color)}
                    />
                  ))}
                </div>
              </form>

              <div className="tag-manage-list">
                {tags.length === 0 ? (
                  <p className="tag-manage-empty">
                    Aucun tag pour le moment. Créez votre premier tag ci-dessus.
                  </p>
                ) : (
                  tags.map((tag) => {
                    const count = recipeCountByTag.get(tag.id) ?? 0;
                    return (
                      <div key={tag.id} className="tag-manage-row">
                        <div className="tag-manage-info">
                          <span
                            className="tag-dot tag-dot--lg"
                            style={{ backgroundColor: tag.color }}
                          />
                          <span className="tag-manage-name">{tag.name}</span>
                          <span className="tag-manage-count">
                            {count} {count > 1 ? 'recettes' : 'recette'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="icon-btn icon-btn--subtle icon-btn--danger"
                          onClick={() => handleDeleteTag(tag.id)}
                          aria-label={`Supprimer le tag ${tag.name}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
