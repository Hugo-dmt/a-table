import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  History,
  Plus,
  ShoppingBasket,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const ShoppingPanel: React.FC = () => {
  const {
    shoppingItems,
    shoppingHistory,
    addShoppingItem,
    toggleShoppingItem,
    deleteShoppingItem,
    clearCheckedShoppingItems,
  } = useApp();

  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [focused, setFocused] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const uncheckedItems = useMemo(
    () => shoppingItems.filter((item) => !item.checked),
    [shoppingItems]
  );

  const checkedItems = useMemo(
    () => shoppingItems.filter((item) => item.checked),
    [shoppingItems]
  );

  const uncheckedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of uncheckedItems) {
      set.add(normalizeText(item.name.trim()));
    }
    return set;
  }, [uncheckedItems]);

  const checkedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of checkedItems) {
      set.add(normalizeText(item.name.trim()));
    }
    return set;
  }, [checkedItems]);

  const suggestions = useMemo(() => {
    const q = normalizeText(name.trim());
    return shoppingHistory
      .filter((h) => {
        const norm = normalizeText(h.name.trim());
        if (!norm) return false;
        if (uncheckedNameSet.has(norm)) return false;
        if (q && !norm.includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.useCount !== a.useCount) return b.useCount - a.useCount;
        return b.lastUsedAt.localeCompare(a.lastUsedAt);
      })
      .slice(0, 6);
  }, [shoppingHistory, name, uncheckedNameSet]);

  const handleSubmit = async (e: React.FormEvent) => {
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

  const showDropdown = focused && suggestions.length > 0;

  return (
    <div className="panel panel-shopping">
      {/* Quick-add form with Live Autocomplete */}
      <div className="shopping-add-wrap">
        <form className="shopping-form" onSubmit={handleSubmit}>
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
          <div className="autocomplete-dropdown" role="listbox" aria-label="Suggestions d'articles">
            {suggestions.map((item) => {
              const norm = normalizeText(item.name.trim());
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
                    handlePickSuggestion(item.name);
                  }}
                >
                  <span className="autocomplete-item-left">
                    <History size={15} className="autocomplete-icon" />
                    <span className="autocomplete-name">{item.name}</span>
                  </span>
                  <span className="autocomplete-meta">
                    {inBasket
                      ? 'Déjà ajouté'
                      : `${item.useCount}×`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty State */}
      {shoppingItems.length === 0 ? (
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
          {/* Active Items */}
          <section className="shopping-section">
            <div className="shopping-section-header">
              <h2 className="shopping-section-title">
                À acheter · <span>{uncheckedItems.length}</span>
              </h2>
            </div>

            {uncheckedItems.length === 0 ? (
              <div className="shopping-all-done">
                <Sparkles size={16} />
                <span>Tout est dans le panier !</span>
              </div>
            ) : (
              <ul className="shopping-list">
                {uncheckedItems.map((item) => (
                  <li key={item.id} className="shopping-row">
                    <button
                      type="button"
                      className="shopping-row-main"
                      onClick={() => toggleShoppingItem(item.id)}
                      aria-label={`Cocher ${item.name}`}
                    >
                      <span className="shopping-checkbox" aria-hidden="true" />
                      <span className="shopping-item-name">{item.name}</span>
                      {item.quantity && (
                        <span className="shopping-qty-pill">
                          {item.quantity}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--subtle shopping-delete-btn"
                      onClick={() => deleteShoppingItem(item.id)}
                      aria-label={`Supprimer ${item.name}`}
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Completed Items */}
          {checkedItems.length > 0 && (
            <section className="shopping-section shopping-section--done">
              <div className="shopping-section-header">
                <h2 className="shopping-section-title">
                  Dans le panier · <span>{checkedItems.length}</span>
                </h2>
                <button
                  type="button"
                  className="btn-text-danger"
                  onClick={clearCheckedShoppingItems}
                >
                  <Trash2 size={14} />
                  <span>Tout vider</span>
                </button>
              </div>

              <ul className="shopping-list">
                {checkedItems.map((item) => (
                  <li
                    key={item.id}
                    className="shopping-row shopping-row--checked"
                  >
                    <button
                      type="button"
                      className="shopping-row-main"
                      onClick={() => toggleShoppingItem(item.id)}
                      aria-label={`Décocher ${item.name}`}
                    >
                      <span
                        className="shopping-checkbox shopping-checkbox--checked"
                        aria-hidden="true"
                      >
                        <Check size={13} strokeWidth={3} />
                      </span>
                      <span className="shopping-item-name">{item.name}</span>
                      {item.quantity && (
                        <span className="shopping-qty-pill">
                          {item.quantity}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--subtle shopping-delete-btn"
                      onClick={() => deleteShoppingItem(item.id)}
                      aria-label={`Supprimer ${item.name}`}
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
