import { Injectable, computed, effect, signal } from '@angular/core';

export type ThemeId = 'minimal' | 'midnight' | 'bahi' | 'vivid' | 'sunset';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  tagline: string;
  dark: boolean;
  /** Browser UI colour (mobile address bar / PWA status bar). */
  chrome: string;
}

export const THEMES: ThemeOption[] = [
  { id: 'minimal', name: 'Clean Minimal', tagline: 'Calm, black & white, lots of space', dark: false, chrome: '#f4f5f7' },
  { id: 'midnight', name: 'Midnight', tagline: 'Deep navy with mint & coral', dark: true, chrome: '#0b1020' },
  { id: 'bahi', name: 'Bahi-Khata', tagline: 'Paper ledger with a maroon cover', dark: false, chrome: '#8a1c2b' },
  { id: 'vivid', name: 'Vivid', tagline: 'Bold indigo, playful and bright', dark: false, chrome: '#f3f1ff' },
  { id: 'sunset', name: 'Neon Sunset', tagline: 'Night-time purple with hot pink and orange', dark: true, chrome: '#120822' },
];

const KEY = 'udhaari_theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly themes = THEMES;
  readonly theme = signal<ThemeId>(this.initial());
  readonly current = computed(() => THEMES.find((t) => t.id === this.theme())!);

  constructor() {
    effect(() => {
      const t = this.current();
      document.documentElement.dataset['theme'] = t.id;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.chrome);
      try {
        localStorage.setItem(KEY, t.id);
      } catch {}
    });
  }

  set(id: ThemeId): void {
    this.theme.set(id);
  }

  private initial(): ThemeId {
    try {
      const saved = localStorage.getItem(KEY);
      if (THEMES.some((t) => t.id === saved)) return saved as ThemeId;
      if (saved === 'dark') return 'midnight'; // values from the old light/dark toggle
      if (saved === 'light') return 'minimal';
    } catch {}
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'midnight' : 'minimal';
  }
}
