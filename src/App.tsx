import { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  Moon,
  Plus,
  ShoppingBasket,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './lib/store';
import { CalendarPanel } from './panels/CalendarPanel';
import { CookbookPanel } from './panels/CookbookPanel';
import { ShoppingPanel } from './panels/ShoppingPanel';
import { RecipeDetailSheet } from './components/RecipeDetailSheet';
import { RecipeEditorSheet } from './components/RecipeEditorSheet';
import { AuthScreen } from './components/AuthScreen';
import { HouseholdSheet } from './components/HouseholdSheet';
import { InstallAppModal } from './components/InstallAppModal';
import { usePwaInstall } from './hooks/usePwaInstall';
import type { MealSlot, Recipe } from './types';
import {
  formatWeekRange,
  getISOWeekInfo,
  getWeekDays,
  MAX_WEEK_OFFSET,
  MIN_WEEK_OFFSET,
} from './utils/dates';

interface PlanModalState {
  recipe: Recipe;
  servings: number;
}

function PlanRecipeSheet({
  planState,
  onClose,
}: {
  planState: PlanModalState | null;
  onClose: () => void;
}) {
  const { addMealPlan, showToast } = useApp();
  const [weekOffset, setWeekOffset] = useState(0);
  const [slot, setSlot] = useState<MealSlot>('soir');
  const [servings, setServings] = useState(planState?.servings ?? 2);

  const days = useMemo(() => getWeekDays(weekOffset), [weekOffset]);
  const isoInfo = useMemo(() => getISOWeekInfo(days[0].date), [days]);
  const rangeLabel = useMemo(() => formatWeekRange(days), [days]);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const today = getWeekDays(0).find((d) => d.isToday);
    return today ? today.iso : getWeekDays(0)[0].iso;
  });

  if (!planState) return null;

  const handleWeekChange = (nextOffset: number) => {
    const clamped = Math.max(MIN_WEEK_OFFSET, Math.min(MAX_WEEK_OFFSET, nextOffset));
    setWeekOffset(clamped);
    const nextDays = getWeekDays(clamped);
    const todayInWeek = nextDays.find((d) => d.isToday);
    setSelectedDate(todayInWeek ? todayInWeek.iso : nextDays[0].iso);
  };

  const handleConfirm = async () => {
    await addMealPlan(selectedDate, planState.recipe.id, slot, servings);
    const targetDay = days.find((d) => d.iso === selectedDate);
    showToast(
      `${planState.recipe.title} ajouté (${targetDay?.dayShort ?? ''} ${slot})`
    );
    onClose();
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Planifier cette recette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel">
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div>
            <h2 className="sheet-title">Planifier au menu</h2>
            <p className="sheet-subtitle">
              {planState.recipe.emoji} {planState.recipe.title}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fermer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="sheet-body">
          <div className="move-week-bar">
            <button
              type="button"
              className="icon-btn"
              disabled={weekOffset <= MIN_WEEK_OFFSET}
              onClick={() => handleWeekChange(weekOffset - 1)}
              aria-label="Semaine précédente"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="move-week-label">
              <strong>Semaine {isoInfo.week}</strong>
              <span>{rangeLabel}</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              disabled={weekOffset >= MAX_WEEK_OFFSET}
              onClick={() => handleWeekChange(weekOffset + 1)}
              aria-label="Semaine suivante"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="move-day-grid">
            {days.map((d) => (
              <button
                key={d.iso}
                type="button"
                className={`move-day-cell${selectedDate === d.iso ? ' is-selected' : ''}${
                  d.isToday ? ' is-today' : ''
                }`}
                onClick={() => setSelectedDate(d.iso)}
              >
                <span className="move-day-short">{d.dayShort}</span>
                <span className="move-day-num">{d.dayNumber}</span>
              </button>
            ))}
          </div>

          <div className="picker-controls">
            <div className="segmented-control" role="group" aria-label="Créneau">
              <button
                type="button"
                className={`segmented-btn${slot === 'midi' ? ' is-active' : ''}`}
                onClick={() => setSlot('midi')}
              >
                <Sun size={15} />
                Midi
              </button>
              <button
                type="button"
                className={`segmented-btn${slot === 'soir' ? ' is-active' : ''}`}
                onClick={() => setSlot('soir')}
              >
                <Moon size={15} />
                Soir
              </button>
            </div>

            <div className="servings-stepper">
              <button
                type="button"
                className="stepper-btn"
                onClick={() => setServings((s) => Math.max(1, s - 1))}
                aria-label="Moins de personnes"
              >
                <Minus size={14} />
              </button>
              <span className="stepper-value">{servings} pers.</span>
              <button
                type="button"
                className="stepper-btn"
                onClick={() => setServings((s) => Math.min(24, s + 1))}
                aria-label="Plus de personnes"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="sheet-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn-primary" onClick={handleConfirm}>
            Ajouter au menu
          </button>
        </div>
      </div>
    </div>
  );
}

function AppShell() {
  const {
    isSupabaseMode,
    loading,
    user,
    activeTab,
    setActiveTab,
    activeHousehold,
    recipes,
    shoppingItems,
    toast,
    dismissToast,
  } = useApp();

  const [detailState, setDetailState] = useState<{
    recipeId: string;
    initialServings?: number;
  } | null>(null);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    recipe: Recipe | null;
  }>({ open: false, recipe: null });
  const [householdOpen, setHouseholdOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [planState, setPlanState] = useState<PlanModalState | null>(null);

  const {
    platform: installPlatform,
    isStandalone,
    canNativeInstall,
    bannerDismissed,
    promptNativeInstall,
    dismissBanner,
  } = usePwaInstall();

  const handleOpenInstall = async () => {
    if (canNativeInstall) {
      const outcome = await promptNativeInstall();
      if (outcome === 'accepted') {
        return;
      }
    }
    setInstallModalOpen(true);
  };

  const activeDetailRecipe = useMemo(() => {
    if (!detailState) return null;
    return recipes.find((r) => r.id === detailState.recipeId) ?? null;
  }, [detailState, recipes]);

  const uncheckedShoppingCount = useMemo(
    () =>
      shoppingItems.filter(
        (item) => !item.checked && !item.archivedAt && item.inCart
      ).length,
    [shoppingItems]
  );

  // Live Supabase Auth gate when Supabase env vars are configured and no user is logged in
  if (isSupabaseMode && !loading && !user) {
    return <AuthScreen />;
  }

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <header className="app-header">
          <div className="app-brand">
            <div className="app-brand-mark" aria-hidden="true">
              🍲
            </div>
            <div>
              <h1 className="app-brand-title">En Couisine</h1>
              <p className="app-brand-sub">Menus &amp; recettes</p>
            </div>
          </div>

          <div className="app-header-actions">
            {!isStandalone && (
              <button
                type="button"
                className="icon-btn header-install-btn"
                onClick={() => void handleOpenInstall()}
                aria-label="Ajouter à l'écran d'accueil"
                title="Ajouter à l'écran d'accueil"
              >
                <Download size={17} />
              </button>
            )}

            <button
              type="button"
              id="open-household-btn"
              className="household-pill"
              onClick={() => setHouseholdOpen(true)}
              aria-label="Gérer le foyer et le compte"
            >
              <span className="household-pill-dot" aria-hidden="true" />
              <span className="household-pill-name">
                {activeHousehold?.name ?? 'Mon foyer'}
              </span>
              <Users size={15} />
            </button>
          </div>
        </header>

        {!isStandalone && !bannerDismissed && (
          <div className="install-banner" role="region" aria-label="Installer l'application">
            <button
              type="button"
              className="install-banner-main"
              onClick={() => void handleOpenInstall()}
            >
              <Download size={16} className="install-banner-icon" />
              <span className="install-banner-copy">
                <strong>Ajouter En Couisine à l'écran d'accueil</strong>
                <span>Accès rapide en plein écran ({installPlatform === 'ios' ? 'iOS' : 'Android'})</span>
              </span>
            </button>
            <button
              type="button"
              className="icon-btn icon-btn--subtle install-banner-close"
              onClick={dismissBanner}
              aria-label="Masquer la suggestion d'installation"
            >
              <X size={15} />
            </button>
          </div>
        )}

        <main className="app-main">
          {activeTab === 'calendar' && (
            <CalendarPanel
              onOpenRecipe={(recipe, servings) =>
                setDetailState({ recipeId: recipe.id, initialServings: servings })
              }
              onRequestNewRecipe={() =>
                setEditorState({ open: true, recipe: null })
              }
            />
          )}

          {activeTab === 'recipes' && (
            <CookbookPanel
              onOpenRecipe={(recipe) =>
                setDetailState({ recipeId: recipe.id })
              }
              onCreateRecipe={() =>
                setEditorState({ open: true, recipe: null })
              }
              onPlanRecipe={(recipe) =>
                setPlanState({ recipe, servings: recipe.servings })
              }
            />
          )}

          {activeTab === 'shopping' && <ShoppingPanel />}
        </main>

        <nav className="app-nav" aria-label="Navigation principale">
          <button
            type="button"
            id="nav-calendar"
            className={`app-nav-btn ${activeTab === 'calendar' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('calendar')}
          >
            <CalendarDays size={21} />
            <span>Calendrier</span>
          </button>

          <button
            type="button"
            id="nav-recipes"
            className={`app-nav-btn ${activeTab === 'recipes' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('recipes')}
          >
            <BookOpen size={21} />
            <span>Recettes</span>
          </button>

          <button
            type="button"
            id="nav-shopping"
            className={`app-nav-btn ${activeTab === 'shopping' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('shopping')}
          >
            <ShoppingBasket size={21} />
            <span>Produits</span>
            {uncheckedShoppingCount > 0 && (
              <span className="nav-badge" aria-label={`${uncheckedShoppingCount} articles`}>
                {uncheckedShoppingCount}
              </span>
            )}
          </button>
        </nav>

        <RecipeDetailSheet
          recipe={activeDetailRecipe}
          initialServings={detailState?.initialServings}
          onClose={() => setDetailState(null)}
          onEdit={(recipe) => {
            setDetailState(null);
            setEditorState({ open: true, recipe });
          }}
          onPlan={(recipe, servings) => {
            setDetailState(null);
            setPlanState({ recipe, servings });
          }}
        />

        <RecipeEditorSheet
          open={editorState.open}
          recipe={editorState.recipe}
          onClose={() => setEditorState({ open: false, recipe: null })}
          onSaved={(saved) => {
            setEditorState({ open: false, recipe: null });
            setDetailState({ recipeId: saved.id });
          }}
        />

        <HouseholdSheet
          open={householdOpen}
          onClose={() => setHouseholdOpen(false)}
          isStandalone={isStandalone}
          onOpenInstall={() => {
            setHouseholdOpen(false);
            void handleOpenInstall();
          }}
        />

        <InstallAppModal
          open={installModalOpen}
          platform={installPlatform}
          canNativeInstall={canNativeInstall}
          onNativeInstall={async () => {
            const outcome = await promptNativeInstall();
            if (outcome === 'accepted') {
              setInstallModalOpen(false);
            }
          }}
          onClose={() => setInstallModalOpen(false)}
        />

        {planState && (
          <PlanRecipeSheet
            key={`${planState.recipe.id}-${planState.servings}`}
            planState={planState}
            onClose={() => setPlanState(null)}
          />
        )}

        {toast && (
          <div className="toast" role="status" aria-live="polite">
            <span>{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                className="toast-undo"
                onClick={() => {
                  toast.undo?.();
                  dismissToast();
                }}
              >
                Annuler
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
