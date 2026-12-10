import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Moon,
  Plus,
  Search,
  ShoppingBag,
  Sun,
  Trash2,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import { StarRating } from '../components/StarRating';
import {
  MAX_WEEK_OFFSET,
  MIN_WEEK_OFFSET,
  formatWeekRange,
  getISOWeekInfo,
  getWeekDays,
  type WeekDayInfo,
} from '../utils/dates';
import type { MealPlanEntry, MealSlot, Recipe } from '../types';

interface CalendarPanelProps {
  onOpenRecipe: (recipe: Recipe, servings?: number) => void;
  onRequestNewRecipe: () => void;
}

const WEEK_OFFSETS = Array.from(
  { length: MAX_WEEK_OFFSET - MIN_WEEK_OFFSET + 1 },
  (_, i) => MIN_WEEK_OFFSET + i
);

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const CalendarPanel: React.FC<CalendarPanelProps> = ({
  onOpenRecipe,
  onRequestNewRecipe,
}) => {
  const {
    recipes,
    tags,
    mealPlans,
    addMealPlan,
    moveMealPlan,
    removeMealPlan,
    addRecipesToShopping,
    showToast,
  } = useApp();

  const [weekOffset, setWeekOffset] = useState(0);
  const [slideDir, setSlideDir] = useState<'left' | 'right' | null>(null);
  const [slideKey, setSlideKey] = useState(0);

  // Add Recipe to Day sheet state
  const [addSheetDay, setAddSheetDay] = useState<WeekDayInfo | null>(null);
  const [addSlot, setAddSlot] = useState<MealSlot>('soir');
  const [addServings, setAddServings] = useState<number | null>(null);
  const [addSearch, setAddSearch] = useState('');
  const [addTagId, setAddTagId] = useState<string | null>(null);

  // Move Recipe sheet state
  const [moveEntry, setMoveEntry] = useState<MealPlanEntry | null>(null);
  const [moveWeekOffset, setMoveWeekOffset] = useState(0);
  const [moveTargetDate, setMoveTargetDate] = useState('');
  const [moveTargetSlot, setMoveTargetSlot] = useState<MealSlot>('soir');

  const [addingWeekShopping, setAddingWeekShopping] = useState(false);

  // Swipe gesture refs
  const swipeStartRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const days = useMemo(() => getWeekDays(weekOffset), [weekOffset]);
  const isoInfo = useMemo(() => getISOWeekInfo(days[0].date), [days]);
  const range = useMemo(() => formatWeekRange(days), [days]);

  const recipeMap = useMemo(() => {
    const map = new Map<string, Recipe>();
    for (const r of recipes) {
      map.set(r.id, r);
    }
    return map;
  }, [recipes]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, MealPlanEntry[]>();
    for (const day of days) {
      map.set(day.iso, []);
    }
    for (const entry of mealPlans) {
      const list = map.get(entry.plannedDate);
      if (list) {
        list.push(entry);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.mealSlot !== b.mealSlot) {
          return a.mealSlot === 'midi' ? -1 : 1;
        }
        return a.position - b.position;
      });
    }
    return map;
  }, [days, mealPlans]);

  const weekEntries = useMemo(() => {
    const all: MealPlanEntry[] = [];
    for (const day of days) {
      const list = entriesByDate.get(day.iso);
      if (list) all.push(...list);
    }
    return all;
  }, [days, entriesByDate]);

  const goToWeek = (nextOffset: number) => {
    const clamped = Math.max(MIN_WEEK_OFFSET, Math.min(MAX_WEEK_OFFSET, nextOffset));
    if (clamped === weekOffset) return;
    setSlideDir(clamped > weekOffset ? 'left' : 'right');
    setSlideKey((k) => k + 1);
    setWeekOffset(clamped);
  };

  // Touch swipe handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY, active: true };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dy = Math.abs(t.clientY - swipeStartRef.current.y);
    const dx = Math.abs(t.clientX - swipeStartRef.current.x);
    if (dy > 40 && dy > dx) {
      swipeStartRef.current.active = false;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current.active || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipeStartRef.current.x;
    const dy = t.clientY - swipeStartRef.current.y;
    swipeStartRef.current.active = false;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      if (dx < 0) {
        goToWeek(weekOffset + 1);
      } else {
        goToWeek(weekOffset - 1);
      }
    }
  };

  // Mouse pointer swipe handlers (desktop preview support without double-firing on touch)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, active: true };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !swipeStartRef.current.active) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    swipeStartRef.current.active = false;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      if (dx < 0) {
        goToWeek(weekOffset + 1);
      } else {
        goToWeek(weekOffset - 1);
      }
    }
  };

  const handlePointerCancel = () => {
    swipeStartRef.current.active = false;
  };

  const handleAddWeekToShopping = async () => {
    if (weekEntries.length === 0 || addingWeekShopping) return;
    setAddingWeekShopping(true);
    try {
      const sources: Array<{ recipe: Recipe; targetServings: number }> = [];
      for (const entry of weekEntries) {
        const recipe = recipeMap.get(entry.recipeId);
        if (!recipe) continue;
        sources.push({
          recipe,
          targetServings: entry.servingsOverride ?? recipe.servings,
        });
      }
      if (sources.length === 0) return;

      const result = await addRecipesToShopping(sources);
      if (result.missingCount > 0 && result.inPantryCount > 0) {
        showToast(
          `${result.missingCount} manquant(s) · ${result.inPantryCount} en cuisine`
        );
      } else if (result.missingCount > 0) {
        showToast(
          result.missingCount === 1
            ? '1 ingrédient ajouté en attente'
            : `${result.missingCount} ingrédients ajoutés en attente`
        );
      } else if (result.inPantryCount > 0) {
        showToast(
          result.inPantryCount === 1
            ? '1 ingrédient déjà en cuisine'
            : `${result.inPantryCount} ingrédients déjà en cuisine`
        );
      } else {
        showToast('Tous les ingrédients sont déjà en attente');
      }
    } finally {
      setAddingWeekShopping(false);
    }
  };

  const openAddSheet = (day: WeekDayInfo) => {
    const existing = entriesByDate.get(day.iso) ?? [];
    const hasMidi = existing.some((e) => e.mealSlot === 'midi');
    const hasSoir = existing.some((e) => e.mealSlot === 'soir');
    setAddSlot(!hasMidi && hasSoir ? 'midi' : 'soir');
    setAddServings(null);
    setAddSearch('');
    setAddTagId(null);
    setAddSheetDay(day);
  };

  const handleSelectRecipeForDay = async (recipe: Recipe) => {
    if (!addSheetDay) return;
    await addMealPlan(
      addSheetDay.iso,
      recipe.id,
      addSlot,
      addServings ?? undefined
    );
    setAddSheetDay(null);
  };

  const openMoveSheet = (entry: MealPlanEntry) => {
    setMoveEntry(entry);
    setMoveWeekOffset(weekOffset);
    setMoveTargetDate(entry.plannedDate);
    setMoveTargetSlot(entry.mealSlot);
  };

  const handleConfirmMove = async () => {
    if (!moveEntry || !moveTargetDate) return;
    await moveMealPlan(moveEntry.id, moveTargetDate, moveTargetSlot);
    setMoveEntry(null);
  };

  // Filtered recipes for Add Recipe bottom sheet
  const filteredAddRecipes = useMemo(() => {
    const q = normalizeText(addSearch.trim());
    return recipes.filter((r) => {
      if (addTagId && !r.tagIds.includes(addTagId)) return false;
      if (!q) return true;
      if (normalizeText(r.title).includes(q)) return true;
      if (normalizeText(r.description).includes(q)) return true;
      return r.ingredients.some((ing) => normalizeText(ing.name).includes(q));
    });
  }, [recipes, addSearch, addTagId]);

  const moveWeekDays = useMemo(() => getWeekDays(moveWeekOffset), [moveWeekOffset]);
  const moveWeekIso = useMemo(
    () => getISOWeekInfo(moveWeekDays[0].date),
    [moveWeekDays]
  );
  const moveWeekRange = useMemo(
    () => formatWeekRange(moveWeekDays),
    [moveWeekDays]
  );

  const movingRecipe = moveEntry ? recipeMap.get(moveEntry.recipeId) : null;

  return (
    <div className="panel panel-calendar">
      {/* Week Header */}
      <div className="week-header">
        <div className="week-header-top">
          <button
            type="button"
            className="icon-btn week-nav-btn"
            onClick={() => goToWeek(weekOffset - 1)}
            disabled={weekOffset <= MIN_WEEK_OFFSET}
            aria-label="Semaine précédente"
          >
            <ChevronLeft size={20} />
          </button>

          <div className="week-header-center">
            <div className="week-title-row">
              <h2 className="week-title font-display">Semaine {isoInfo.week}</h2>
              {weekOffset < 0 && (
                <span className="week-status-badge week-status-badge--archive">
                  Archive
                </span>
              )}
              {weekOffset > 0 && (
                <span className="week-status-badge week-status-badge--future">
                  À venir
                </span>
              )}
            </div>
            <p className="week-range">{range}</p>
          </div>

          <button
            type="button"
            className="icon-btn week-nav-btn"
            onClick={() => goToWeek(weekOffset + 1)}
            disabled={weekOffset >= MAX_WEEK_OFFSET}
            aria-label="Semaine suivante"
          >
            <ChevronRight size={20} />
          </button>
        </div>

        <div className="week-header-meta">
          <div className="week-dots" role="tablist" aria-label="Navigation sur 7 semaines">
            {WEEK_OFFSETS.map((offset) => {
              const isActive = offset === weekOffset;
              const isCurrent = offset === 0;
              return (
                <button
                  key={offset}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={
                    offset === 0
                      ? 'Semaine en cours'
                      : offset < 0
                        ? `Il y a ${Math.abs(offset)} semaine${Math.abs(offset) > 1 ? 's' : ''}`
                        : `Dans ${offset} semaine${offset > 1 ? 's' : ''}`
                  }
                  className={`week-dot${isActive ? ' is-active' : ''}${isCurrent ? ' is-current' : ''}`}
                  onClick={() => goToWeek(offset)}
                />
              );
            })}
          </div>

          {weekOffset !== 0 ? (
            <button
              type="button"
              className="today-pill"
              onClick={() => goToWeek(0)}
            >
              Aujourd'hui
            </button>
          ) : (
            <span className="swipe-hint">Glissez pour changer de semaine</span>
          )}
        </div>
      </div>

      {/* Quick Action Bar */}
      <div className="week-action-bar">
        <div className="week-meal-count">
          <Calendar size={15} />
          <span>
            {weekEntries.length === 0
              ? 'Aucun repas prévu'
              : weekEntries.length === 1
                ? '1 repas prévu'
                : `${weekEntries.length} repas prévus`}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-soft-sage btn-sm"
          onClick={handleAddWeekToShopping}
          disabled={weekEntries.length === 0 || addingWeekShopping}
        >
          <ShoppingBag size={15} />
          <span>Courses de la semaine</span>
        </button>
      </div>

      {/* Swipeable 7-Day List */}
      <div
        key={slideKey}
        className={`week-days-list${
          slideDir === 'left'
            ? ' week-slide-left'
            : slideDir === 'right'
              ? ' week-slide-right'
              : ''
        }`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {days.map((day) => {
          const dayEntries = entriesByDate.get(day.iso) ?? [];
          return (
            <section
              key={day.iso}
              className={`day-card${day.isToday ? ' day-card--today' : ''}${
                day.isPast ? ' day-card--past' : ''
              }`}
            >
              <header className="day-card-header">
                <div className="day-card-title-group">
                  <span className="day-card-name">{day.dayName}</span>
                  <span className="day-card-date">
                    {day.dayNumber} {day.monthShort}
                  </span>
                  {day.isToday && (
                    <span className="day-today-badge">Aujourd'hui</span>
                  )}
                </div>
                <button
                  type="button"
                  className="icon-btn day-add-btn"
                  onClick={() => openAddSheet(day)}
                  aria-label={`Ajouter un repas le ${day.dayName} ${day.dayNumber} ${day.monthShort}`}
                >
                  <Plus size={18} />
                </button>
              </header>

              {dayEntries.length === 0 ? (
                <button
                  type="button"
                  className="day-empty-slot"
                  onClick={() => openAddSheet(day)}
                >
                  <Plus size={15} />
                  <span>Ajouter un repas</span>
                </button>
              ) : (
                <div className="day-meals-list">
                  {dayEntries.map((entry) => {
                    const recipe = recipeMap.get(entry.recipeId);
                    if (!recipe) return null;
                    const servings = entry.servingsOverride ?? recipe.servings;
                    return (
                      <div
                        key={entry.id}
                        className="meal-card"
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenRecipe(recipe, servings)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenRecipe(recipe, servings);
                          }
                        }}
                      >
                        <div
                          className="meal-card-emoji"
                          style={{ backgroundColor: recipe.accentColor || '#FCECE7' }}
                        >
                          <span aria-hidden="true">{recipe.emoji || '🍽️'}</span>
                        </div>

                        <div className="meal-card-body">
                          <div className="meal-card-top">
                            <span
                              className={`slot-badge slot-badge--${entry.mealSlot}`}
                            >
                              {entry.mealSlot === 'midi' ? (
                                <>
                                  <Sun size={11} />
                                  Midi
                                </>
                              ) : (
                                <>
                                  <Moon size={11} />
                                  Soir
                                </>
                              )}
                            </span>
                            <span className="servings-pill">
                              {servings} pers.
                            </span>
                          </div>
                          <h3 className="meal-card-title">{recipe.title}</h3>
                          {recipe.rating !== null && (
                            <div className="meal-card-rating">
                              <StarRating
                                value={recipe.rating}
                                size="sm"
                                readonly
                              />
                            </div>
                          )}
                        </div>

                        <div
                          className="meal-card-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle"
                            onClick={() => openMoveSheet(entry)}
                            aria-label={`Déplacer ${recipe.title}`}
                            title="Déplacer"
                          >
                            <ArrowRightLeft size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle icon-btn--danger"
                            onClick={() => removeMealPlan(entry.id)}
                            aria-label={`Retirer ${recipe.title}`}
                            title="Retirer"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Add Recipe to Day Bottom Sheet */}
      {addSheetDay && (
        <div
          className="sheet-backdrop"
          onClick={() => setAddSheetDay(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Ajouter un repas"
        >
          <div
            className="sheet-panel sheet-panel--tall"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <h2 className="sheet-title font-display">Ajouter un repas</h2>
                <p className="sheet-subtitle">
                  {addSheetDay.dayName} {addSheetDay.dayNumber}{' '}
                  {addSheetDay.monthShort}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAddSheetDay(null)}
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="sheet-controls-row">
              <div className="segmented-control" role="group" aria-label="Créneau">
                <button
                  type="button"
                  className={`segmented-btn${addSlot === 'midi' ? ' is-active' : ''}`}
                  onClick={() => setAddSlot('midi')}
                >
                  <Sun size={14} />
                  Midi
                </button>
                <button
                  type="button"
                  className={`segmented-btn${addSlot === 'soir' ? ' is-active' : ''}`}
                  onClick={() => setAddSlot('soir')}
                >
                  <Moon size={14} />
                  Soir
                </button>
              </div>

              <div className="servings-stepper" aria-label="Nombre de personnes">
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() =>
                    setAddServings((prev) =>
                      prev === null ? 3 : Math.max(1, prev - 1)
                    )
                  }
                  aria-label="Diminuer les portions"
                >
                  <Minus size={14} />
                </button>
                <span className="stepper-value">
                  {addServings === null ? 'Défaut' : `${addServings} pers.`}
                </span>
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() =>
                    setAddServings((prev) =>
                      prev === null ? 4 : Math.min(16, prev + 1)
                    )
                  }
                  aria-label="Augmenter les portions"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="sheet-search-wrap">
              <div className="search-field">
                <Search size={16} className="search-field-icon" />
                <input
                  type="text"
                  className="search-field-input"
                  placeholder="Rechercher une recette..."
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                />
                {addSearch && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setAddSearch('')}
                    aria-label="Effacer la recherche"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              {tags.length > 0 && (
                <div className="tag-strip tag-strip--compact">
                  <button
                    type="button"
                    className={`tag-chip${addTagId === null ? ' is-active' : ''}`}
                    onClick={() => setAddTagId(null)}
                  >
                    Tous
                  </button>
                  {tags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className={`tag-chip${addTagId === tag.id ? ' is-active' : ''}`}
                      onClick={() =>
                        setAddTagId((prev) => (prev === tag.id ? null : tag.id))
                      }
                    >
                      <span
                        className="tag-dot"
                        style={{ backgroundColor: tag.color }}
                      />
                      {tag.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="sheet-body sheet-recipe-picker">
              {filteredAddRecipes.length === 0 ? (
                <div className="empty-state empty-state--compact">
                  <div className="empty-state-icon">
                    <Utensils size={24} />
                  </div>
                  <p className="empty-state-title">Aucune recette trouvée</p>
                  <p className="empty-state-text">
                    Essayez un autre mot-clé ou ajoutez une nouvelle recette au
                    livre du foyer.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setAddSheetDay(null);
                      onRequestNewRecipe();
                    }}
                  >
                    <Plus size={16} />
                    Créer une recette
                  </button>
                </div>
              ) : (
                <>
                  <div className="picker-list">
                    {filteredAddRecipes.map((recipe) => {
                      const totalMin = recipe.prepTime + recipe.cookTime;
                      return (
                        <button
                          key={recipe.id}
                          type="button"
                          className="picker-recipe-row"
                          onClick={() => handleSelectRecipeForDay(recipe)}
                        >
                          <div
                            className="picker-recipe-emoji"
                            style={{
                              backgroundColor: recipe.accentColor || '#FCECE7',
                            }}
                          >
                            {recipe.emoji || '🍽️'}
                          </div>
                          <div className="picker-recipe-info">
                            <span className="picker-recipe-title">
                              {recipe.title}
                            </span>
                            <span className="picker-recipe-meta">
                              <Users size={12} />
                              {addServings ?? recipe.servings} pers.
                              {totalMin > 0 && (
                                <>
                                  {' · '}
                                  <Clock size={12} />
                                  {totalMin} min
                                </>
                              )}
                            </span>
                          </div>
                          <span className="picker-recipe-plus" aria-hidden="true">
                            <Plus size={18} />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="picker-footer-action">
                    <button
                      type="button"
                      className="btn btn-secondary btn-block"
                      onClick={() => {
                        setAddSheetDay(null);
                        onRequestNewRecipe();
                      }}
                    >
                      <Plus size={16} />
                      Créer une nouvelle recette
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Move Recipe Bottom Sheet */}
      {moveEntry && (
        <div
          className="sheet-backdrop"
          onClick={() => setMoveEntry(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Déplacer le repas"
        >
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <h2 className="sheet-title font-display">Déplacer le repas</h2>
                {movingRecipe && (
                  <p className="sheet-subtitle">
                    {movingRecipe.emoji} {movingRecipe.title}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMoveEntry(null)}
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="sheet-body move-sheet-body">
              {/* Week picker */}
              <div className="move-week-bar">
                <button
                  type="button"
                  className="icon-btn"
                  disabled={moveWeekOffset <= MIN_WEEK_OFFSET}
                  onClick={() =>
                    setMoveWeekOffset((w) => Math.max(MIN_WEEK_OFFSET, w - 1))
                  }
                  aria-label="Semaine précédente"
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="move-week-label">
                  <strong>Semaine {moveWeekIso.week}</strong>
                  <span>{moveWeekRange}</span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={moveWeekOffset >= MAX_WEEK_OFFSET}
                  onClick={() =>
                    setMoveWeekOffset((w) => Math.min(MAX_WEEK_OFFSET, w + 1))
                  }
                  aria-label="Semaine suivante"
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              {/* 7-day grid */}
              <div className="move-day-grid">
                {moveWeekDays.map((day) => {
                  const isSelected = moveTargetDate === day.iso;
                  return (
                    <button
                      key={day.iso}
                      type="button"
                      className={`move-day-cell${isSelected ? ' is-selected' : ''}${
                        day.isToday ? ' is-today' : ''
                      }`}
                      onClick={() => setMoveTargetDate(day.iso)}
                    >
                      <span className="move-day-short">{day.dayShort}</span>
                      <span className="move-day-num">{day.dayNumber}</span>
                    </button>
                  );
                })}
              </div>

              {/* Slot picker */}
              <div className="move-slot-section">
                <span className="field-label">Moment du repas</span>
                <div className="segmented-control segmented-control--full">
                  <button
                    type="button"
                    className={`segmented-btn${moveTargetSlot === 'midi' ? ' is-active' : ''}`}
                    onClick={() => setMoveTargetSlot('midi')}
                  >
                    <Sun size={15} />
                    Midi
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn${moveTargetSlot === 'soir' ? ' is-active' : ''}`}
                    onClick={() => setMoveTargetSlot('soir')}
                  >
                    <Moon size={15} />
                    Soir
                  </button>
                </div>
              </div>
            </div>

            <div className="sheet-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setMoveEntry(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmMove}
                disabled={!moveTargetDate}
              >
                Déplacer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
