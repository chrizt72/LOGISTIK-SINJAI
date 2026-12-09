import { useEffect, useState } from 'react';

declare global {
  interface Window {
    __SINJAI_RUNTIME_CONFIG__?: {
      googleMapsApiKey?: string;
    };
  }
}

const RUNTIME_CONFIG_EVENT = 'sinjai-runtime-config-updated';
let runtimeFetchPromise: Promise<string> | null = null;

export function getGoogleMapsApiKey(): string {
  const buildEnvKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (buildEnvKey) return buildEnvKey;

  if (typeof window !== 'undefined') {
    const runtimeKey = String(
      window.__SINJAI_RUNTIME_CONFIG__?.googleMapsApiKey || ''
    ).trim();
    if (runtimeKey) return runtimeKey;
  }

  return '';
}

export async function fetchRuntimeGoogleMapsApiKey(): Promise<string> {
  const existing = getGoogleMapsApiKey();
  if (existing) return existing;

  if (typeof window === 'undefined') return '';

  if (!runtimeFetchPromise) {
    runtimeFetchPromise = fetch('/api/runtime-config', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) return '';
        const text = (await res.text()).trim();
        if (!text || text.startsWith('<')) return '';
        const data = JSON.parse(text);
        const key = String(data?.googleMapsApiKey || '').trim();
        if (key) {
          window.__SINJAI_RUNTIME_CONFIG__ = {
            ...(window.__SINJAI_RUNTIME_CONFIG__ || {}),
            googleMapsApiKey: key,
          };
          window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_EVENT));
        }
        return key;
      })
      .catch(() => '')
      .finally(() => {
        runtimeFetchPromise = null;
      });
  }

  return runtimeFetchPromise;
}

export function useGoogleMapsApiKey(): string {
  const [apiKey, setApiKey] = useState<string>(() => getGoogleMapsApiKey());

  useEffect(() => {
    const syncFromGlobal = () => {
      const latest = getGoogleMapsApiKey();
      if (latest) {
        setApiKey((prev) => (prev === latest ? prev : latest));
      }
    };

    syncFromGlobal();
    if (!getGoogleMapsApiKey()) {
      fetchRuntimeGoogleMapsApiKey().then((resolved) => {
        if (resolved) {
          setApiKey((prev) => (prev === resolved ? prev : resolved));
        }
      });
    }

    window.addEventListener(RUNTIME_CONFIG_EVENT, syncFromGlobal);
    return () => {
      window.removeEventListener(RUNTIME_CONFIG_EVENT, syncFromGlobal);
    };
  }, []);

  return apiKey;
}

if (typeof window !== 'undefined' && !getGoogleMapsApiKey()) {
  void fetchRuntimeGoogleMapsApiKey();
}

