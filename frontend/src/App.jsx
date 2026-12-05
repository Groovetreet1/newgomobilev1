import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRightLeft,
  Building2,
  FileBarChart2,
  FileSpreadsheet,
  LogOut,
  Megaphone,
  UserCog,
} from 'lucide-react'
import Background from './components/Background.jsx'
import { PipelineProvider } from './PipelineContext.jsx'
import Auth from './components/Auth.jsx'
import Invite from './components/Invite.jsx'
import ToastProvider from './components/Toast.jsx'
import ThemeSwitch from './components/ThemeSwitch.jsx'
import { get, getToken, setToken } from './api.js'
import { pageVariants } from './motion.js'
import Eqdom from './tools/Eqdom.jsx'
import Avt from './tools/Avt.jsx'
import Agency from './tools/Agency.jsx'
import Campaigns from './tools/Campaigns.jsx'
import Report from './tools/Report.jsx'
import Admin from './tools/Admin.jsx'

const ADMIN_TOOL = {
  id: 'admin',
  label: 'Administration',
  short: 'Admin',
  icon: UserCog,
  title: 'Administration',
  subtitle: 'Comptes utilisateurs et invitations par e-mail',
  component: Admin,
}

const TOOLS = [
  {
    id: 'eqdom',
    label: 'EQDOM · Marketing',
    short: 'EQDOM',
    icon: FileSpreadsheet,
    title: 'EQDOM · Marketing',
    subtitle: 'Nettoyage et segmentation des fichiers de recouvrement',
    component: Eqdom,
  },
  {
    id: 'avt',
    label: 'AVT → APT',
    short: 'AVT → APT',
    icon: ArrowRightLeft,
    title: 'AVT → APT',
    subtitle: 'Nettoyage des contacts et génération des fichiers APT',
    component: Avt,
  },
  {
    id: 'agency',
    label: 'Traitement Agence',
    short: 'Agence',
    icon: Building2,
    title: 'Traitement Agence',
    subtitle: 'CAT · SAHAM · MAMDA · MAMDA API',
    component: Agency,
  },
  {
    id: 'campaigns',
    label: 'Campagnes GoMobile',
    short: 'Campagnes',
    icon: Megaphone,
    title: 'Campagnes GoMobile',
    subtitle: 'Planification et lancement de campagnes d’appels',
    component: Campaigns,
  },
  {
    id: 'report',
    label: 'IN_REPORT / IN_SVI',
    short: 'IN_REPORT',
    icon: FileBarChart2,
    title: 'IN_REPORT / IN_SVI',
    subtitle: 'Génération des fichiers de rapport et de SVI',
    component: Report,
  },
]

function BrandMark() {
  return (
    <svg className="brand__mark" viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="gomoGradient" x1="4" y1="4" x2="40" y2="40">
          <stop stopColor="#4F8CFF" />
          <stop offset="1" stopColor="#7C5CFF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="40" height="40" rx="13" fill="url(#gomoGradient)" opacity="0.16" />
      <rect x="2" y="2" width="40" height="40" rx="13" stroke="url(#gomoGradient)" strokeWidth="1.4" />
      <path
        d="M12 28.5V20.5M18.7 28.5V15.5M25.3 28.5V18.5M32 28.5V12.5"
        stroke="url(#gomoGradient)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="32" cy="12.5" r="2.7" fill="#F5B544" />
    </svg>
  )
}

function BackendStatus({ status }) {
  const labels = {
    checking: 'Connexion au backend…',
    online: 'Backend connecté',
    offline: 'Backend indisponible',
  }
  return (
    <span className={`status status--${status}`}>
      <span className="status__dot" />
      <span className="status__label">{labels[status]}</span>
    </span>
  )
}

function Shell({ user, onLogout, gomobileConfig }) {
  const [active, setActive] = useState('eqdom')
  const [hoveredTool, setHoveredTool] = useState(null)
  const [status, setStatus] = useState('checking')
  const configured = Boolean(gomobileConfig?.configured)
  const available = configured ? TOOLS : TOOLS.filter((tool) => tool.id !== 'campaigns')
  const tools = user?.isPrimaryAdmin ? [...available, ADMIN_TOOL] : available
  const current = tools.find((tool) => tool.id === active) || tools[0]
  const CurrentView = current.component

  useEffect(() => {
    let cancelled = false
    const check = async () => {
      try {
        const data = await get('/api/health')
        if (!cancelled) setStatus(data?.ok ? 'online' : 'offline')
      } catch {
        if (!cancelled) setStatus('offline')
      }
    }
    check()
    const interval = setInterval(check, 20000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  return (
    <PipelineProvider
      navigate={setActive}
      initialApiKey={gomobileConfig?.apiKey || ''}
      initialApiBase={gomobileConfig?.apiBase || ''}
    >
      <div className="app">
      <Background />

      <aside className="sidebar">
        <div className="brand">
          <BrandMark />
          <div className="brand__text">
            <strong>GoMobile Studio</strong>
            <span>Suite Téléphonie &amp; Marketing</span>
          </div>
        </div>

        <nav className="nav" aria-label="Outils">
          <span className="nav__caption">Outils</span>
          {tools.map((tool) => {
            const Icon = tool.icon
            const isActive = tool.id === active
            return (
              <button
                key={tool.id}
                type="button"
                className={`nav__item ${isActive ? 'nav__item--active' : ''}`}
                onClick={() => setActive(tool.id)}
                onMouseEnter={() => setHoveredTool(tool.id)}
                onMouseLeave={() => setHoveredTool(null)}
                onFocus={() => setHoveredTool(tool.id)}
                onBlur={() => setHoveredTool(null)}
                aria-label={tool.label}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-active-pill"
                    className="nav__pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <Icon size={18} className="nav__icon" aria-hidden="true" />
                <span className="nav__label">{tool.label}</span>
                <span className="nav__short">{tool.short}</span>
                <AnimatePresence>
                  {hoveredTool === tool.id && (
                    <motion.span
                      className="nav-tooltip"
                      role="tooltip"
                      initial={{ opacity: 0, x: -12, scale: 0.9 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -8, scale: 0.95 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>
                        <strong>{tool.label}</strong>
                        <small>{tool.subtitle}</small>
                      </span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            )
          })}
        </nav>

        <div className="sidebar__footer">
          <span className="sidebar__footer-dot" />
          <span className="sidebar__footer-user" title={user?.email || ''}>
            {user?.name || user?.email || 'Session'}
          </span>
          <button type="button" className="sidebar__logout" onClick={onLogout} title="Se déconnecter">
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar__titles">
            <h1>{current.title}</h1>
            <p>{current.subtitle}</p>
          </div>
          <div className="topbar__tools">
            <ThemeSwitch />
            <BackendStatus status={status} />
          </div>
        </header>

        <main className="content">
          <motion.div
            key={active}
            variants={pageVariants}
            initial="initial"
            animate="animate"
          >
            <CurrentView />
          </motion.div>
        </main>
      </div>
      </div>
    </PipelineProvider>
  )
}

function inviteTokenFromUrl() {
  const match = window.location.pathname.match(/^\/invite\/([^/]+)\/?$/)
  if (match) return decodeURIComponent(match[1])
  const query = new URLSearchParams(window.location.search).get('invite')
  return query || ''
}

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(true)
  const [inviteToken, setInviteToken] = useState(inviteTokenFromUrl)
  const [gomobileConfig, setGomobileConfig] = useState(null)

  const refreshGomobileConfig = useCallback(async () => {
    try {
      setGomobileConfig(await get('/api/gomobile/config'))
    } catch {
      setGomobileConfig(null)
    }
  }, [])

  useEffect(() => {
    if (user) refreshGomobileConfig()
    else setGomobileConfig(null)
  }, [user, refreshGomobileConfig])

  useEffect(() => {
    const changed = () => refreshGomobileConfig()
    window.addEventListener('gomo-gomobile-config-changed', changed)
    return () => window.removeEventListener('gomo-gomobile-config-changed', changed)
  }, [refreshGomobileConfig])

  useEffect(() => {
    let cancelled = false
    async function restore() {
      if (!getToken()) {
        if (!cancelled) setChecking(false)
        return
      }
      try {
        const data = await get('/api/auth/me')
        if (!cancelled) setUser(data.user || null)
      } catch {
        setToken('')
      } finally {
        if (!cancelled) setChecking(false)
      }
    }
    restore()

    const expired = () => setUser(null)
    window.addEventListener('gomo-auth-expired', expired)
    return () => {
      cancelled = true
      window.removeEventListener('gomo-auth-expired', expired)
    }
  }, [])

  function logout() {
    setToken('')
    setUser(null)
  }

  if (inviteToken) {
    return (
      <Invite
        token={inviteToken}
        onAuthenticated={(nextUser) => {
          setInviteToken('')
          setUser(nextUser)
        }}
      />
    )
  }

  if (checking) {
    return (
      <div className="auth-screen">
        <div className="auth-loading">Vérification de la session…</div>
      </div>
    )
  }

  if (!user) return <Auth onAuthenticated={setUser} />

  return (
    <ToastProvider>
      <Shell user={user} onLogout={logout} gomobileConfig={gomobileConfig} />
    </ToastProvider>
  )
}
