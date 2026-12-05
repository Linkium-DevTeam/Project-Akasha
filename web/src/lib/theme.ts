import { useCallback, useEffect, useState } from 'react';

export type Scheme = 'light' | 'dark';
export type AccentMood = 'aether' | 'sakura' | 'jade' | 'amber';

export interface AccentMoodOption {
  id: AccentMood;
  label: string;
  en: string;
  swatch: string;
}

export const ACCENT_MOODS: AccentMoodOption[] = [
  { id: 'aether', label: '群青蓝', en: 'Cobalt', swatch: '#3b5bdb' },
  { id: 'sakura', label: '绯朱红', en: 'Carmine', swatch: '#c2255c' },
  { id: 'jade', label: '青瓷绿', en: 'Celadon', swatch: '#087f5b' },
  { id: 'amber', label: '赤赭金', en: 'Ochre', swatch: '#b45309' },
];

const STORAGE_KEY = 'color-scheme';
const ACCENT_STORAGE_KEY = 'akasha-accent';

const THEME_COLORS: Record<Scheme, string> = {
  light: '#f6f5f0',
  dark: '#0c0d11',
};

function isAccentMood(v: string | null): v is AccentMood {
  return v === 'aether' || v === 'sakura' || v === 'jade' || v === 'amber';
}

export function getSystemScheme(): Scheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getStoredScheme(): Scheme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function getResolvedScheme(): Scheme {
  return getStoredScheme() ?? getSystemScheme();
}

export function applyColorScheme(stored: Scheme | null): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
  const themeMetas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (stored) {
    themeMetas.forEach((m) => {
      m.removeAttribute('media');
      m.content = THEME_COLORS[stored];
    });
  } else if (themeMetas.length >= 2) {
    themeMetas[0].setAttribute('media', '(prefers-color-scheme: light)');
    themeMetas[0].content = THEME_COLORS.light;
    themeMetas[1].setAttribute('media', '(prefers-color-scheme: dark)');
    themeMetas[1].content = THEME_COLORS.dark;
  }
}

/**
 * Two-state color-scheme toggle:
 * - Target = opposite of currently rendered scheme.
 * - If target differs from system preference, persist it literally.
 * - If target matches system preference, remove stored value so OS changes apply again.
 */
export function toggleColorScheme(): Scheme {
  const current = getResolvedScheme();
  const target: Scheme = current === 'dark' ? 'light' : 'dark';
  const system = getSystemScheme();
  const nextStored: Scheme | null = target === system ? null : target;

  try {
    if (nextStored) localStorage.setItem(STORAGE_KEY, nextStored);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Still apply in-memory even if storage is blocked.
  }

  applyColorScheme(nextStored);
  return target;
}

export function useColorScheme(): { scheme: Scheme; toggle: () => void } {
  const [scheme, setScheme] = useState<Scheme>(() => getResolvedScheme());

  useEffect(() => {
    const sync = () => {
      const stored = getStoredScheme();
      applyColorScheme(stored);
      setScheme(stored ?? getSystemScheme());
    };

    sync();

    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      setScheme(getResolvedScheme());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) sync();
    };

    mql.addEventListener('change', onMediaChange);
    window.addEventListener('storage', onStorage);
    return () => {
      mql.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggle = useCallback(() => {
    const next = toggleColorScheme();
    setScheme(next);
  }, []);

  return { scheme, toggle };
}

export function getStoredAccent(): AccentMood {
  try {
    const v = localStorage.getItem(ACCENT_STORAGE_KEY);
    return isAccentMood(v) ? v : 'aether';
  } catch {
    return 'aether';
  }
}

export function applyAccentMood(mood: AccentMood): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.accent = mood;
  }
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, mood);
  } catch {
    // Ignore storage failures in private browsing.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('akasha:accent-change', { detail: mood }));
  }
}

export function useAccentMood(): { accent: AccentMood; setAccent: (mood: AccentMood) => void } {
  const [accent, setAccentState] = useState<AccentMood>(() => getStoredAccent());

  useEffect(() => {
    const sync = () => {
      const stored = getStoredAccent();
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.accent = stored;
      }
      setAccentState(stored);
    };
    sync();

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === ACCENT_STORAGE_KEY) sync();
    };
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<AccentMood>).detail;
      if (detail) setAccentState(detail);
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('akasha:accent-change', onCustom);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('akasha:accent-change', onCustom);
    };
  }, []);

  const setAccent = useCallback((mood: AccentMood) => {
    applyAccentMood(mood);
    setAccentState(mood);
  }, []);

  return { accent, setAccent };
}
