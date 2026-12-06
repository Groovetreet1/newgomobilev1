/** Theme selection — persisted locally, applied to <html> before React mounts. */

const THEME_KEY = 'gomo-studio-theme'

export const THEMES = [
  { id: 'ivoire', label: 'Ivoire' },
  { id: 'sombre', label: 'Sombre' },
]

const DEFAULT_THEME = 'ivoire'

export function getTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.some((theme) => theme.id === saved) ? saved : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(id) {
  const theme = THEMES.some((item) => item.id === id) ? id : DEFAULT_THEME
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // storage disabled — the attribute still applies for this session
  }
  return theme
}

export function initTheme() {
  applyTheme(getTheme())
}
