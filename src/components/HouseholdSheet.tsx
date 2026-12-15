import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Download,
  Home,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Plus,
  Send,
  Smartphone,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../lib/store';
import { AgentIntegrationSection } from './AgentIntegrationSection';

export interface HouseholdSheetProps {
  open: boolean;
  onClose: () => void;
  isStandalone?: boolean;
  onOpenInstall?: () => void;
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getFirstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

export function HouseholdSheet({
  open,
  onClose,
  isStandalone = false,
  onOpenInstall,
}: HouseholdSheetProps) {
  if (!open) return null;
  return (
    <HouseholdSheetContent
      onClose={onClose}
      isStandalone={isStandalone}
      onOpenInstall={onOpenInstall}
    />
  );
}

function HouseholdSheetContent({
  onClose,
  isStandalone,
  onOpenInstall,
}: {
  onClose: () => void;
  isStandalone: boolean;
  onOpenInstall?: () => void;
}) {
  const {
    isSupabaseMode,
    user,
    demoUsers,
    signInWithGoogle,
    signOut,
    switchDemoUser,
    households,
    activeHousehold,
    members,
    invitations,
    selectHousehold,
    createHousehold,
    inviteByEmail,
    revokeInvitation,
    acceptInvitationDemo,
    showToast,
  } = useApp();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [creatingHousehold, setCreatingHousehold] = useState(false);
  const [copiedHouseholdId, setCopiedHouseholdId] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const handleCopyHouseholdId = async () => {
    if (!activeHousehold) return;
    try {
      await navigator.clipboard.writeText(activeHousehold.id);
      setCopiedHouseholdId(true);
      showToast('ID du foyer copié dans le presse-papiers');
      window.setTimeout(() => setCopiedHouseholdId(false), 2000);
    } catch {
      showToast('Sélectionnez et copiez l’ID manuellement');
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const pendingInvitations = invitations.filter(
    (inv) => inv.status === 'pending'
  );

  const handleCreateHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newHouseholdName.trim();
    if (!trimmed || creatingHousehold) return;
    setCreatingHousehold(true);
    try {
      await createHousehold(trimmed);
      setNewHouseholdName('');
      setShowCreateForm(false);
    } finally {
      setCreatingHousehold(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inviteEmail.trim().toLowerCase();
    setInviteError(null);
    setInviteSuccess(null);

    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setInviteError('Veuillez saisir une adresse e-mail valide.');
      return;
    }

    setInviting(true);
    try {
      const result = await inviteByEmail(trimmed);
      if (result.error) {
        setInviteError(result.error);
      } else {
        setInviteEmail('');
        setInviteSuccess(`Invitation envoyée à ${trimmed}.`);
      }
    } finally {
      setInviting(false);
    }
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Foyer et compte"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel sheet-panel--tall household-sheet">
        <div className="sheet-handle-bar">
          <div className="sheet-handle" />
          <div className="sheet-header-row">
            <h2 className="sheet-title">Foyer &amp; Compte</h2>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={onClose}
              aria-label="Fermer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="sheet-body household-body">
          {/* Compte section */}
          <section className="household-section">
            <h3 className="household-section-title">Mon compte</h3>

            {user ? (
              <div className="household-account-card">
                <div className="household-user-row">
                  <div className="household-avatar" aria-hidden="true">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt="" />
                    ) : (
                      <span>{getInitials(user.fullName, user.email)}</span>
                    )}
                  </div>
                  <div className="household-user-meta">
                    <span className="household-user-name">{user.fullName}</span>
                    <span className="household-user-email">{user.email}</span>
                  </div>
                </div>

                {isSupabaseMode ? (
                  <button
                    type="button"
                    className="btn-secondary household-auth-btn"
                    onClick={() => {
                      void signOut();
                    }}
                  >
                    <LogOut size={16} />
                    Se déconnecter
                  </button>
                ) : (
                  <div className="household-demo-controls">
                    {demoUsers.length > 0 && (
                      <div className="household-user-switcher-wrap">
                        <span className="household-switcher-label">
                          Profil actif :
                        </span>
                        <div
                          className="household-user-switcher"
                          role="radiogroup"
                          aria-label="Changer d'utilisateur"
                        >
                          {demoUsers.map((demoUser) => {
                            const active = demoUser.id === user.id;
                            return (
                              <button
                                key={demoUser.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                className={`household-switcher-pill${active ? ' is-active' : ''}`}
                                onClick={() => switchDemoUser(demoUser.id)}
                              >
                                {getFirstName(demoUser.fullName)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      className="btn-secondary household-auth-btn"
                      onClick={() => {
                        void signInWithGoogle();
                      }}
                    >
                      <LogIn size={16} />
                      Connexion
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="household-account-card">
                <p className="household-empty-copy">
                  Connectez-vous avec votre adresse e-mail pour retrouver vos
                  foyers et recettes.
                </p>
                <button
                  type="button"
                  className="btn-primary household-auth-btn"
                  onClick={() => {
                    void signInWithGoogle();
                  }}
                >
                  <LogIn size={16} />
                  Se connecter
                </button>
              </div>
            )}
          </section>

          {/* Vos foyers section */}
          <section className="household-section">
            <div className="household-section-header">
              <h3 className="household-section-title">
                <Home size={15} />
                Vos foyers
              </h3>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <Plus size={15} />
                Créer un foyer
              </button>
            </div>

            <div className="household-list">
              {households.map((h) => {
                const isActive = activeHousehold?.id === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    className={`household-item${isActive ? ' is-active' : ''}`}
                    onClick={() => selectHousehold(h.id)}
                  >
                    <span className="household-item-name">{h.name}</span>
                    {isActive && (
                      <span className="household-item-check" aria-label="Actif">
                        <Check size={16} strokeWidth={2.5} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {showCreateForm && (
              <form
                className="household-create-form"
                onSubmit={(e) => {
                  void handleCreateHousehold(e);
                }}
              >
                <input
                  type="text"
                  className="field-input field-input--sm"
                  placeholder="Nom du foyer (ex. Vacances en Bretagne)"
                  value={newHouseholdName}
                  onChange={(e) => setNewHouseholdName(e.target.value)}
                  autoFocus
                />
                <button
                  type="submit"
                  className="btn-primary btn-sm"
                  disabled={!newHouseholdName.trim() || creatingHousehold}
                >
                  Créer
                </button>
              </form>
            )}
            {activeHousehold && (
              <div className="household-id-box">
                <span className="household-id-label">
                  <KeyRound size={12} />
                  Identifiant du foyer actif (MUSE_HOUSEHOLD_ID)
                </span>
                <div className="household-id-row">
                  <code className="household-id-code">{activeHousehold.id}</code>
                  <button
                    type="button"
                    className="btn-secondary btn-xs household-id-copy-btn"
                    onClick={() => void handleCopyHouseholdId()}
                    aria-label="Copier l'identifiant du foyer"
                  >
                    {copiedHouseholdId ? <Check size={13} /> : <Copy size={13} />}
                    {copiedHouseholdId ? 'Copié' : 'Copier'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Membres du foyer actif */}
          <section className="household-section">
            <div className="household-section-header">
              <h3 className="household-section-title">
                <Users size={15} />
                Membres du foyer actif
              </h3>
              <span className="household-count-pill">{members.length}</span>
            </div>

            <ul className="household-member-list">
              {members.map((member) => (
                <li key={member.userId} className="household-member-item">
                  <div className="household-avatar household-avatar--sm" aria-hidden="true">
                    <span>{getInitials(member.fullName, member.email)}</span>
                  </div>
                  <div className="household-member-info">
                    <span className="household-member-name">
                      {member.fullName}
                    </span>
                    <span className="household-member-email">
                      {member.email}
                    </span>
                  </div>
                  <span
                    className={`chip chip--sm household-role-badge${member.role === 'owner' ? ' is-owner' : ''}`}
                  >
                    {member.role === 'owner' && <Crown size={11} />}
                    {member.role === 'owner' ? 'Admin' : 'Membre'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Inviter par e-mail */}
          <section className="household-section">
            <h3 className="household-section-title">
              <UserPlus size={15} />
              Inviter par e-mail
            </h3>

            <form
              className="household-invite-form"
              onSubmit={(e) => {
                void handleInviteSubmit(e);
              }}
              noValidate
            >
              <div className="household-invite-input-wrap">
                <Mail size={16} className="household-invite-icon" />
                <input
                  type="email"
                  className="field-input field-input--with-icon"
                  placeholder="prenom@exemple.fr"
                  value={inviteEmail}
                  onChange={(e) => {
                    setInviteEmail(e.target.value);
                    if (inviteError) setInviteError(null);
                    if (inviteSuccess) setInviteSuccess(null);
                  }}
                />
              </div>
              <button
                type="submit"
                className="btn-primary btn-sm"
                disabled={inviting || !inviteEmail.trim()}
              >
                <Send size={14} />
                Inviter
              </button>
            </form>

            {inviteError && (
              <p className="field-feedback field-feedback--error" role="alert">
                {inviteError}
              </p>
            )}
            {inviteSuccess && (
              <p className="field-feedback field-feedback--success" role="status">
                {inviteSuccess}
              </p>
            )}

            {pendingInvitations.length > 0 && (
              <div className="household-invitations">
                <span className="household-sub-label">
                  Invitations en attente ({pendingInvitations.length})
                </span>
                <ul className="household-invite-list">
                  {pendingInvitations.map((inv) => (
                    <li key={inv.id} className="household-invite-item">
                      <div className="household-invite-meta">
                        <span className="household-invite-email">
                          {inv.invitedEmail}
                        </span>
                        <span className="household-invite-status">
                          En attente
                        </span>
                      </div>
                      <div className="household-invite-actions">
                        {!isSupabaseMode && (
                          <button
                            type="button"
                            className="btn-secondary btn-xs"
                            onClick={() => {
                              void acceptInvitationDemo(inv.id);
                            }}
                          >
                            <UserCheck size={13} />
                            Simuler acceptation
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-ghost btn-xs btn-ghost--danger"
                          onClick={() => {
                            void revokeInvitation(inv.id);
                          }}
                        >
                          Annuler
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Installer sur l'écran d'accueil (Android / iOS) */}
          {!isStandalone && onOpenInstall && (
            <section className="household-section">
              <h3 className="household-section-title">Application mobile</h3>
              <div className="household-account-card">
                <p className="household-empty-copy">
                  Ajoutez En Couisine sur votre écran d'accueil Android ou iOS
                  pour un accès instantané en plein écran.
                </p>
                <button
                  type="button"
                  className="btn-secondary household-auth-btn"
                  onClick={onOpenInstall}
                >
                  <Smartphone size={16} />
                  <span>Ajouter à l'écran d'accueil</span>
                  <Download size={14} />
                </button>
              </div>
            </section>
          )}

          {/* Connecter un agent IA (Muse, Claude, etc.) */}
          <AgentIntegrationSection />
        </div>
      </div>
    </div>
  );
}
