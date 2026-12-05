import { createContext, useContext, useEffect, useState } from 'react'

const PipelineContext = createContext(null)

/**
 * In-memory bridge between "AVT → APT" and "Campagnes GoMobile".
 *
 * Everything here lives only in the React tree: switching tools keeps the
 * state, but a full browser reload clears it on purpose. The user re-runs the
 * AVT cleaning when the source files changed, so stale lists must not survive.
 * The API key is never written to storage either.
 */
const DEFAULT_API_BASE = 'https://api.gomobile.ma/api'

export function PipelineProvider({ children, navigate, initialApiKey = '', initialApiBase = '' }) {
  const [boaLists, setBoaLists] = useState([])

  // Drop leftovers from an older version that used sessionStorage/localStorage.
  useEffect(() => {
    try {
      localStorage.removeItem('gomo-studio-boa-lists')
      localStorage.removeItem('gomo-studio-prepared-lists')
      sessionStorage.removeItem('gomo-studio-boa-lists')
    } catch {
      // storage unavailable — nothing to clean
    }
  }, [])

  // Session state survives tool switches only (memory, no disk).
  // The API key is seeded from the admin dashboard configuration.
  const [campaignSession, setCampaignSession] = useState({
    apiKey: initialApiKey,
    apiBase: initialApiBase || DEFAULT_API_BASE,
  })

  useEffect(() => {
    setCampaignSession((current) => ({
      ...current,
      apiKey: initialApiKey || '',
      apiBase: initialApiBase || DEFAULT_API_BASE,
    }))
  }, [initialApiKey, initialApiBase])

  const persisted = (key, initial) => [
    campaignSession[key] === undefined ? initial : campaignSession[key],
    (value) => setCampaignSession((current) => ({
      ...current,
      [key]: typeof value === 'function'
        ? value(current[key] === undefined ? initial : current[key])
        : value,
    })),
  ]

  return (
    <PipelineContext.Provider value={{ boaLists, setBoaLists, navigate, persisted }}>
      {children}
    </PipelineContext.Provider>
  )
}

export function usePipeline() {
  return useContext(PipelineContext) || {
    boaLists: [],
    setBoaLists: () => {},
    navigate: () => {},
    persisted: (key, initial) => [initial, () => {}],
  }
}
