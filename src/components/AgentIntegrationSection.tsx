import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  KeyRound,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../lib/store';
import { supabase, supabaseUrl } from '../lib/supabase';

interface HouseholdApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

async function generateApiKeyPair(): Promise<{
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const rawKey = `atb_${hex}`;
  const keyPrefix = rawKey.slice(0, 12);

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawKey)
  );
  const keyHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return { rawKey, keyPrefix, keyHash };
}

function buildAgentPrompt(params: {
  householdName: string;
  apiBaseUrl: string;
}): string {
  const { householdName, apiBaseUrl } = params;
  return `Tu es connecté au livre de recettes du foyer « ${householdName} » sur l'application En Couisine.

## Connexion API REST (En Couisine)
- URL de base : ${apiBaseUrl}
- Authentification : ajoute le header HTTP \`x-api-key: <ATABLE_API_KEY>\` en lisant la clé depuis ton gestionnaire de secrets / variables d'environnement (ne stocke jamais la clé en clair dans le prompt).
- Le foyer est verrouillé côté serveur par cette clé : n'envoie JAMAIS de champ \`household_id\` dans le body.
- Aucune suppression (\`DELETE\`) n'est autorisée.

## Endpoints disponibles

### 1. Lister / rechercher les recettes du foyer
\`GET ${apiBaseUrl}/recipes\`
Paramètres query optionnels :
- \`status\` : \`a_tester\` | \`favorite\` | \`archivee\` | \`a_completer\`
- \`effort\` : \`express\` | \`semaine\` | \`plaisir\`
- \`season\` : ex. \`printemps\`, \`ete\`, \`automne\`, \`hiver\` (ou plusieurs séparés par des virgules)
- \`q\` : recherche texte libre (titre, description, ingrédients, tags, notes)

### 2. Ajouter ou mettre à jour une ou plusieurs recettes
\`POST ${apiBaseUrl}/recipes\`
- Headers : \`Content-Type: application/json\` et \`x-api-key: <ATABLE_API_KEY>\`
- Accepte un objet recette OU un tableau d'objets (import en masse).
- Si \`external_id\` est fourni, l'API fait un upsert (mise à jour si la recette existe déjà dans ce foyer, création sinon).
- Les \`tags\` manquants sont créés et liés automatiquement.

Format JSON d'une recette :
\`\`\`json
{
  "external_id": "identifiant-unique-stable",
  "title": "Titre de la recette",
  "description": "Courte description appétissante",
  "servings": 2,
  "prep_time": 15,
  "cook_time": 20,
  "ingredients": [
    {
      "id": "ing-1",
      "name": "parmesan",
      "quantity": 60,
      "unit": "g",
      "prep_note": "râpé",
      "optional": false,
      "alternative_name": null
    }
  ],
  "steps": [
    "Étape 1 claire et concise.",
    "Étape 2..."
  ],
  "tags": ["Végétarien", "Express"],
  "rating": null,
  "emoji": "🍽️",
  "accent_color": "#F3E5DC",
  "source_url": "https://...",
  "source_name": "Nom de la source",
  "status": "a_tester",
  "season": ["printemps", "ete"],
  "effort": "semaine",
  "notes": "Astuce ou variante"
}
\`\`\`
*(Pour \`quantity\`, mets un nombre ou \`null\` pour "au goût" / "une pincée". Utilise des ingrédients atomiques normalisés — ex. \`"sel"\` et \`"poivre"\` séparés, \`prep_note\` pour \`"râpé"\`, \`"émincé"\`, \`"en dés"\`, \`optional\` pour un ingrédient facultatif, \`alternative_name\` pour une alternative. Le serveur normalise aussi automatiquement les ingrédients à l'enregistrement.)*

### 3. Mettre à jour note, statut, notes ou tags d'une recette existante
\`PATCH ${apiBaseUrl}/recipes/{recipe_id}\`
Champs autorisés uniquement : \`rating\` (1–5 ou \`null\`), \`status\`, \`notes\`, \`tags\`.

### 4. Calendrier des menus
- \`GET ${apiBaseUrl}/meal-plans\` : paramètres optionnels \`week=YYYY-Www\` ou \`from=YYYY-MM-DD&to=YYYY-MM-DD\` (max 62 jours, défaut : semaine courante).
- \`POST ${apiBaseUrl}/meal-plans\` : objet ou tableau. Champs : \`external_id\` (requis, format recommandé \`muse:YYYY-Www:YYYY-MM-DD:midi|soir\`), \`planned_date\`, \`meal_slot\` (\`midi\`|\`soir\`), \`recipe_id\`, \`servings_override\`, \`position\`. Upsert idempotent sur \`external_id\`.
- \`PATCH ${apiBaseUrl}/meal-plans/{meal_plan_id}\` : met à jour \`planned_date\`, \`meal_slot\`, \`recipe_id\`, \`servings_override\`, \`position\`.

### 5. Mes produits (garde-manger)
La présence d'une ligne dans \`/pantry\` signifie que le produit est disponible chez l'utilisateur ; son absence signifie qu'il est manquant (aucun statut intermédiaire).
- \`GET ${apiBaseUrl}/pantry\` : liste les produits présents chez le foyer. Paramètre optionnel : \`q\`.
- \`POST ${apiBaseUrl}/pantry\` : objet ou tableau. Upsert idempotent par nom canonique (normalisé côté serveur). Champs : \`name\` (requis), \`quantity\` (optionnel), \`unit\` (optionnel), \`quantity_label\` (optionnel).
- \`PATCH ${apiBaseUrl}/pantry/{pantry_item_id}\` : met à jour \`quantity\`, \`unit\`, \`quantity_label\`.

### 6. En attente, Courses & historique
- \`GET ${apiBaseUrl}/shopping-items\` : paramètres optionnels \`checked=true|false\`, \`in_cart=true|false\`, \`in_pantry=true|false\`, \`include_archived=true|false\` (défaut \`false\`), \`q\`. Retourne les champs normalisés (\`canonical_name\`, \`prep_notes\`, \`sources\`, \`needed_quantity\`, \`needed_unit\`, \`in_cart\`, et \`in_pantry\` calculé en direct depuis \`/pantry\`).
- \`POST ${apiBaseUrl}/shopping-items\` : objet ou tableau. Champs : \`external_id\` (requis, format recommandé \`muse:YYYY-Www:slug-produit\` ou \`muse:must-have:slug-produit\`), \`name\` (requis), \`canonical_name\`, \`quantity\`, \`category\`, \`source\`, \`prep_notes\`, \`sources\`, \`needed_quantity\`, \`needed_unit\`, \`in_cart\` (booléen, défaut \`true\` pour un ajout direct dans Courses), \`checked\`. Upsert idempotent + réactivation automatique.
- \`POST ${apiBaseUrl}/shopping-items/from-recipes\` : génère et fusionne automatiquement les ingrédients « En attente » (\`in_cart: false\`) depuis des recettes ou un planning, avec \`in_pantry\` calculé strictement depuis \`/pantry\` (jamais présumé). Corps JSON : \`{ "recipe_ids": ["..."], "week": "2026-W51", "servings_overrides": { "<id>": 4 } }\` OU \`{ "meal_plan_ids": ["..."] }\` OU \`{ "week": "2026-W51" }\`. 100 % idempotent (zéro doublon en cas de relance).
- \`PATCH ${apiBaseUrl}/shopping-items/{item_id}\` : met à jour \`name\`, \`canonical_name\`, \`quantity\`, \`category\`, \`source\`, \`prep_notes\`, \`sources\`, \`needed_quantity\`, \`needed_unit\`, \`in_cart\`, \`checked\`.
- \`POST ${apiBaseUrl}/shopping-items/archive-checked\` : archive les articles cochés sans suppression physique.
- \`GET ${apiBaseUrl}/shopping-history\` : paramètres optionnels \`q\`, \`limit\` (défaut 20, max 100).

### 7. Statut de validation du panier (\`/cart\`)
- \`GET ${apiBaseUrl}/cart\` : retourne l'état du panier du foyer (\`status\` parmi \`draft\`, \`validated\`, \`processing\`, \`ordered\`, \`validated\` booléen, \`validated_at\`, \`updated_at\`, \`item_count\`, et la liste \`items\` des articles actifs dans Courses).
- \`PATCH ${apiBaseUrl}/cart\` : met à jour le statut du panier (\`{ "status": "draft" | "validated" | "processing" | "ordered" }\`). Quand l'utilisateur clique sur « Valider mes courses » dans l'app, le statut passe à \`validated\` : tu peux alors prendre le relais (passer à \`processing\`, lancer la commande, puis passer à \`ordered\`).

## Règles de comportement
1. Avant d'ajouter une recette, vérifie si une recette similaire existe déjà via \`GET /recipes?q=...\`.
2. Utilise toujours un \`external_id\` stable pour éviter les doublons (recettes, repas et courses), et privilégie \`POST /shopping-items/from-recipes\` pour générer les ingrédients en attente de la semaine.
3. Consulte \`GET /pantry\` avant de proposer ou générer les courses afin de tenir compte de ce qui est déjà dans « Mes produits ».
4. Vérifie \`GET /cart\` pour savoir si le panier est \`validated\` avant de lancer une commande, passe-le à \`processing\` pendant la commande puis à \`ordered\` une fois terminée.
5. Rédige les titres, ingrédients, étapes et notes en français clair.
6. Confirme-moi toujours les éléments créés ou mis à jour après chaque action.`;
}

export function AgentIntegrationSection() {
  const { isSupabaseMode, user, activeHousehold, showToast } = useApp();

  const [keys, setKeys] = useState<HouseholdApiKeyRow[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keyLabel, setKeyLabel] = useState('Muse / Agent IA');
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    householdId: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const activeNewKey =
    newlyCreatedKey && activeHousehold && newlyCreatedKey.householdId === activeHousehold.id
      ? newlyCreatedKey.rawKey
      : null;

  const apiBaseUrl = useMemo(() => {
    if (supabaseUrl && !supabaseUrl.includes('your-project-id')) {
      return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/muse-api`;
    }
    return 'https://<PROJECT_REF>.supabase.co/functions/v1/muse-api';
  }, []);

  const loadKeys = useCallback(async () => {
    if (!activeHousehold) {
      setKeys([]);
      return;
    }
    if (!isSupabaseMode || !supabase) {
      return;
    }
    setLoadingKeys(true);
    try {
      const { data, error } = await supabase
        .from('household_api_keys')
        .select('id, name, key_prefix, last_used_at, created_at')
        .eq('household_id', activeHousehold.id)
        .is('revoked_at', null)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setKeys(
          data.map((row) => ({
            id: row.id as string,
            name: row.name as string,
            keyPrefix: row.key_prefix as string,
            lastUsedAt: (row.last_used_at as string | null) ?? null,
            createdAt: row.created_at as string,
          }))
        );
      }
    } finally {
      setLoadingKeys(false);
    }
  }, [activeHousehold, isSupabaseMode]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const agentPrompt = useMemo(() => {
    if (!activeHousehold) return '';
    return buildAgentPrompt({
      householdName: activeHousehold.name,
      apiBaseUrl,
    });
  }, [activeHousehold, apiBaseUrl]);

  if (!activeHousehold) return null;

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const { rawKey, keyPrefix, keyHash } = await generateApiKeyPair();
      const label = keyLabel.trim() || 'Agent IA';

      if (isSupabaseMode && supabase && user) {
        const { data, error } = await supabase
          .from('household_api_keys')
          .insert({
            household_id: activeHousehold.id,
            name: label,
            key_prefix: keyPrefix,
            key_hash: keyHash,
            created_by: user.id,
          })
          .select('id, name, key_prefix, last_used_at, created_at')
          .single();

        if (error || !data) {
          showToast('Impossible de créer la clé API.');
          return;
        }

        setKeys((prev) => [
          {
            id: data.id as string,
            name: data.name as string,
            keyPrefix: data.key_prefix as string,
            lastUsedAt: null,
            createdAt: data.created_at as string,
          },
          ...prev,
        ]);
      } else {
        setKeys((prev) => [
          {
            id: `demo-key-${Date.now()}`,
            name: label,
            keyPrefix,
            lastUsedAt: null,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }

      setNewlyCreatedKey({ householdId: activeHousehold.id, rawKey });
      showToast('Clé API générée ! Copiez-la dans les secrets de votre outil.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setRevokingId(keyId);
    try {
      if (isSupabaseMode && supabase) {
        const { error } = await supabase
          .from('household_api_keys')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', keyId)
          .eq('household_id', activeHousehold.id);
        if (error) {
          showToast('Erreur lors de la révocation.');
          return;
        }
      }
      setKeys((prev) => prev.filter((k) => k.id !== keyId));
      showToast('Clé API révoquée.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyText = async (
    text: string,
    kind: 'key' | 'prompt'
  ): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'key') {
        setCopiedKey(true);
        showToast('Clé API copiée (à coller dans les secrets de votre outil)');
        window.setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setCopiedPrompt(true);
        showToast('Prompt copié (sans la clé secrète) !');
        window.setTimeout(() => setCopiedPrompt(false), 2200);
      }
    } catch {
      showToast('Sélectionnez et copiez le texte manuellement.');
    }
  };

  return (
    <section className="household-section">
      <div className="household-section-header">
        <h3 className="household-section-title">
          <Bot size={15} />
          Connecter un agent IA ou outil
        </h3>
        <span className="chip chip--sm">API REST</span>
      </div>

      <p className="agent-intro">
        Compatible avec <strong>Muse, Claude, ChatGPT, n8n, Make, Raccourcis iOS</strong>{' '}
        ou tout script HTTP. Générez une clé API dédiée à{' '}
        <strong>{activeHousehold.name}</strong>, ajoutez-la dans les secrets de
        votre outil, puis copiez le prompt ci-dessous.
      </p>

      {/* Generate key form */}
      <form
        className="agent-key-form"
        onSubmit={(e) => void handleGenerateKey(e)}
      >
        <input
          type="text"
          className="field-input field-input--sm"
          placeholder="Nom de l'outil (ex. Muse, Claude, n8n)"
          value={keyLabel}
          onChange={(e) => setKeyLabel(e.target.value)}
          disabled={creating}
        />
        <button
          type="submit"
          className="btn-primary btn-sm"
          disabled={creating}
        >
          <Plus size={14} />
          {creating ? 'Création…' : 'Générer une clé'}
        </button>
      </form>

      {/* Newly created key (shown once, separate from prompt) */}
      {activeNewKey && (
        <div className="agent-new-key-card" role="status">
          <div className="agent-new-key-header">
            <ShieldCheck size={15} />
            <span>Clé secrète — affichée une seule fois (hors prompt)</span>
          </div>
          <div className="household-id-row">
            <code className="household-id-code">{activeNewKey}</code>
            <button
              type="button"
              className="btn-secondary btn-xs household-id-copy-btn"
              onClick={() => void handleCopyText(activeNewKey, 'key')}
            >
              {copiedKey ? <Check size={13} /> : <Copy size={13} />}
              {copiedKey ? 'Copiée' : 'Copier la clé'}
            </button>
          </div>
        </div>
      )}

      {/* Copyable Agent Prompt box (never contains the raw key) */}
      <div className="agent-prompt-card">
        <div className="agent-prompt-header">
          <span className="agent-prompt-title">
            <Sparkles size={14} />
            Prompt agent (sans clé en clair)
          </span>
          <button
            type="button"
            className="btn-ghost btn-xs"
            onClick={() => setShowPromptPreview((v) => !v)}
          >
            {showPromptPreview ? 'Masquer' : 'Aperçu'}
          </button>
        </div>

        <p className="agent-prompt-note">
          Par sécurité, la clé secrète n&apos;est jamais incluse dans le prompt :
          elle reste référencée via <code>&lt;ATABLE_API_KEY&gt;</code> et se
          copie séparément ci-dessus.
        </p>

        {showPromptPreview && (
          <pre className="agent-prompt-preview">{agentPrompt}</pre>
        )}

        <button
          type="button"
          className="btn-primary agent-copy-prompt-btn"
          onClick={() => void handleCopyText(agentPrompt, 'prompt')}
        >
          {copiedPrompt ? <Check size={15} /> : <Copy size={15} />}
          {copiedPrompt
            ? 'Prompt copié !'
            : 'Copier le prompt (sans la clé)'}
        </button>
      </div>

      {/* Active keys list */}
      {loadingKeys ? (
        <p className="agent-keys-empty">Chargement des clés…</p>
      ) : keys.length > 0 ? (
        <div className="agent-keys-list-wrap">
          <span className="household-sub-label">
            Clés actives ({keys.length})
          </span>
          <ul className="agent-keys-list">
            {keys.map((k) => (
              <li key={k.id} className="agent-key-item">
                <div className="agent-key-meta">
                  <span className="agent-key-name">
                    <KeyRound size={12} />
                    {k.name}
                  </span>
                  <code className="agent-key-prefix">{k.keyPrefix}…</code>
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-xs btn-ghost--danger"
                  disabled={revokingId === k.id}
                  onClick={() => void handleRevokeKey(k.id)}
                >
                  <Trash2 size={12} />
                  Révoquer
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
