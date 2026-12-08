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
  apiKey: string;
}): string {
  const { householdName, apiBaseUrl, apiKey } = params;
  return `Tu es connecté au livre de recettes du foyer « ${householdName} » sur l'application À Table.

## Connexion API (À Table — Muse API)
- URL de base : ${apiBaseUrl}
- Authentification : ajoute systématiquement le header HTTP :
  \`x-api-key: ${apiKey}\`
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
- Header : \`Content-Type: application/json\` + \`x-api-key: ${apiKey}\`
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
    { "id": "ing-1", "name": "Ingrédient", "quantity": 200, "unit": "g" }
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
*(Pour \`quantity\`, mets un nombre ou \`null\` pour "au goût" / "une pincée".)*

### 3. Mettre à jour note, statut, notes ou tags d'une recette existante
\`PATCH ${apiBaseUrl}/recipes/{recipe_id}\`
Champs autorisés uniquement : \`rating\` (1–5 ou \`null\`), \`status\`, \`notes\`, \`tags\`.

## Règles de comportement
1. Avant d'ajouter une recette, vérifie si une recette similaire existe déjà via \`GET /recipes?q=...\`.
2. Utilise toujours un \`external_id\` stable (ex. slug ou ID source) pour éviter les doublons.
3. Rédige les titres, ingrédients, étapes et notes en français clair.
4. Confirme-moi toujours le titre et l'ID retourné après chaque ajout ou mise à jour.`;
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
      apiKey: activeNewKey ?? '<COLLE_TA_CLE_API_ICI>',
    });
  }, [activeHousehold, apiBaseUrl, activeNewKey]);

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
      setShowPromptPreview(true);
      showToast('Clé API générée ! Copiez le prompt pour votre agent.');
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
        showToast('Clé API copiée');
        window.setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setCopiedPrompt(true);
        showToast('Prompt agent copié ! Collez-le dans Muse, Claude ou ChatGPT.');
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
          Connecter un agent IA
        </h3>
        <span className="chip chip--sm">API Muse</span>
      </div>

      <p className="agent-intro">
        Générez une clé API dédiée à ce foyer puis copiez le prompt prêt à
        l&apos;emploi dans votre agent IA (Muse, Claude, ChatGPT…) pour qu&apos;il
        puisse consulter et ajouter des recettes dans{' '}
        <strong>{activeHousehold.name}</strong>.
      </p>

      {/* Generate key form */}
      <form
        className="agent-key-form"
        onSubmit={(e) => void handleGenerateKey(e)}
      >
        <input
          type="text"
          className="field-input field-input--sm"
          placeholder="Nom de l'outil (ex. Muse, Claude)"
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

      {/* Newly created key (shown once) */}
      {activeNewKey && (
        <div className="agent-new-key-card" role="status">
          <div className="agent-new-key-header">
            <ShieldCheck size={15} />
            <span>Nouvelle clé API — affichée une seule fois</span>
          </div>
          <div className="household-id-row">
            <code className="household-id-code">{activeNewKey}</code>
            <button
              type="button"
              className="btn-secondary btn-xs household-id-copy-btn"
              onClick={() => void handleCopyText(activeNewKey, 'key')}
            >
              {copiedKey ? <Check size={13} /> : <Copy size={13} />}
              {copiedKey ? 'Copiée' : 'Copier'}
            </button>
          </div>
        </div>
      )}

      {/* Copyable Agent Prompt box */}
      <div className="agent-prompt-card">
        <div className="agent-prompt-header">
          <span className="agent-prompt-title">
            <Sparkles size={14} />
            Prompt prêt à coller dans votre agent
          </span>
          <button
            type="button"
            className="btn-ghost btn-xs"
            onClick={() => setShowPromptPreview((v) => !v)}
          >
            {showPromptPreview ? 'Masquer' : 'Aperçu'}
          </button>
        </div>

        {!activeNewKey && (
          <p className="agent-prompt-note">
            Générez une clé ci-dessus pour l&apos;injecter automatiquement dans le
            prompt (sinon un espace réservé <code>&lt;COLLE_TA_CLE_API_ICI&gt;</code>{' '}
            est inclus).
          </p>
        )}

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
            : activeNewKey
              ? 'Copier le prompt (avec la clé incluse)'
              : 'Copier le prompt pour mon agent'}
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
