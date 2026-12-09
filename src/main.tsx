import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const APP_BUILD_VERSION = '2026.12.08-v20';
const APP_BUILD_STORAGE_KEY = 'simlog_sinjai_build_version';

if (typeof window !== 'undefined') {
  // Google Maps Platform Tier 1 Quota & Auth Failure Detection
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };

  try {
    const previousVersion = localStorage.getItem(APP_BUILD_STORAGE_KEY);
    if (previousVersion !== APP_BUILD_VERSION) {
      localStorage.setItem(APP_BUILD_STORAGE_KEY, APP_BUILD_VERSION);
      const cleanupPromises: Promise<unknown>[] = [];

      if ('serviceWorker' in navigator) {
        cleanupPromises.push(
          navigator.serviceWorker.getRegistrations().then((registrations) =>
            Promise.all(registrations.map((reg) => reg.unregister()))
          )
        );
      }

      if ('caches' in window) {
        cleanupPromises.push(
          caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        );
      }

      if (previousVersion && cleanupPromises.length > 0) {
        Promise.allSettled(cleanupPromises).then(() => {
          window.location.reload();
        });
      }
    }
  } catch {
    // Ignore storage or cache cleanup errors
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          registration.update().catch(() => {});
          registration.unregister().catch(() => {});
        }
      })
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);

