import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  History,
  Plus,
  RotateCcw,
  ShoppingBasket,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import {
  compareKey,
  formatFrenchQuantity,
  inferShoppingCategory,
} from '../lib/ingredients';
import type { ShoppingItem } from '../types';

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

function cleanDisplayQuantity(item: ShoppingItem): string {
  const fromNumeric = formatFrenchQuantity(
    item.neededQuantity ?? null,
    item.neededUnit ?? null
  );
  if (fromNumeric) return fromNumeric;
  if (!item.quantity) return '';
  return item.quantity
    .split('·')
    .map((part) => part.trim())
    .filter((part) => {
      const lower = part.toLowerCase();
      return part.length > 0 && !lower.startsWith('ou ');
    })
    .join(' · ');
}

function getItemSources(item: ShoppingItem): string[] {
  if (item.sources && item.sources.length > 0) return item.sources;
  if (item.source && item.source.trim()) return [item.source.trim()];
  return [];
}

function hasRecipeSource(item: ShoppingItem): boolean {
  return getItemSources(item).length > 0;
}

export const ShoppingPanel: React.FC = () => {
  const {
    recipes,
    shoppingItems,
    shoppingHistory,
    shoppingCart,
    setShoppingCartStatus,
    pantryItems,
    addShoppingItem,
    validateShoppingItem,
    addMissingIngredientsToCart,
    togglePendingIngredientInCart,
    deleteShoppingItem,
    upsertPantryItem,
    deletePantryItem,
  } = useApp();

  const [subView, setSubView] = useState<'attente' | 'courses' | 'produits'>(
    'attente'
  );

  // Courses quick-add state
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [focused, setFocused] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Mes produits quick-add state (no quantity — just have / don't have)
  const [pantryName, setPantryName] = useState('');
  const [pantryFocused, setPantryFocused] = useState(false);
  const pantryNameInputRef = useRef<HTMLInputElement>(null);

  // Set of canonical keys currently available in "Mes produits"
  const pantryKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const p of pantryItems) {
      const key = compareKey(p.name);
      if (key) set.add(key);
    }
    return set;
  }, [pantryItems]);

  // Active (not checked, not archived) shopping items
  const activeItems = useMemo(
    () => shoppingItems.filter((item) => !item.archivedAt && !item.checked),
    [shoppingItems]
  );

  // Tab 1: "Ingrédients en attente" — all pushed recipe ingredients
  const pendingItems = useMemo(() => {
    return activeItems
      .filter((item) => hasRecipeSource(item))
      .map((item) => {
        const key = compareKey(item.canonicalName || item.name);
        const inPantry = pantryKeySet.has(key);
        return {
          item,
          inPantry,
          inCart: item.inCart,
        };
      })
      .sort((a, b) => {
        // Missing (orange) first, then in pantry (green)
        if (a.inPantry !== b.inPantry) return a.inPantry ? 1 : -1;
        return a.item.name.localeCompare(b.item.name, 'fr');
      });
  }, [activeItems, pantryKeySet]);

  const missingPendingNotInCart = useMemo(
    () => pendingItems.filter((entry) => !entry.inPantry && !entry.inCart),
    [pendingItems]
  );

  const missingPendingCount = useMemo(
    () => pendingItems.filter((entry) => !entry.inPantry).length,
    [pendingItems]
  );

  // Tab 2: "Courses" — items in cart waiting to be bought
  const cartItems = useMemo(
    () => activeItems.filter((item) => item.inCart),
    [activeItems]
  );

  // Group "Courses" by category, alphabetical within each category
  const groupedCart = useMemo(() => {
    const groups = new Map<string, ShoppingItem[]>();
    for (const item of cartItems) {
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
  }, [cartItems]);

  const cartNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of cartItems) {
      set.add(compareKey(item.canonicalName || item.name));
    }
    return set;
  }, [cartItems]);

  // Autocomplete for "Courses" (from shopping history)
  const shoppingSuggestions = useMemo(() => {
    const q = compareKey(name);
    return shoppingHistory
      .filter((h) => {
        const norm = compareKey(h.name);
        if (!norm) return false;
        if (cartNameSet.has(norm)) return false;
        if (q && !norm.includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.useCount !== a.useCount) return b.useCount - a.useCount;
        return b.lastUsedAt.localeCompare(a.lastUsedAt);
      })
      .slice(0, 6);
  }, [shoppingHistory, name, cartNameSet]);

  // Tab 3: "Mes produits" — alphabetical list of household pantry items
  const sortedPantryItems = useMemo(
    () =>
      [...pantryItems].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [pantryItems]
  );

  // Autocomplete for "Mes produits" based on all ingredients in the user's cookbook
  const cookbookIngredientCatalog = useMemo(() => {
    const map = new Map<string, { name: string; recipeCount: number }>();
    for (const recipe of recipes) {
      const seenInRecipe = new Set<string>();
      for (const ing of recipe.ingredients ?? []) {
        const raw = (ing.name ?? '').trim();
        if (!raw) continue;
        const key = compareKey(raw);
        if (!key || seenInRecipe.has(key)) continue;
        seenInRecipe.add(key);
        const existing = map.get(key);
        if (existing) {
          existing.recipeCount += 1;
        } else {
          const display = raw.charAt(0).toUpperCase() + raw.slice(1);
          map.set(key, { name: display, recipeCount: 1 });
        }
      }
    }
    return Array.from(map.entries()).map(([key, val]) => ({
      key,
      name: val.name,
      recipeCount: val.recipeCount,
    }));
  }, [recipes]);

  const pantrySuggestions = useMemo(() => {
    const q = compareKey(pantryName);
    return cookbookIngredientCatalog
      .filter((entry) => {
        if (pantryKeySet.has(entry.key)) return false;
        if (q && !entry.key.includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.recipeCount !== a.recipeCount) return b.recipeCount - a.recipeCount;
        return a.name.localeCompare(b.name, 'fr');
      })
      .slice(0, 8);
  }, [cookbookIngredientCatalog, pantryKeySet, pantryName]);

  const handleSubmitShopping = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    await addShoppingItem(trimmed, quantity.trim());
    setName('');
    setQuantity('');
    nameInputRef.current?.focus();
  };

  const handlePickShoppingSuggestion = async (suggestionName: string) => {
    await addShoppingItem(suggestionName, quantity.trim());
    setName('');
    setQuantity('');
    setFocused(false);
  };

  const handleSubmitPantry = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pantryName.trim();
    if (!trimmed) return;
    await upsertPantryItem({ name: trimmed });
    setPantryName('');
    pantryNameInputRef.current?.focus();
  };

  const handlePickPantrySuggestion = async (suggestionName: string) => {
    await upsertPantryItem({ name: suggestionName });
    setPantryName('');
    setPantryFocused(false);
  };

  const handleAddAllMissing = async () => {
    if (missingPendingNotInCart.length === 0) return;
    await addMissingIngredientsToCart(
      missingPendingNotInCart.map((entry) => entry.item.id)
    );
  };

  const showShoppingDropdown = focused && shoppingSuggestions.length > 0;
  const showPantryDropdown = pantryFocused && pantrySuggestions.length > 0;

  return (
    <div className="panel panel-shopping">
      {/* 3-pill Segmented Header: En attente | Courses | Mes produits */}
      <div
        className="shopping-segmented-header shopping-segmented-header--three"
        role="tablist"
        aria-label="Vue des produits et courses"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'attente'}
          className={`shopping-seg-pill${subView === 'attente' ? ' is-active' : ''}`}
          onClick={() => setSubView('attente')}
        >
          <Clock size={15} />
          <span>En attente</span>
          <span className="shopping-seg-badge">{pendingItems.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subView === 'courses'}
          className={`shopping-seg-pill${subView === 'courses' ? ' is-active' : ''}`}
          onClick={() => setSubView('courses')}
        >
          <ShoppingBasket size={15} />
          <span>Courses</span>
          <span className="shopping-seg-badge">{cartItems.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subView === 'produits'}
          className={`shopping-seg-pill${subView === 'produits' ? ' is-active' : ''}`}
          onClick={() => setSubView('produits')}
        >
          <ChefHat size={15} />
          <span>Mes produits</span>
          <span className="shopping-seg-badge">{sortedPantryItems.length}</span>
        </button>
      </div>

      {/* ================================================================
          SUB-VIEW 1: INGRÉDIENTS EN ATTENTE
          ================================================================ */}
      {subView === 'attente' && (
        <div className="pending-view">
          {pendingItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon empty-state-icon--sage">
                <Clock size={30} />
              </div>
              <h3 className="empty-state-title font-display">
                Aucun ingrédient en attente
              </h3>
              <p className="empty-state-text">
                Poussez une recette ou votre semaine depuis le calendrier pour
                voir ici les ingrédients nécessaires.
              </p>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary btn-block pending-add-all-btn"
                disabled={missingPendingNotInCart.length === 0}
                onClick={() => void handleAddAllMissing()}
              >
                <ShoppingBasket size={18} />
                <span>
                  {missingPendingNotInCart.length > 0
                    ? `Ajouter tous les ingrédients manquants (${missingPendingNotInCart.length})`
                    : missingPendingCount === 0
                      ? 'Tous les ingrédients sont déjà chez vous'
                      : 'Tous les ingrédients manquants sont ajoutés'}
                </span>
              </button>

              <section className="shopping-section">
                <div className="shopping-section-header">
                  <h2 className="shopping-section-title">
                    Ingrédients en attente · <span>{pendingItems.length}</span>
                  </h2>
                </div>

                <ul className="shopping-list">
                  {pendingItems.map(({ item, inPantry, inCart }) => {
                    const displayQty = cleanDisplayQuantity(item);
                    const sources = getItemSources(item);
                    return (
                      <li
                        key={item.id}
                        className={`shopping-row pending-row ${
                          inPantry
                            ? 'pending-row--in-pantry'
                            : 'pending-row--missing'
                        }`}
                      >
                        <button
                          type="button"
                          className="shopping-row-main shopping-row-main--rich"
                          onClick={() =>
                            void togglePendingIngredientInCart(item.id)
                          }
                          aria-label={
                            inCart
                              ? `Retirer ${item.name} des courses`
                              : `Ajouter ${item.name} aux courses`
                          }
                        >
                          <span
                            className={`pending-status-dot ${
                              inPantry
                                ? 'pending-status-dot--green'
                                : 'pending-status-dot--orange'
                            }`}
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
                            {sources.length > 0 && (
                              <p className="shopping-item-sources">
                                {sources.join(', ')}
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="pantry-row-actions">
                          {inCart && (
                            <span
                              className="pending-check-badge"
                              title="Ajouté aux courses"
                              aria-label="Ajouté aux courses"
                            >
                              <Check size={13} strokeWidth={3} />
                            </span>
                          )}
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle shopping-delete-btn"
                            onClick={() => void deleteShoppingItem(item.id)}
                            aria-label={`Retirer ${item.name}`}
                            title="Retirer"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}
        </div>
      )}

      {/* ================================================================
          SUB-VIEW 2: COURSES
          ================================================================ */}
      {subView === 'courses' && (
        <>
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
                aria-label="Ajouter aux courses"
              >
                <Plus size={20} />
              </button>
            </form>

            {showShoppingDropdown && (
              <div
                className="autocomplete-dropdown"
                role="listbox"
                aria-label="Suggestions d'articles"
              >
                {shoppingSuggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="autocomplete-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void handlePickShoppingSuggestion(item.name);
                    }}
                  >
                    <span className="autocomplete-item-left">
                      <History size={15} className="autocomplete-icon" />
                      <span className="autocomplete-name">{item.name}</span>
                    </span>
                    <span className="autocomplete-meta">{item.useCount}×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {shoppingCart.status === 'validated' && (
            <div className="cart-status-banner cart-status-banner--validated" role="status">
              <div className="cart-status-banner-main">
                <CheckCircle2 size={20} className="cart-status-banner-icon" />
                <div className="cart-status-banner-copy">
                  <strong className="cart-status-banner-title">
                    Panier validé — en attente de commande
                  </strong>
                  <p className="cart-status-banner-subtitle">
                    Votre assistant peut maintenant prendre le relais pour lancer
                    la commande.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm cart-status-banner-action"
                onClick={() => void setShoppingCartStatus('draft')}
              >
                <RotateCcw size={14} />
                <span>Modifier le panier</span>
              </button>
            </div>
          )}

          {shoppingCart.status === 'processing' && (
            <div className="cart-status-banner cart-status-banner--processing" role="status">
              <div className="cart-status-banner-main">
                <Sparkles size={20} className="cart-status-banner-icon" />
                <div className="cart-status-banner-copy">
                  <strong className="cart-status-banner-title">
                    Commande en cours par votre assistant
                  </strong>
                  <p className="cart-status-banner-subtitle">
                    Le panier est pris en charge pour la préparation de la commande.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm cart-status-banner-action"
                onClick={() => void setShoppingCartStatus('draft')}
              >
                <RotateCcw size={14} />
                <span>Rouvrir</span>
              </button>
            </div>
          )}

          {shoppingCart.status === 'ordered' && (
            <div className="cart-status-banner cart-status-banner--ordered" role="status">
              <div className="cart-status-banner-main">
                <CheckCircle2 size={20} className="cart-status-banner-icon" />
                <div className="cart-status-banner-copy">
                  <strong className="cart-status-banner-title">
                    Commande passée
                  </strong>
                  <p className="cart-status-banner-subtitle">
                    Votre panier a été commandé. Rouvrez-le pour préparer les
                    prochaines courses.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm cart-status-banner-action"
                onClick={() => void setShoppingCartStatus('draft')}
              >
                <RotateCcw size={14} />
                <span>Nouveau panier</span>
              </button>
            </div>
          )}

          {cartItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon empty-state-icon--sage">
                <ShoppingBasket size={30} />
              </div>
              <h3 className="empty-state-title font-display">
                Votre panier est vide
              </h3>
              <p className="empty-state-text">
                Ajoutez des articles ci-dessus ou ajoutez les ingrédients
                manquants depuis « En attente ».
              </p>
            </div>
          ) : (
            <div className="shopping-sections">
              {shoppingCart.status === 'draft' && (
                <button
                  type="button"
                  className="btn btn-primary btn-block cart-validate-btn"
                  onClick={() => void setShoppingCartStatus('validated')}
                >
                  <CheckCircle2 size={18} />
                  <span>Valider mes courses ({cartItems.length})</span>
                </button>
              )}

              <section className="shopping-section">
                <div className="shopping-section-header">
                  <h2 className="shopping-section-title">
                    À acheter · <span>{cartItems.length}</span>
                  </h2>
                </div>

                <div className="shopping-categories">
                  {groupedCart.map((group) => (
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
                          const displayQty = cleanDisplayQuantity(item);
                          const sources = getItemSources(item);

                          return (
                            <li
                              key={item.id}
                              className="shopping-row shopping-row--rich"
                            >
                              <button
                                type="button"
                                className="shopping-row-main shopping-row-main--rich"
                                onClick={() =>
                                  void validateShoppingItem(item.id)
                                }
                                aria-label={`Valider ${item.name}`}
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
                                  {sources.length > 0 && (
                                    <p className="shopping-item-sources">
                                      {sources.join(', ')}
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
              </section>
            </div>
          )}
        </>
      )}

      {/* ================================================================
          SUB-VIEW 3: MES PRODUITS
          ================================================================ */}
      {subView === 'produits' && (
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
                placeholder="Ajouter un produit que j'ai chez moi..."
                value={pantryName}
                onChange={(e) => setPantryName(e.target.value)}
                onFocus={() => setPantryFocused(true)}
                onBlur={() => setPantryFocused(false)}
                autoComplete="off"
                aria-label="Nom du produit disponible chez vous"
              />
              <button
                type="submit"
                className="shopping-submit-btn"
                disabled={!pantryName.trim()}
                aria-label="Ajouter dans Mes produits"
              >
                <Plus size={20} />
              </button>
            </form>

            {showPantryDropdown && (
              <div
                className="autocomplete-dropdown"
                role="listbox"
                aria-label="Suggestions d'ingrédients de vos recettes"
              >
                {pantrySuggestions.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="autocomplete-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void handlePickPantrySuggestion(entry.name);
                    }}
                  >
                    <span className="autocomplete-item-left">
                      <BookOpen size={15} className="autocomplete-icon" />
                      <span className="autocomplete-name">{entry.name}</span>
                    </span>
                    <span className="autocomplete-meta">
                      {entry.recipeCount === 1
                        ? '1 recette'
                        : `${entry.recipeCount} recettes`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {sortedPantryItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon empty-state-icon--sage">
                <ChefHat size={30} />
              </div>
              <h3 className="empty-state-title font-display">
                Aucun produit enregistré
              </h3>
              <p className="empty-state-text">
                Ajoutez ci-dessus ce que vous avez déjà chez vous (suggestions
                tirées de vos recettes).
              </p>
            </div>
          ) : (
            <div className="shopping-sections">
              <section className="shopping-section">
                <div className="shopping-section-header">
                  <h2 className="shopping-section-title">
                    Mes produits · <span>{sortedPantryItems.length}</span>
                  </h2>
                </div>

                <ul className="shopping-list">
                  {sortedPantryItems.map((item) => {
                    const alreadyInCart = cartNameSet.has(
                      compareKey(item.name)
                    );
                    return (
                      <li key={item.id} className="shopping-row">
                        <div className="shopping-row-main">
                          <span className="shopping-item-name">
                            {item.name}
                          </span>
                        </div>
                        <div className="pantry-row-actions">
                          <button
                            type="button"
                            className={`icon-btn icon-btn--subtle${alreadyInCart ? ' is-in-cart' : ''}`}
                            onClick={() => void addShoppingItem(item.name, '')}
                            aria-label={`Ajouter ${item.name} aux courses`}
                            title={
                              alreadyInCart
                                ? 'Déjà dans les courses (ajouter encore)'
                                : 'Ajouter aux courses'
                            }
                          >
                            <ShoppingBasket size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--subtle shopping-delete-btn"
                            onClick={() => void deletePantryItem(item.id)}
                            aria-label={`Retirer ${item.name} de mes produits`}
                            title="Retirer de mes produits"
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
