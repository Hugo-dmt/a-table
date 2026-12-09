import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  History,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import {
  SUGGESTED_PANTRY_STAPLES,
  compareKey,
  formatFrenchQuantity,
  inferShoppingCategory,
} from '../lib/ingredients';
import type { PantryItem, PantryStatus, ShoppingItem } from '../types';

const CATEGORY_ORDER = [
  'Fruits & légumes',
  'Viandes & poissons',
  'Crèmerie & œufs',
  'Boulangerie',
  'Pâtes, riz & céréales',
  'Épicerie salée',
  'Épices & condiments',
  'Autres',
];

const PANTRY_STATUS_ORDER: Record<PantryStatus, number> = {
  dispo: 0,
  bientot_fini: 1,
  fini: 2,
};

const PANTRY_STATUS_LABELS: Record<PantryStatus, string> = {
  dispo: 'Dispo',
  bientot_fini: 'Bientôt fini',
  fini: 'Fini',
};

const NEXT_PANTRY_STATUS: Record<PantryStatus, PantryStatus> = {
  dispo: 'bientot_fini',
  bientot_fini: 'fini',
  fini: 'dispo',
};

const COMMON_PANTRY_UNITS = [
  'g',
  'kg',
  'ml',
  'cl',
  'L',
  'pièces',
  'boîtes',
  'sachets',
  'pots',
];

function formatShortFrenchDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function cleanDisplayQuantity(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .split('·')
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.length > 0 &&
        !part.toLowerCase().includes('bientôt fini en cuisine') &&
        !part.toLowerCase().includes('présumé en cuisine')
    )
    .join(' · ');
}

function getNeededLabel(item: ShoppingItem): string {
  const fromNumeric = formatFrenchQuantity(
    item.neededQuantity ?? null,
    item.neededUnit ?? null
  );
  if (fromNumeric) return fromNumeric;
  const cleaned = cleanDisplayQuantity(item.quantity);
  return cleaned || 'au goût';
}

function getStockLabel(pantry: PantryItem | undefined): string | null {
  if (!pantry) return null;
  if (pantry.quantityLabel && pantry.quantityLabel.trim()) {
    return pantry.quantityLabel.trim();
  }
  const formatted = formatFrenchQuantity(pantry.quantity, pantry.unit);
  return formatted || null;
}

function getItemSources(item: ShoppingItem): string[] {
  if (item.sources && item.sources.length > 0) return item.sources;
  if (item.source && item.source.trim()) return [item.source.trim()];
  return [];
}

interface PantryFormState {
  editingId: string | null;
  name: string;
  quantityStr: string;
  unit: string;
  quantityLabel: string;
  status: PantryStatus;
  isStaple: boolean;
}

const EMPTY_PANTRY_FORM: PantryFormState = {
  editingId: null,
  name: '',
  quantityStr: '',
  unit: 'g',
  quantityLabel: '',
  status: 'dispo',
  isStaple: false,
};

export const ShoppingPanel: React.FC = () => {
  const {
    shoppingItems,
    shoppingHistory,
    pantryItems,
    addShoppingItem,
    toggleShoppingItem,
    deleteShoppingItem,
    clearCheckedShoppingItems,
    moveShoppingItemToBuy,
    markShoppingItemOutOfStock,
    markShoppingItemRunningLow,
    confirmShoppingItemInPantry,
    upsertPantryItem,
    updatePantryItem,
    deletePantryItem,
    confirmPantryItem,
    confirmSuggestedStaples,
  } = useApp();

  const [subView, setSubView] = useState<'achats' | 'couisine'>('achats');

  // Achats quick-add state
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [focused, setFocused] = useState(false);
  const [pantrySublistOpen, setPantrySublistOpen] = useState(true);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Ma couisine state
  const [pantrySearch, setPantrySearch] = useState('');
  const [showPantryForm, setShowPantryForm] = useState(false);
  const [pantryForm, setPantryForm] =
    useState<PantryFormState>(EMPTY_PANTRY_FORM);
  const [savingPantry, setSavingPantry] = useState(false);
  const [selectedStaples, setSelectedStaples] = useState<string[]>([]);
  const [confirmingStaples, setConfirmingStaples] = useState(false);

  // Pantry lookup map
  const pantryById = useMemo(() => {
    const map = new Map<string, PantryItem>();
    for (const p of pantryItems) {
      map.set(p.id, p);
    }
    return map;
  }, [pantryItems]);

  const pantryDispoCount = useMemo(
    () => pantryItems.filter((p) => p.status === 'dispo').length,
    [pantryItems]
  );

  // Shopping item partitions (ignore archived)
  const activeShoppingItems = useMemo(
    () => shoppingItems.filter((item) => !item.archivedAt),
    [shoppingItems]
  );

  const toBuyItems = useMemo(
    () =>
      activeShoppingItems.filter(
        (item) => item.availability === 'a_acheter' && !item.checked
      ),
    [activeShoppingItems]
  );

  const inPantryShoppingItems = useMemo(
    () =>
      activeShoppingItems
        .filter(
          (item) => item.availability === 'deja_en_cuisine' && !item.checked
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [activeShoppingItems]
  );

  const checkedItems = useMemo(
    () => activeShoppingItems.filter((item) => item.checked),
    [activeShoppingItems]
  );

  // Group "À acheter" by category, then sort alphabetically (fr)
  const groupedToBuy = useMemo(() => {
    const groups = new Map<string, ShoppingItem[]>();
    for (const item of toBuyItems) {
      const cat =
        item.category && item.category.trim()
          ? item.category.trim()
          : inferShoppingCategory(item.canonicalName || item.name);
      const list = groups.get(cat);
      if (list) {
        list.push(item);
      } else {
        groups.set(cat, [item]);
      }
    }

    const entries = Array.from(groups.entries()).map(([category, items]) => ({
      category,
      items: items.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    }));

    entries.sort((a, b) => {
      const idxA = CATEGORY_ORDER.indexOf(a.category);
      const idxB = CATEGORY_ORDER.indexOf(b.category);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.category.localeCompare(b.category, 'fr');
    });

    return entries;
  }, [toBuyItems]);

  // Autocomplete sets
  const toBuyNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of toBuyItems) {
      set.add(compareKey(item.name));
    }
    return set;
  }, [toBuyItems]);

  const checkedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of checkedItems) {
      set.add(compareKey(item.name));
    }
    return set;
  }, [checkedItems]);

  const suggestions = useMemo(() => {
    const q = compareKey(name);
    return shoppingHistory
      .filter((h) => {
        const norm = compareKey(h.name);
        if (!norm) return false;
        if (toBuyNameSet.has(norm)) return false;
        if (q && !norm.includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.useCount !== a.useCount) return b.useCount - a.useCount;
        return b.lastUsedAt.localeCompare(a.lastUsedAt);
      })
      .slice(0, 6);
  }, [shoppingHistory, name, toBuyNameSet]);

  // Filtered & sorted pantry items for "Ma couisine"
  const filteredPantryItems = useMemo(() => {
    const q = compareKey(pantrySearch);
    return pantryItems
      .filter((item) => {
        if (!q) return true;
        if (compareKey(item.name).includes(q)) return true;
        if (item.quantityLabel && compareKey(item.quantityLabel).includes(q)) {
          return true;
        }
        return false;
      })
      .sort((a, b) => {
        const orderDiff =
          PANTRY_STATUS_ORDER[a.status] - PANTRY_STATUS_ORDER[b.status];
        if (orderDiff !== 0) return orderDiff;
        return a.name.localeCompare(b.name, 'fr');
      });
  }, [pantryItems, pantrySearch]);

  // Suggested staples not yet in pantry
  const remainingSuggestedStaples = useMemo(() => {
    const existingKeys = new Set(pantryItems.map((p) => compareKey(p.name)));
    return SUGGESTED_PANTRY_STAPLES.filter(
      (staple) => !existingKeys.has(compareKey(staple))
    );
  }, [pantryItems]);

  const handleSubmitShopping = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    await addShoppingItem(trimmed, quantity.trim());
    setName('');
    setQuantity('');
    nameInputRef.current?.focus();
  };

  const handlePickSuggestion = async (suggestionName: string) => {
    await addShoppingItem(suggestionName, quantity.trim());
    setName('');
    setQuantity('');
    setFocused(false);
  };

  const openNewPantryForm = () => {
    setPantryForm(EMPTY_PANTRY_FORM);
    setShowPantryForm(true);
  };

  const openEditPantryForm = (item: PantryItem) => {
    setPantryForm({
      editingId: item.id,
      name: item.name,
      quantityStr: item.quantity === null ? '' : String(item.quantity),
      unit: item.unit ?? 'g',
      quantityLabel: item.quantityLabel ?? '',
      status: item.status,
      isStaple: item.isStaple,
    });
    setShowPantryForm(true);
  };

  const handleSavePantryForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = pantryForm.name.trim();
    if (!cleanName || savingPantry) return;

    setSavingPantry(true);
    try {
      const normalizedQty = pantryForm.quantityStr.trim().replace(',', '.');
      const parsedNum =
        normalizedQty === '' ? null : Number.parseFloat(normalizedQty);
      const validQty =
        parsedNum !== null && Number.isFinite(parsedNum) ? parsedNum : null;
      const cleanUnit = validQty !== null ? pantryForm.unit.trim() || null : null;
      const cleanLabel = pantryForm.quantityLabel.trim() || null;

      if (pantryForm.editingId) {
        await updatePantryItem(pantryForm.editingId, {
          name: cleanName,
          quantity: validQty,
          unit: cleanUnit,
          quantityLabel: cleanLabel,
          status: pantryForm.status,
          isStaple: pantryForm.isStaple,
          lastConfirmedAt: new Date().toISOString(),
        });
      } else {
        await upsertPantryItem({
          name: cleanName,
          quantity: validQty,
          unit: cleanUnit,
          quantityLabel: cleanLabel,
          status: pantryForm.status,
          isStaple: pantryForm.isStaple,
        });
      }

      setPantryForm(EMPTY_PANTRY_FORM);
      setShowPantryForm(false);
    } finally {
      setSavingPantry(false);
    }
  };

  const handleCyclePantryStatus = async (item: PantryItem) => {
    const nextStatus = NEXT_PANTRY_STATUS[item.status];
    await updatePantryItem(item.id, {
      status: nextStatus,
      lastConfirmedAt: new Date().toISOString(),
    });
  };

  const toggleSuggestedStaple = (staple: string) => {
    setSelectedStaples((prev) =>
      prev.includes(staple)
        ? prev.filter((s) => s !== staple)
        : [...prev, staple]
    );
  };

  const handleConfirmSelectedStaples = async () => {
    if (selectedStaples.length === 0 || confirmingStaples) return;
    setConfirmingStaples(true);
    try {
      await confirmSuggestedStaples(selectedStaples);
      setSelectedStaples([]);
    } finally {
      setConfirmingStaples(false);
    }
  };

  const showDropdown = focused && suggestions.length > 0;
  const hasAnyShoppingItems =
    toBuyItems.length > 0 ||
    inPantryShoppingItems.length > 0 ||
    checkedItems.length > 0;

  return (
    <div className="panel panel-shopping">
      {/* 2-pill Segmented Header: Achats | Ma couisine */}
      <div
        className="shopping-segmented-header"
        role="tablist"
        aria-label="Vue des courses et de la cuisine"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'achats'}
          className={`shopping-seg-pill${subView === 'achats' ? ' is-active' : ''}`}
          onClick={() => setSubView('achats')}
        >
          <ShoppingBasket size={16} />
          <span>Achats</span>
          <span className="shopping-seg-badge">{toBuyItems.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subView === 'couisine'}
          className={`shopping-seg-pill${subView === 'couisine' ? ' is-active' : ''}`}
          onClick={() => setSubView('couisine')}
        >
          <ChefHat size={16} />
          <span>Ma couisine</span>
          <span className="shopping-seg-badge">{pantryDispoCount}</span>
        </button>
      </div>

      {/* ================================================================
          SUB-VIEW 1: ACHATS
          ================================================================ */}
      {subView === 'achats' ? (
        <>
          {/* Quick-add form with Live Autocomplete */}
          <div className="shopping-add-wrap">
            <form className="shopping-form" onSubmit={handleSubmitShopping}>
              <input
                ref={nameInputRef}
                type="text"
                className="shopping-name-input"
                placeholder="Ajouter un article..."
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                autoComplete="off"
                aria-label="Nom de l'article"
              />
              <input
                type="text"
                className="shopping-qty-input"
                placeholder="Qté"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                autoComplete="off"
                aria-label="Quantité"
              />
              <button
                type="submit"
                className="shopping-submit-btn"
                disabled={!name.trim()}
                aria-label="Ajouter à la liste"
              >
                <Plus size={20} />
              </button>
            </form>

            {showDropdown && (
              <div
                className="autocomplete-dropdown"
                role="listbox"
                aria-label="Suggestions d'articles"
              >
                {suggestions.map((item) => {
                  const norm = compareKey(item.name);
                  const inBasket = checkedNameSet.has(norm);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      className="autocomplete-item"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void handlePickSuggestion(item.name);
                      }}
                    >
                      <span className="autocomplete-item-left">
                        <History size={15} className="autocomplete-icon" />
                        <span className="autocomplete-name">{item.name}</span>
                      </span>
                      <span className="autocomplete-meta">
                        {inBasket ? 'Déjà ajouté' : `${item.useCount}×`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!hasAnyShoppingItems ? (
            <div className="empty-state">
              <div className="empty-state-icon empty-state-icon--sage">
                <ShoppingBasket size={30} />
              </div>
              <h3 className="empty-state-title font-display">
                Votre panier est vide
              </h3>
              <p className="empty-state-text">
                Ajoutez vos produits ci-dessus ou importez automatiquement les
                ingrédients de vos menus de la semaine.
              </p>
            </div>
          ) : (
            <div className="shopping-sections">
              {/* Section principale « À acheter » */}
              <section className="shopping-section">
                <div className="shopping-section-header">
                  <h2 className="shopping-section-title">
                    À acheter · <span>{toBuyItems.length}</span>
                  </h2>
                </div>

                {toBuyItems.length === 0 ? (
                  <div className="shopping-all-done">
                    <Sparkles size={16} />
                    <span>Tout est dans le panier !</span>
                  </div>
                ) : (
                  <div className="shopping-categories">
                    {groupedToBuy.map((group) => (
                      <div
                        key={group.category}
                        className="shopping-category-group"
                      >
                        <h3 className="shopping-category-header">
                          <span>{group.category}</span>
                          <span className="shopping-category-count">
                            {group.items.length}
                          </span>
                        </h3>

                        <ul className="shopping-list">
                          {group.items.map((item) => {
                            const linkedPantry = item.pantryItemId
                              ? pantryById.get(item.pantryItemId)
                              : undefined;
                            const isRunningLow =
                              Boolean(
                                item.quantity
                                  ?.toLowerCase()
                                  .includes('bientôt fini')
                              ) || linkedPantry?.status === 'bientot_fini';
                            const displayQty = cleanDisplayQuantity(
                              item.quantity
                            );
                            const prepNotes = item.prepNotes ?? [];
                            const sources = getItemSources(item);

                            return (
                              <li
                                key={item.id}
                                className="shopping-row shopping-row--rich"
                              >
                                <button
                                  type="button"
                                  className="shopping-row-main shopping-row-main--rich"
                                  onClick={() => void toggleShoppingItem(item.id)}
                                  aria-label={`Cocher ${item.name}`}
                                >
                                  <span
                                    className="shopping-checkbox"
                                    aria-hidden="true"
                                  />
                                  <div className="shopping-item-content">
                                    <div className="shopping-item-top">
                                      <span className="shopping-item-name">
                                        {item.name}
                                      </span>
                                      {displayQty && (
                                        <span className="shopping-qty-pill">
                                          {displayQty}
                                        </span>
                                      )}
                                    </div>

                                    {(prepNotes.length > 0 ||
                                      isRunningLow ||
                                      item.forcedToBuy) && (
                                      <div className="shopping-item-tags">
                                        {prepNotes.map((note) => (
                                          <span
                                            key={note}
                                            className="shopping-prep-chip"
                                          >
                                            {note}
                                          </span>
                                        ))}
                                        {isRunningLow && (
                                          <span className="shopping-notice-badge shopping-notice-badge--warn">
                                            <AlertTriangle size={11} />
                                            Bientôt fini en cuisine
                                          </span>
                                        )}
                                        {item.forcedToBuy && (
                                          <span className="shopping-notice-badge shopping-notice-badge--manual">
                                            Ajouté manuellement
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {sources.length > 0 && (
                                      <p className="shopping-item-sources">
                                        Pour : {sources.join(', ')}
                                      </p>
                                    )}
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn--subtle shopping-delete-btn"
                                  onClick={() => void deleteShoppingItem(item.id)}
                                  aria-label={`Supprimer ${item.name}`}
                                >
                                  <X size={16} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Sous-liste « Déjà en cuisine » */}
              {inPantryShoppingItems.length > 0 && (
                <section className="pantry-sublist">
                  <button
                    type="button"
                    className="pantry-sublist-header"
                    onClick={() => setPantrySublistOpen((v) => !v)}
                    aria-expanded={pantrySublistOpen}
                  >
                    <span className="pantry-sublist-title">
                      <ChefHat size={15} />
                      <span>Déjà en cuisine</span>
                      <span className="pantry-sublist-count">
                        {inPantryShoppingItems.length}
                      </span>
                    </span>
                    {pantrySublistOpen ? (
                      <ChevronUp size={17} />
                    ) : (
                      <ChevronDown size={17} />
                    )}
                  </button>

                  {pantrySublistOpen && (
                    <ul className="pantry-sublist-items">
                      {inPantryShoppingItems.map((item) => {
                        const linkedPantry = item.pantryItemId
                          ? pantryById.get(item.pantryItemId)
                          : undefined;
                        const neededLabel = getNeededLabel(item);
                        const stockLabel = getStockLabel(linkedPantry);
                        const sources = getItemSources(item);
                        const confirmedDate = formatShortFrenchDate(
                          linkedPantry?.lastConfirmedAt
                        );
                        const isAssumedOnly = !item.pantryItemId;

                        return (
                          <li key={item.id} className="pantry-sublist-card">
                            <div className="pantry-sublist-card-top">
                              <div className="pantry-sublist-card-info">
                                <span className="pantry-sublist-name">
                                  {item.name}
                                </span>
                                <div className="pantry-sublist-meta">
                                  <span className="pantry-meta-pill">
                                    Besoin : {neededLabel}
                                  </span>
                                  {stockLabel && (
                                    <span className="pantry-meta-pill pantry-meta-pill--stock">
                                      En stock : {stockLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="icon-btn icon-btn--subtle"
                                onClick={() => void deleteShoppingItem(item.id)}
                                aria-label={`Retirer ${item.name}`}
                              >
                                <X size={15} />
                              </button>
                            </div>

                            {sources.length > 0 && (
                              <p className="shopping-item-sources">
                                Pour : {sources.join(', ')}
                              </p>
                            )}

                            <div className="pantry-sublist-status-line">
                              {isAssumedOnly ? (
                                <span className="shopping-notice-badge shopping-notice-badge--warn">
                                  <AlertTriangle size={11} />
                                  Présumé en cuisine, à confirmer
                                </span>
                              ) : confirmedDate ? (
                                <span className="pantry-confirmed-caption">
                                  <CheckCircle2 size={12} />
                                  Confirmé le {confirmedDate}
                                </span>
                              ) : (
                                <span className="pantry-confirmed-caption">
                                  <CheckCircle2 size={12} />
                                  Dans Ma couisine
                                </span>
                              )}
                            </div>

                            <div className="pantry-actions">
                              <button
                                type="button"
                                className="pantry-action-btn pantry-action-btn--accent"
                                onClick={() =>
                                  void moveShoppingItemToBuy(item.id)
                                }
                              >
                                Ajouter aux achats
                              </button>
                              <button
                                type="button"
                                className="pantry-action-btn pantry-action-btn--danger"
                                onClick={() =>
                                  void markShoppingItemOutOfStock(item.id)
                                }
                              >
                                Il n&apos;y en a plus
                              </button>
                              <button
                                type="button"
                                className="pantry-action-btn pantry-action-btn--warn"
                                onClick={() =>
                                  void markShoppingItemRunningLow(item.id)
                                }
                              >
                                Bientôt fini
                              </button>
                              <button
                                type="button"
                                className="pantry-action-btn pantry-action-btn--sage"
                                onClick={() =>
                                  void confirmShoppingItemInPantry(item.id)
                                }
                              >
                                C&apos;est bon, j&apos;en ai
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}

              {/* Section « Dans le panier » */}
              {checkedItems.length > 0 && (
                <section className="shopping-section shopping-section--done">
                  <div className="shopping-section-header">
                    <h2 className="shopping-section-title">
                      Dans le panier · <span>{checkedItems.length}</span>
                    </h2>
                    <button
                      type="button"
                      className="btn-text-danger"
                      onClick={() => void clearCheckedShoppingItems()}
                    >
                      <Trash2 size={14} />
                      <span>Tout vider</span>
                    </button>
                  </div>

                  <ul className="shopping-list">
                    {checkedItems.map((item) => {
                      const displayQty = cleanDisplayQuantity(item.quantity);
                      return (
                        <li
                          key={item.id}
                          className="shopping-row shopping-row--checked"
                        >
                          <button
                            type="button"
                            className="shopping-row-main"
                            onClick={() => void toggleShoppingItem(item.id)}
                            aria-label={`Décocher ${item.name}`}
                          >
                            <span
                              className="shopping-checkbox shopping-checkbox--checked"
                              aria-hidden="true"
                            >
                              <Check size={13} strokeWidth={3} />
                            </span>
                            <span className="shopping-item-name">
                              {item.name}
                            </span>
                            {displayQty && (
                              <span className="shopping-qty-pill">
                                {displayQty}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle shopping-delete-btn"
                            onClick={() => void deleteShoppingItem(item.id)}
                            aria-label={`Supprimer ${item.name}`}
                          >
                            <X size={16} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          )}
        </>
      ) : (
        /* ================================================================
           SUB-VIEW 2: MA COUISINE
           ================================================================ */
        <div className="pantry-view">
          {/* Search + Add bar */}
          <div className="pantry-toolbar">
            <div className="search-field pantry-search-field">
              <Search size={16} className="search-field-icon" />
              <input
                type="text"
                className="search-field-input"
                placeholder="Rechercher dans ma couisine..."
                value={pantrySearch}
                onChange={(e) => setPantrySearch(e.target.value)}
                aria-label="Rechercher un produit en cuisine"
              />
              {pantrySearch && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => setPantrySearch('')}
                  aria-label="Effacer la recherche"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm pantry-add-toggle-btn"
              onClick={() => {
                if (showPantryForm && !pantryForm.editingId) {
                  setShowPantryForm(false);
                } else {
                  openNewPantryForm();
                }
              }}
            >
              <Plus size={16} />
              <span>Ajouter</span>
            </button>
          </div>

          {/* Inline Add / Edit Form */}
          {showPantryForm && (
            <form
              className="pantry-editor-card"
              onSubmit={(e) => void handleSavePantryForm(e)}
            >
              <div className="pantry-editor-header">
                <h3 className="pantry-editor-title">
                  {pantryForm.editingId
                    ? 'Modifier le produit'
                    : 'Ajouter dans Ma couisine'}
                </h3>
                <button
                  type="button"
                  className="icon-btn icon-btn--subtle"
                  onClick={() => {
                    setShowPantryForm(false);
                    setPantryForm(EMPTY_PANTRY_FORM);
                  }}
                  aria-label="Fermer le formulaire"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="pantry-name-input">
                  Nom du produit *
                </label>
                <input
                  id="pantry-name-input"
                  type="text"
                  className="field-input field-input--sm"
                  placeholder="Ex. parmesan, huile d'olive, lentilles..."
                  value={pantryForm.name}
                  onChange={(e) =>
                    setPantryForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="pantry-qty-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="pantry-qty-input">
                    Quantité
                  </label>
                  <input
                    id="pantry-qty-input"
                    type="text"
                    inputMode="decimal"
                    className="field-input field-input--sm"
                    placeholder="Ex. 250"
                    value={pantryForm.quantityStr}
                    onChange={(e) =>
                      setPantryForm((prev) => ({
                        ...prev,
                        quantityStr: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="pantry-unit-input">
                    Unité
                  </label>
                  <input
                    id="pantry-unit-input"
                    type="text"
                    list="pantry-unit-suggestions"
                    className="field-input field-input--sm"
                    placeholder="g, ml, L..."
                    value={pantryForm.unit}
                    onChange={(e) =>
                      setPantryForm((prev) => ({
                        ...prev,
                        unit: e.target.value,
                      }))
                    }
                  />
                  <datalist id="pantry-unit-suggestions">
                    {COMMON_PANTRY_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="pantry-label-input">
                  Ou indication libre
                </label>
                <input
                  id="pantry-label-input"
                  type="text"
                  className="field-input field-input--sm"
                  placeholder="Ex. une bouteille entamée, un fond de paquet..."
                  value={pantryForm.quantityLabel}
                  onChange={(e) =>
                    setPantryForm((prev) => ({
                      ...prev,
                      quantityLabel: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="field-group">
                <span className="field-label">État du stock</span>
                <div className="pantry-status-selector" role="radiogroup">
                  {(['dispo', 'bientot_fini', 'fini'] as PantryStatus[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        role="radio"
                        aria-checked={pantryForm.status === st}
                        className={`pantry-status-option pantry-status-option--${st}${
                          pantryForm.status === st ? ' is-selected' : ''
                        }`}
                        onClick={() =>
                          setPantryForm((prev) => ({ ...prev, status: st }))
                        }
                      >
                        {PANTRY_STATUS_LABELS[st]}
                      </button>
                    )
                  )}
                </div>
              </div>

              <label className="pantry-staple-toggle">
                <input
                  type="checkbox"
                  checked={pantryForm.isStaple}
                  onChange={(e) =>
                    setPantryForm((prev) => ({
                      ...prev,
                      isStaple: e.target.checked,
                    }))
                  }
                />
                <span>Base permanente (sel, huile, épices du quotidien...)</span>
              </label>

              <div className="pantry-editor-actions">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    setShowPantryForm(false);
                    setPantryForm(EMPTY_PANTRY_FORM);
                  }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!pantryForm.name.trim() || savingPantry}
                >
                  {savingPantry
                    ? 'Enregistrement...'
                    : pantryForm.editingId
                      ? 'Mettre à jour'
                      : 'Enregistrer'}
                </button>
              </div>
            </form>
          )}

          {/* Household Pantry List */}
          {pantryItems.length === 0 ? (
            <div className="empty-state empty-state--compact">
              <div className="empty-state-icon empty-state-icon--sage">
                <ChefHat size={28} />
              </div>
              <h3 className="empty-state-title font-display">
                Votre cuisine est encore vide
              </h3>
              <p className="empty-state-text">
                Ajoutez ce que vous avez sous la main ou validez vos bases
                courantes ci-dessous pour alléger vos listes de courses.
              </p>
            </div>
          ) : filteredPantryItems.length === 0 ? (
            <div className="empty-state empty-state--compact">
              <p className="empty-state-title">Aucun produit trouvé</p>
              <p className="empty-state-text">
                Aucun produit de votre cuisine ne correspond à « {pantrySearch}{' '}
                ».
              </p>
            </div>
          ) : (
            <section className="shopping-section">
              <div className="shopping-section-header">
                <h2 className="shopping-section-title">
                  En cuisine · <span>{filteredPantryItems.length}</span>
                </h2>
              </div>

              <ul className="pantry-list">
                {filteredPantryItems.map((item) => {
                  const stockLabel = getStockLabel(item);
                  const confirmedDate = formatShortFrenchDate(
                    item.lastConfirmedAt
                  );
                  return (
                    <li key={item.id} className="pantry-row">
                      <div className="pantry-row-main">
                        <div className="pantry-row-top">
                          <span className="pantry-row-name">{item.name}</span>
                          {item.isStaple && (
                            <span className="pantry-staple-badge">Base</span>
                          )}
                          <button
                            type="button"
                            className={`pantry-status-pill pantry-status-pill--${item.status}`}
                            onClick={() => void handleCyclePantryStatus(item)}
                            title="Toucher pour changer l'état"
                            aria-label={`État ${PANTRY_STATUS_LABELS[item.status]}, toucher pour modifier`}
                          >
                            {PANTRY_STATUS_LABELS[item.status]}
                          </button>
                        </div>

                        <div className="pantry-row-meta">
                          {stockLabel && (
                            <span className="pantry-row-qty">{stockLabel}</span>
                          )}
                          {confirmedDate && (
                            <span className="pantry-confirmed-caption">
                              Confirmé le {confirmedDate}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pantry-row-actions">
                        <button
                          type="button"
                          className="icon-btn icon-btn--subtle"
                          onClick={() => void confirmPantryItem(item.id)}
                          aria-label={`Confirmer ${item.name}`}
                          title="Confirmer disponible"
                        >
                          <CheckCircle2 size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn--subtle"
                          onClick={() => openEditPantryForm(item)}
                          aria-label={`Modifier ${item.name}`}
                          title="Modifier"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn--subtle icon-btn--danger"
                          onClick={() => void deletePantryItem(item.id)}
                          aria-label={`Supprimer ${item.name}`}
                          title="Supprimer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Proposition de bases courantes à confirmer */}
          {remainingSuggestedStaples.length > 0 && (
            <section className="staples-card">
              <div className="staples-card-header">
                <h3 className="staples-card-title font-display">
                  Bases courantes à confirmer
                </h3>
                <p className="staples-card-caption">
                  Sélectionnez ce que vous avez déjà chez vous — rien n&apos;est
                  activé sans votre validation.
                </p>
              </div>

              <div className="staples-chips">
                {remainingSuggestedStaples.map((staple) => {
                  const selected = selectedStaples.includes(staple);
                  return (
                    <button
                      key={staple}
                      type="button"
                      className={`staple-chip${selected ? ' is-selected' : ''}`}
                      onClick={() => toggleSuggestedStaple(staple)}
                      aria-pressed={selected}
                    >
                      {selected ? <Check size={13} strokeWidth={3} /> : <Plus size={13} />}
                      <span>{staple}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="btn btn-primary btn-block staples-confirm-btn"
                disabled={selectedStaples.length === 0 || confirmingStaples}
                onClick={() => void handleConfirmSelectedStaples()}
              >
                <Check size={16} />
                <span>
                  {confirmingStaples
                    ? 'Validation...'
                    : `Confirmer la sélection (${selectedStaples.length})`}
                </span>
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
