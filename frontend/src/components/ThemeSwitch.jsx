import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { applyTheme, getTheme, THEMES } from '../theme.js'

const ICONS = { sombre: Moon, ivoire: Sun }

export default function ThemeSwitch() {
  const [theme, setTheme] = useState(getTheme)

  function choose(id) {
    setTheme(applyTheme(id))
  }

  return (
    <div className="theme-switch" role="group" aria-label="Thème de l’interface">
      {THEMES.map((item) => {
        const Icon = ICONS[item.id]
        return (
          <button
            key={item.id}
            type="button"
            className={`theme-switch__btn ${theme === item.id ? 'theme-switch__btn--active' : ''}`}
            onClick={() => choose(item.id)}
            aria-pressed={theme === item.id}
            title={`Thème ${item.label}`}
          >
            <Icon size={14} />
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
