import React, { useState, useEffect } from 'react';
import { CheckCircle2, LogOut, Loader2 } from 'lucide-react';
import {
  subscribeGoogleAuthState,
  googleSignIn,
  googleSignOut,
} from '../../services/garduWorkspaceService';

interface GoogleSignInButtonProps {
  compact?: boolean;
  onConnected?: () => void;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  compact = false,
  onConnected,
}) => {
  const [email, setEmail] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeGoogleAuthState((state) => {
      setIsConnected(state.isConnected);
      setEmail(state.email || state.user?.email || null);
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setIsLoading(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      if (res && onConnected) {
        onConnected();
      }
    } catch (err: any) {
      const code = err?.code || '';
      const msg = String(err?.message || '');
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Jendela Google Sign-In ditutup.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Popup diblokir oleh Android WebView / Web2APK. Aktifkan Multi-Window atau gunakan Mode Lapangan.'
        );
      } else if (msg.includes('disallowed_useragent') || msg.includes('403')) {
        setAuthError(
          'Google memblokir login dalam WebView standar (disallowed_useragent). Gunakan Mode Lapangan atau buka di browser Chrome.'
        );
      } else {
        setAuthError(err?.message || 'Gagal menghubungkan akun Google.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (isConnected) {
    return (
      <div className="inline-flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl px-2.5 py-1.5 text-xs">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span className="font-semibold text-emerald-900 dark:text-emerald-200 truncate max-w-[180px]">
          {compact ? 'Google Terhubung' : email || 'Google Terhubung'}
        </span>
        <button
          type="button"
          onClick={() => googleSignOut()}
          title="Putuskan Akun Google"
          className="p-1 rounded-lg hover:bg-emerald-200/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
        >
          <LogOut className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={handleSignIn}
        disabled={isLoading}
        className="inline-flex items-center justify-center gap-2.5 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-800 border border-slate-300 rounded-full px-4 h-10 text-xs font-semibold shadow-2xs transition-all cursor-pointer disabled:opacity-60"
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
        ) : (
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="block w-4 h-4 shrink-0"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        )}
        <span>Sign in with Google</span>
        <span className="sr-only">Sign in with Google</span>
      </button>
      {authError && (
        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{authError}</p>
      )}
    </div>
  );
};
