/** Theme selection — persisted locally, applied to <html> before React mounts. */

const THEME_KEY = 'gomo-studio-theme'

export const THEMES = [
  { id: 'sombre', label: 'Sombre' },
  { id: 'ivoire', label: 'Ivoire' },
]

export function getTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.some((theme) => theme.id === saved) ? saved : 'sombre'
  } catch {
    return 'sombre'
  }
}

export function applyTheme(id) {
  const theme = THEMES.some((item) => item.id === id) ? id : 'sombre'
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
