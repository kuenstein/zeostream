import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { sendPasswordResetEmail } from 'firebase/auth';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { auth } from '../lib/firebase';

export function PlayerFallbackPage() {
  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const attempt = hashParams.get('attempt') || '';
    try {
      window.parent?.postMessage(
        { type: 'HS_PLAYER_FAILED', attempt },
        window.location.origin
      );
    } catch {
      // Ignore cross-origin postMessage restrictions
    }
  }, []);

  return (
    <div className="min-h-dvh bg-canvas text-primary flex items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-2">
        <h1 className="font-display text-lg font-bold">Switching server…</h1>
        <p className="text-xs text-secondary">
          The previous embed reported a playback issue. Returning control to the player.
        </p>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const { openAuthModal } = useAuth();
  const { branding } = useBranding();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMessage('If an email/password account exists for that address, a reset email was sent.');
    } catch {
      setMessage(`Use Google Sign-In below to access your ${branding.appName} account.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />
      <main className="flex-1 flex items-center justify-center px-3 sm:px-4 py-8 sm:py-12">
        <div className="w-full max-w-md rounded-2xl bg-surface border border-subtle p-4 sm:p-6 space-y-3.5 sm:space-y-4">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-primary">Account Recovery</h1>
          <p className="text-xs sm:text-sm text-secondary">
            {branding.appName} uses Google Sign-In. If you need a password reset for a linked email,
            enter it below or continue directly with Google.
          </p>
          <form onSubmit={handleSubmit} className="space-y-2.5 sm:space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-sm text-primary"
            />
            {message && <p className="text-xs text-[#95DDC2]">{message}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[36px] sm:min-h-[44px] rounded-lg sm:rounded-xl bg-elevated border border-strong text-xs sm:text-sm font-semibold text-primary cursor-pointer whitespace-nowrap"
            >
              {busy ? 'Sending…' : 'Send reset link'}
            </button>
          </form>
          <button
            type="button"
            onClick={openAuthModal}
            className="w-full min-h-[36px] sm:min-h-[44px] rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            Continue with Google
          </button>
        </div>
      </main>
      <SupportFooter />
    </div>
  );
}

export function NotFoundPage() {
  const { branding } = useBranding();

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />
      <main className="flex-1 flex items-center justify-center px-3 sm:px-4 py-12 sm:py-16 text-center">
        <div className="max-w-md space-y-3.5 sm:space-y-4">
          <p className="font-mono text-xs sm:text-sm font-semibold text-accent">404</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary">Page not found</h1>
          <p className="text-xs sm:text-sm text-secondary">
            The page you requested does not exist or may have moved.
          </p>
          <Link
            to="/"
            className="inline-flex items-center justify-center min-h-[36px] sm:min-h-[44px] px-4 sm:px-6 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            Return to {branding.appName}
          </Link>
        </div>
      </main>
      <SupportFooter />
    </div>
  );
}
