// Theme token sync (respects host :root variables when embedded, applies system dark/light otherwise)
export const theme = {};

export function ensureStandaloneTheme() {
  if (getComputedStyle(document.documentElement).getPropertyValue('--background').trim()) return;
  const isLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  if (isLight) document.documentElement.classList.add('light');
  const tokens = isLight ? {
    '--background': '#f8fafc', '--content': '#f1f5f9', '--card': '#ffffff',
    '--border': '#cbd5e1', '--foreground': '#0f172a', '--muted-foreground': '#475569',
    '--primary': '#2563eb', '--primary-foreground': '#ffffff',
    '--chart-2': '#0284c7', '--chart-3': '#059669',
    '--success': '#16a34a', '--warning': '#d97706', '--error': '#dc2626',
  } : {
    '--background': '#0b1120', '--content': '#0f172a', '--card': '#131c31',
    '--border': '#25324d', '--foreground': '#e2e8f0', '--muted-foreground': '#94a3b8',
    '--primary': '#3b82f6', '--primary-foreground': '#f8fafc',
    '--chart-2': '#38bdf8', '--chart-3': '#10b981',
    '--success': '#22c55e', '--warning': '#f59e0b', '--error': '#ef4444',
  };
  Object.entries(tokens).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
}

export function readCssVar(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function readTheme() {
  const isLight = document.documentElement.classList.contains('light');
  Object.assign(theme, {
    isLight,
    bg: readCssVar('--background', isLight ? '#f8fafc' : '#0b1120'),
    card: readCssVar('--card', isLight ? '#ffffff' : '#131c31'),
    border: readCssVar('--border', isLight ? '#cbd5e1' : '#25324d'),
    fg: readCssVar('--foreground', isLight ? '#0f172a' : '#e2e8f0'),
    muted: readCssVar('--muted-foreground', isLight ? '#475569' : '#94a3b8'),
    job: readCssVar('--primary', '#3b82f6'),
    mem: readCssVar('--chart-2', '#38bdf8'),
    draw: readCssVar('--chart-3', '#10b981'),
    dma: readCssVar('--success', '#22c55e'),
    irq: readCssVar('--warning', '#f59e0b'),
    err: readCssVar('--error', '#ef4444'),
  });
  return theme;
}

ensureStandaloneTheme();
readTheme();
