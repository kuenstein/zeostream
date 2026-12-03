import { useState } from 'react';
import { X, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';

export function AuthModal() {
  const {
    authModalOpen,
    closeAuthModal,
    signInWithGoogle,
    deletedAccountNotice,
    clearDeletedAccountNotice,
    externalAuthNotice,
    clearExternalAuthNotice,
  } = useAuth();
  const { branding } = useBranding();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!authModalOpen) return null;

  const displayError = error || deletedAccountNotice || '';

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    clearDeletedAccountNotice();
    clearExternalAuthNotice();
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled or unavailable.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `Domain "${host}" is not authorized in Firebase Auth yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-xl sm:rounded-2xl bg-surface border border-strong p-3.5 sm:p-6 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2 sm:gap-3 mb-3 sm:mb-5">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <img
              src={branding.emblemUrl}
              alt={branding.appName}
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl object-cover bg-elevated border border-strong shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-accent truncate">
                {branding.appName} Account
              </p>
              <h2 id="auth-modal-title" className="font-display text-base sm:text-xl font-bold text-primary">
                Sign in to continue
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setError('');
              closeAuthModal();
            }}
            aria-label="Close sign in dialog"
            className="h-7 w-7 sm:h-10 sm:w-10 flex items-center justify-center rounded-lg sm:rounded-xl bg-elevated border border-strong text-secondary hover:text-primary hover:border-accent/60 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
          </button>
        </div>

        <p className="text-[11px] sm:text-sm text-secondary leading-relaxed mb-3 sm:mb-5">
          Sign in with your Google account to sync My List, Watch History, episode discussions,
          and playback issue reports across your devices.
        </p>

        {displayError && (
          <div className="mb-3 sm:mb-4 rounded-lg sm:rounded-xl bg-[#28151F] border border-cta/50 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs text-[#FFD1D9]">
            {displayError}
          </div>
        )}

        {!displayError && externalAuthNotice && (
          <div className="mb-3 sm:mb-4 rounded-lg sm:rounded-xl bg-elevated border border-accent/40 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs text-primary">
            {externalAuthNotice}
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleGoogleSignIn}
          className="w-full min-h-[34px] sm:min-h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-accent-contrast font-semibold text-[11px] sm:text-sm transition-colors cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          {busy ? 'Opening Google Sign-In…' : 'Continue with Google'}
        </button>

        <div className="mt-3 sm:mt-4 flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs text-muted">
          <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent shrink-0" />
          <span>Verified Google sessions keep your saved lists and community posts secure.</span>
        </div>
      </div>
    </div>
  );
}
