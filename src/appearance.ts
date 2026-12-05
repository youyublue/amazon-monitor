import { useLayoutEffect, useState } from 'react';

const appearanceKey = 'asin-diary:appearance';

export const appearanceOptions = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const;

type Appearance = (typeof appearanceOptions)[number][0];

export function useAppearance() {
  const root = document.documentElement;
  const [appearance, setAppearance] = useState<Appearance>(() => {
    let saved = root.dataset.appearance;
    if (!saved) {
      try { saved = localStorage.getItem(appearanceKey) ?? undefined; } catch { /* private mode */ }
    }
    return saved === 'dark' || saved === 'light' ? saved : 'system';
  });

  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      root.dataset.appearance = appearance;
      root.dataset.theme = appearance === 'system' ? (system.matches ? 'dark' : 'light') : appearance;
      const background = getComputedStyle(root).getPropertyValue('--bg').trim();
      if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
    };
    apply();
    if (appearance !== 'system') return;
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [appearance, root]);

  const chooseAppearance = (value: Appearance) => {
    setAppearance(value);
    try { localStorage.setItem(appearanceKey, value); } catch { /* private mode */ }
  };
  return [appearance, chooseAppearance] as const;
}
