import { useState } from 'react';
import { CheckCircle2, KeyRound, Mail, Sparkles } from 'lucide-react';
import { useApp } from '../lib/store';

type AuthMode = 'magic' | 'password';
type PasswordAction = 'signin' | 'signup';

export function AuthScreen() {
  const { signInWithMagicLink, signInWithEmail, signUpWithEmail } = useApp();

  const [mode, setMode] = useState<AuthMode>('magic');
  const [passwordAction, setPasswordAction] = useState<PasswordAction>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'magic') {
        const res = await signInWithMagicLink(trimmedEmail);
        if (res.error) {
          setError(res.error);
        } else {
          setInfoMessage(
            `Lien de connexion envoyé à ${trimmedEmail}. Ouvrez votre boîte mail (et vos spams) puis cliquez sur le lien.`
          );
        }
        return;
      }

      if (password.length < 6) {
        setError('Le mot de passe doit contenir au moins 6 caractères.');
        return;
      }

      if (passwordAction === 'signin') {
        const res = await signInWithEmail(trimmedEmail, password);
        if (res.error) {
          setError(res.error);
        }
      } else {
        const res = await signUpWithEmail(trimmedEmail, password, fullName);
        if (res.error) {
          setError(res.error);
        } else if (res.needsConfirmation) {
          setInfoMessage(
            `Compte créé ! Confirmez votre adresse en cliquant sur le lien envoyé à ${trimmedEmail}.`
          );
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <div className="auth-screen">
          <div className="auth-logo" aria-hidden="true">
            🍽️
          </div>
          <h1 className="auth-title">En Couisine</h1>
          <p className="auth-subtitle">
            Planifiez vos menus de la semaine à deux, partagez votre livre de
            recettes et gérez votre liste de courses.
          </p>

          <div className="auth-card">
            <div
              className="auth-mode-tabs"
              role="tablist"
              aria-label="Méthode de connexion"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'magic'}
                className={`auth-mode-tab${mode === 'magic' ? ' is-active' : ''}`}
                onClick={() => switchMode('magic')}
              >
                <Sparkles size={15} />
                Lien magique
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'password'}
                className={`auth-mode-tab${mode === 'password' ? ' is-active' : ''}`}
                onClick={() => switchMode('password')}
              >
                <KeyRound size={15} />
                Mot de passe
              </button>
            </div>

            <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
              {mode === 'password' && passwordAction === 'signup' && (
                <label className="auth-field">
                  <span className="auth-label">Prénom (optionnel)</span>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Ex. Hugo"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={submitting}
                  />
                </label>
              )}

              <label className="auth-field">
                <span className="auth-label">Adresse e-mail</span>
                <input
                  type="email"
                  className="auth-input"
                  placeholder="vous@exemple.fr"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                />
              </label>

              {mode === 'password' && (
                <label className="auth-field">
                  <span className="auth-label">Mot de passe</span>
                  <input
                    type="password"
                    className="auth-input"
                    placeholder="6 caractères minimum"
                    autoComplete={
                      passwordAction === 'signin'
                        ? 'current-password'
                        : 'new-password'
                    }
                    minLength={6}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                  />
                </label>
              )}

              {error && (
                <p className="auth-feedback is-error" role="alert">
                  {error}
                </p>
              )}

              {infoMessage && (
                <div className="auth-feedback is-success" role="status">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>{infoMessage}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn-primary auth-submit-btn"
                disabled={submitting}
              >
                <Mail size={16} />
                {submitting
                  ? 'Envoi en cours…'
                  : mode === 'magic'
                    ? 'Recevoir mon lien magique'
                    : passwordAction === 'signin'
                      ? 'Se connecter'
                      : 'Créer mon compte'}
              </button>
            </form>

            {mode === 'magic' ? (
              <p className="auth-hint">
                Aucun mot de passe requis : un lien de connexion unique vous est
                envoyé par e-mail (crée votre compte automatiquement si besoin).
              </p>
            ) : (
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => {
                  setPasswordAction((prev) =>
                    prev === 'signin' ? 'signup' : 'signin'
                  );
                  setError(null);
                  setInfoMessage(null);
                }}
              >
                {passwordAction === 'signin'
                  ? 'Pas encore de compte ? Créer un compte'
                  : 'Déjà un compte ? Se connecter'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
