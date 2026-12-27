import { useEffect, useState } from 'react';

function readStored(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed === null || parsed === undefined) return fallback;
    if (Array.isArray(fallback) !== Array.isArray(parsed)) return fallback;
    if (typeof fallback === 'object' && !Array.isArray(fallback)) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

// Persists a small JSON-able setting in localStorage. The state always works
// even when storage is blocked (private mode): writes are best-effort only.
export function useStoredState(key, fallback) {
  const [value, setValue] = useState(() => (
    typeof window === 'undefined' ? fallback : readStored(key, fallback)
  ));

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // localStorage unavailable — the in-memory state still works.
    }
  }, [key, value]);

  return [value, setValue];
}
