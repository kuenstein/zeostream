import { useCallback, useEffect, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  UserCredential,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { CheckCircle2, ExternalLink, LogIn, ShieldCheck } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';
import { auth, db, googleProvider } from '../lib/firebase';

function buildDeepLinkUrl(params: Record<string, string>): string {
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val) qs.set(key, val);
  }
  return `zeostream://auth#${qs.toString()}`;
}

export function AndroidBrowserAuthPage() {
  const { branding } = useBranding();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deepLinkUrl, setDeepLinkUrl] = useState('');

  const completeWithCredential = useCallback(async (cred: UserCredential) => {
    try {
      const deletedSnap = await getDoc(doc(db, 'deletedUsers', cred.user.uid));
      if (deletedSnap.exists()) {
        const reason = typeof deletedSnap.data()?.reason === 'string' ? deletedSnap.data()?.reason.trim() : '';
        await signOut(auth);
        setError(
          reason
            ? `This account was deleted by the App Owner (${reason}).`
            : 'This account was deleted by the App Owner.'
        );
        return;
      }
    } catch {
      // Proceed even if deletedUsers check is temporarily unavailable
    }

    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    const idToken = oauthCred?.idToken || '';
    const accessToken = oauthCred?.accessToken || '';
    if (!idToken && !accessToken) {
      setError('Google did not return an authentication token. Please tap Continue with Google again.');
      return;
    }

    const link = buildDeepLinkUrl({ idToken, accessToken });
    setDeepLinkUrl(link);
    window.location.href = link;
  }, []);

  useEffect(() => {
    let active = true;
    void getRedirectResult(auth)
      .then((cred) => {
        if (!active || !cred) return;
        setBusy(true);
        void completeWithCredential(cred).finally(() => {
          if (active) setBusy(false);
        });
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Google Sign-In could not be completed.';
        setError(msg);
      });
    return () => {
      active = false;
    };
  }, [completeWithCredential]);

  const handleBrowserGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await completeWithCredential(cred);
    } catch (err) {
      const code = String((err as { code?: string })?.code || '');
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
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
    <div className="min-h-dvh bg-canvas text-primary flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-surface border border-strong p-6 space-y-5">
        <div className="flex items-center gap-3">
          <img
            src={branding.emblemUrl || '/zeo-emblem.svg'}
            alt={branding.appName}
            className="w-11 h-11 rounded-xl object-cover bg-elevated border border-strong shrink-0"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent truncate">
              {branding.appName} Android Sign-In
            </p>
            <h1 className="font-display text-xl font-bold text-primary">
              Sign in with Google
            </h1>
          </div>
        </div>

        {deepLinkUrl ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#122620] border border-[#2C6B53] p-4 flex items-start gap-2.5 text-xs sm:text-sm text-[#95DDC2]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Google sign-in succeeded! Returning you to the {branding.appName} app now. If it did
                not switch automatically, tap the button below.
              </span>
            </div>

            <a
              href={deepLinkUrl}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast font-semibold text-sm transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              Open {branding.appName} App
            </a>
          </div>
        ) : (
          <>
            <p className="text-xs sm:text-sm text-secondary leading-relaxed">
              Sign in or create your Google account safely in Chrome. Once complete, you will be
              redirected straight back into the {branding.appName} app.
            </p>

            {error && (
              <div className="rounded-xl bg-[#28151F] border border-cta/50 px-3.5 py-2.5 text-xs text-[#FFD1D9]">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBrowserGoogleSignIn()}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-accent-contrast font-semibold text-sm transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              {busy ? 'Completing sign-in…' : 'Continue with Google'}
            </button>
          </>
        )}

        <div className="flex items-center gap-2 text-xs text-muted pt-1 border-t border-subtle">
          <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
          <span>Browser OAuth keeps your Google account login secure.</span>
        </div>
      </div>
    </div>
  );
}
