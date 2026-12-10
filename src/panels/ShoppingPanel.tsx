import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  History,
  Plus,
  ShoppingBasket,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import {
  compareKey,
  formatFrenchQuantity,
  inferShoppingCategory,
} from '../lib/ingredients';
import type { PantryItem, ShoppingItem } from '../types';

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

function parseQuickPantryQuantity(raw: string): {
  quantity: number | null;
  unit: string | null;
  quantityLabel: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { quantity: null, unit: null, quantityLabel: null };
  const match = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (match) {
    const num = Number.parseFloat(match[1].replace(',', '.'));
    const unit = match[2].trim();
    if (Number.isFinite(num)) {
      return { quantity: num, unit: unit || null, quantityLabel: null };
    }
  }
  return { quantity: null, unit: null, quantityLabel: trimmed };
}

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
    confirmShoppingItemInPantry,
    upsertPantryItem,
    deletePantryItem,
  } = useApp();

  const [subView, setSubView] = useState<'achats' | 'couisine'>('achats');

  // Achats quick-add state
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [focused, setFocused] = useState(false);
  const [pantrySublistOpen, setPantrySublistOpen] = useState(true);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Ma couisine quick-add state
  const [pantryName, setPantryName] = useState('');
  const [pantryQty, setPantryQty] = useState('');
  const pantryNameInputRef = useRef<HTMLInputElement>(null);

  // Pantry lookup map
  const pantryById = useMemo(() => {
    const map = new Map<string, PantryItem>();
    for (const p of pantryItems) {
      map.set(p.id, p);
    }
    return map;
  }, [pantryItems]);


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

  // Sorted pantry items for "Ma couisine"
  const sortedPantryItems = useMemo(
    () =>
      [...pantryItems].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [pantryItems]
  );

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

  const handleSubmitPantry = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pantryName.trim();
    if (!trimmed) return;
    const parsedQty = parseQuickPantryQuantity(pantryQty);
    await upsertPantryItem({
      name: trimmed,
      quantity: parsedQty.quantity,
      unit: parsedQty.unit,
      quantityLabel: parsedQty.quantityLabel,
      status: 'dispo',
      isStaple: false,
    });
    setPantryName('');
    setPantryQty('');
    pantryNameInputRef.current?.focus();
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
          <span className="shopping-seg-badge">{pantryItems.length}</span>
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
        <>
          <div className="shopping-add-wrap">
            <form
              className="shopping-form"
              onSubmit={(e) => void handleSubmitPantry(e)}
            >
              <input
                ref={pantryNameInputRef}
                type="text"
                className="shopping-name-input"
                placeholder="Ajouter un produit en cuisine..."
                value={pantryName}
                onChange={(e) => setPantryName(e.target.value)}
                autoComplete="off"
                aria-label="Nom du produit en cuisine"
              />
              <input
                type="text"
                className="shopping-qty-input"
                placeholder="Qté"
                value={pantryQty}
                onChange={(e) => setPantryQty(e.target.value)}
                autoComplete="off"
                aria-label="Quantité en cuisine"
              />
              <button
                type="submit"
                className="shopping-submit-btn"
                disabled={!pantryName.trim()}
                aria-label="Ajouter dans Ma couisine"
              >
                <Plus size={20} />
              </button>
            </form>
          </div>

          {sortedPantryItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon empty-state-icon--sage">
                <ChefHat size={30} />
              </div>
              <h3 className="empty-state-title font-display">
                Votre cuisine est vide
              </h3>
              <p className="empty-state-text">
                Ajoutez ci-dessus ce que vous avez déjà à la maison pour alléger
                vos listes de courses.
              </p>
            </div>
          ) : (
            <div className="shopping-sections">
              <section className="shopping-section">
                <div className="shopping-section-header">
                  <h2 className="shopping-section-title">
                    En cuisine · <span>{sortedPantryItems.length}</span>
                  </h2>
                </div>

                <ul className="shopping-list">
                  {sortedPantryItems.map((item) => {
                    const stockLabel = getStockLabel(item);
                    const alreadyInCart = toBuyNameSet.has(
                      compareKey(item.name)
                    );
                    return (
                      <li key={item.id} className="shopping-row">
                        <div className="shopping-row-main">
                          <span className="shopping-item-name">
                            {item.name}
                          </span>
                          {stockLabel && (
                            <span className="shopping-qty-pill">
                              {stockLabel}
                            </span>
                          )}
                        </div>
                        <div className="pantry-row-actions">
                          <button
                            type="button"
                            className={`icon-btn icon-btn--subtle${alreadyInCart ? ' is-in-cart' : ''}`}
                            onClick={() =>
                              void addShoppingItem(item.name, '')
                            }
                            aria-label={`Ajouter ${item.name} au panier`}
                            title={
                              alreadyInCart
                                ? 'Déjà dans les achats (ajouter encore)'
                                : 'Ajouter au panier'
                            }
                          >
                            <ShoppingBasket size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle shopping-delete-btn"
                            onClick={() => void deletePantryItem(item.id)}
                            aria-label={`Retirer ${item.name} de la cuisine`}
                            title="Retirer de la cuisine"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
};
