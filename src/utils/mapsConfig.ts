import { useCallback, useEffect, useState } from 'react';

declare global {
  interface Window {
    __SINJAI_RUNTIME_CONFIG__?: {
      googleMapsApiKey?: string;
    };
  }
}

const RUNTIME_CONFIG_EVENT = 'sinjai-runtime-config-updated';
let runtimeFetchPromise: Promise<string> | null = null;
let runtimeCheckCompleted = false;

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

async function fetchRuntimeConfigOnce(): Promise<{ key: string; definitive: boolean }> {
  if (typeof window === 'undefined') return { key: '', definitive: true };
  try {
    const endpoint = new URL('/api/runtime-config', window.location.origin).toString();
    const res = await fetch(endpoint, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { key: '', definitive: res.status === 404 };
    }
    const text = (await res.text()).trim();
    if (!text || text.startsWith('<')) {
      // Static hosting SPA fallback (no backend /api/runtime-config)
      return { key: '', definitive: true };
    }
    const data = JSON.parse(text);
    const key = String(data?.googleMapsApiKey || '').trim();
    return { key, definitive: true };
  } catch {
    return { key: '', definitive: false };
  }
}

export async function fetchRuntimeGoogleMapsApiKey(force = false): Promise<string> {
  const existing = getGoogleMapsApiKey();
  if (existing && !force) {
    runtimeCheckCompleted = true;
    return existing;
  }

  if (typeof window === 'undefined') {
    runtimeCheckCompleted = true;
    return '';
  }

  if (!runtimeFetchPromise || force) {
    runtimeFetchPromise = (async () => {
      const delays = [0, 450, 1200];
      for (let i = 0; i < delays.length; i++) {
        if (delays[i] > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, delays[i]));
        }
        const { key, definitive } = await fetchRuntimeConfigOnce();
        if (key) {
          window.__SINJAI_RUNTIME_CONFIG__ = {
            ...(window.__SINJAI_RUNTIME_CONFIG__ || {}),
            googleMapsApiKey: key,
          };
          runtimeCheckCompleted = true;
          window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_EVENT));
          return key;
        }
        if (definitive && i === 0) {
          // Endpoint responded cleanly with empty key or static HTML fallback
          break;
        }
      }
      runtimeCheckCompleted = true;
      window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_EVENT));
      return '';
    })().finally(() => {
      runtimeFetchPromise = null;
    });
  }

  return runtimeFetchPromise;
}

export function useGoogleMapsConfig(): {
  apiKey: string;
  isResolving: boolean;
  refreshConfig: () => Promise<void>;
} {
  const [apiKey, setApiKey] = useState<string>(() => getGoogleMapsApiKey());
  const [isResolving, setIsResolving] = useState<boolean>(
    () => !getGoogleMapsApiKey() && !runtimeCheckCompleted
  );

  useEffect(() => {
    const syncFromGlobal = () => {
      const latest = getGoogleMapsApiKey();
      if (latest) {
        setApiKey((prev) => (prev === latest ? prev : latest));
        setIsResolving(false);
      } else if (runtimeCheckCompleted) {
        setIsResolving(false);
      }
    };

    syncFromGlobal();
    if (!getGoogleMapsApiKey()) {
      setIsResolving(true);
      fetchRuntimeGoogleMapsApiKey().then((resolved) => {
        if (resolved) {
          setApiKey((prev) => (prev === resolved ? prev : resolved));
        }
        setIsResolving(false);
      });
    }

    window.addEventListener(RUNTIME_CONFIG_EVENT, syncFromGlobal);
    return () => {
      window.removeEventListener(RUNTIME_CONFIG_EVENT, syncFromGlobal);
    };
  }, []);

  const refreshConfig = useCallback(async () => {
    setIsResolving(true);
    try {
      const resolved = await fetchRuntimeGoogleMapsApiKey(true);
      if (resolved) {
        setApiKey(resolved);
      }
    } finally {
      setIsResolving(false);
    }
  }, []);

  return { apiKey, isResolving, refreshConfig };
}

export function useGoogleMapsApiKey(): string {
  return useGoogleMapsConfig().apiKey;
}

if (typeof window !== 'undefined' && !getGoogleMapsApiKey()) {
  void fetchRuntimeGoogleMapsApiKey();
}
