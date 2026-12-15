import { useEffect } from 'react';
import {
  Check,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import type { InstallPlatform } from '../hooks/usePwaInstall';

export interface InstallAppModalProps {
  open: boolean;
  platform: InstallPlatform;
  canNativeInstall: boolean;
  onNativeInstall: () => Promise<void>;
  onClose: () => void;
}

export function InstallAppModal({
  open,
  platform,
  canNativeInstall,
  onNativeInstall,
  onClose,
}: InstallAppModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isIOS = platform === 'ios';

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Ajouter à l'écran d'accueil"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel install-sheet">
        <div className="sheet-handle-bar">
          <div className="sheet-handle" />
          <div className="sheet-header-row">
            <h2 className="sheet-title">Ajouter à l'écran d'accueil</h2>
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

        <div className="sheet-body install-sheet-body">
          <div className="install-hero">
            <div className="install-app-icon" aria-hidden="true">
              🍲
            </div>
            <div>
              <strong className="install-app-name">En Couisine</strong>
              <p className="install-app-desc">
                Accédez à vos menus et courses en plein écran, comme une vraie
                application.
              </p>
            </div>
          </div>

          {canNativeInstall ? (
            <div className="install-native-box">
              <button
                type="button"
                className="btn-primary btn-block install-native-btn"
                onClick={() => void onNativeInstall()}
              >
                <Download size={18} />
                <span>Installer En Couisine</span>
              </button>
              <p className="install-hint">
                L'icône sera ajoutée directement sur votre écran d'accueil.
              </p>
            </div>
          ) : isIOS ? (
            <ol className="install-steps">
              <li className="install-step">
                <span className="install-step-icon" aria-hidden="true">
                  <Share size={18} />
                </span>
                <div className="install-step-text">
                  <strong>1. Ouvrez le menu Partager</strong>
                  <span>
                    Dans Safari, appuyez sur l'icône <strong>Partager</strong>{' '}
                    en bas de l'écran.
                  </span>
                </div>
              </li>
              <li className="install-step">
                <span className="install-step-icon" aria-hidden="true">
                  <PlusSquare size={18} />
                </span>
                <div className="install-step-text">
                  <strong>2. Sur l'écran d'accueil</strong>
                  <span>
                    Faites défiler vers le bas puis touchez{' '}
                    <strong>« Sur l'écran d'accueil »</strong>.
                  </span>
                </div>
              </li>
              <li className="install-step">
                <span className="install-step-icon" aria-hidden="true">
                  <Check size={18} />
                </span>
                <div className="install-step-text">
                  <strong>3. Confirmez</strong>
                  <span>
                    Appuyez sur <strong>« Ajouter »</strong> en haut à droite.
                  </span>
                </div>
              </li>
            </ol>
          ) : (
            <ol className="install-steps">
              <li className="install-step">
                <span className="install-step-icon" aria-hidden="true">
                  <MoreVertical size={18} />
                </span>
                <div className="install-step-text">
                  <strong>1. Ouvrez le menu du navigateur</strong>
                  <span>
                    Appuyez sur les trois points <strong>⋮</strong> en haut à
                    droite de Chrome ou de votre navigateur.
                  </span>
                </div>
              </li>
              <li className="install-step">
                <span className="install-step-icon" aria-hidden="true">
                  <Smartphone size={18} />
                </span>
                <div className="install-step-text">
                  <strong>2. Installer l'application</strong>
                  <span>
                    Sélectionnez <strong>« Installer l'application »</strong> ou{' '}
                    <strong>« Ajouter à l'écran d'accueil »</strong>.
                  </span>
                </div>
              </li>
            </ol>
          )}
        </div>

        <div className="sheet-footer">
          <button
            type="button"
            className="btn-secondary btn-block"
            onClick={onClose}
          >
            Compris
          </button>
        </div>
      </div>
    </div>
  );
}
