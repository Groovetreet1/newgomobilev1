/**
 * Tiny API helper. Every URL is relative so Vite's dev proxy and the
 * production nginx reverse-proxy behave identically.
 * The session token is attached to every call and never logged.
 */

const TOKEN_KEY = 'gomo-studio-token'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // storage disabled: in-memory only
  }
}

function authHeaders(extra = {}) {
  const token = getToken()
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

function handleUnauthorized(path, response, data) {
  // A 401 from GoMobile/admin API is NOT a logout: only our own auth
  // middleware uses these exact messages.
  if (response.status !== 401 || path.startsWith('/api/auth/')) return
  const detail = data?.detail || ''
  const appAuthMessages = [
    'Authentification requise.',
    'Session expirée.',
    'Session invalide.',
  ]
  if (appAuthMessages.includes(detail)) {
    setToken('')
    window.dispatchEvent(new CustomEvent('gomo-auth-expired'))
  }
}

async function parseResponse(path, response) {
  const type = response.headers.get('content-type') || ''
  let data

  if (type.includes('application/json')) {
    data = await response.json().catch(() => null)
  } else {
    data = await response.text().catch(() => '')
  }

  if (!response.ok) {
    handleUnauthorized(path, response, data)
    let detail = data?.detail ?? data?.message ?? data
    if (typeof detail !== 'string') {
      detail = `Erreur ${response.status}`
    }
    throw new Error(detail || `Erreur ${response.status}`)
  }

  return data
}

export async function get(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    method: 'GET',
    headers: authHeaders(options.headers || {}),
  })
  return parseResponse(path, response)
}

export async function postForm(path, formData, options = {}) {
  // Do NOT set Content-Type manually: the browser adds the multipart boundary.
  const response = await fetch(path, {
    ...options,
    method: 'POST',
    headers: authHeaders(options.headers || {}),
    body: formData,
  })
  return parseResponse(path, response)
}

export async function postJson(path, body, options = {}) {
  const response = await fetch(path, {
    ...options,
    method: 'POST',
    headers: authHeaders({
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    }),
    body: JSON.stringify(body),
  })
  return parseResponse(path, response)
}

export async function del(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    method: 'DELETE',
    headers: authHeaders(options.headers || {}),
  })
  return parseResponse(path, response)
}
