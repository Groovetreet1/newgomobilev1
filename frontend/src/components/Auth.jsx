import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { KeyRound, Lock, LogIn, Mail, ShieldCheck, User, UserPlus } from 'lucide-react'
import { get, postJson, setToken } from '../api.js'
import { itemVariants } from '../motion.js'

export default function Auth({ onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [allowRegistration, setAllowRegistration] = useState(true)

  useEffect(() => {
    get('/api/auth/config')
      .then((data) => setAllowRegistration(Boolean(data?.allowRegistration)))
      .catch(() => {})
  }, [])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const body = mode === 'login'
        ? { email, password }
        : { name, email, password }
      const data = await postJson(path, body)
      setToken(data.token)
      onAuthenticated(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 22, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 22 }}
      >
        <motion.div className="auth-card__brand" variants={itemVariants}>
          <span className="auth-card__mark"><ShieldCheck size={22} /></span>
          <div>
            <strong>GoMobile Studio</strong>
            <span>Accès sécurisé à la suite Téléphonie &amp; Marketing</span>
          </div>
        </motion.div>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'auth-tab auth-tab--active' : 'auth-tab'}
            onClick={() => { setMode('login'); setError('') }}
          >
            <LogIn size={15} /> Connexion
          </button>
          {allowRegistration && (
            <button
              type="button"
              className={mode === 'register' ? 'auth-tab auth-tab--active' : 'auth-tab'}
              onClick={() => { setMode('register'); setError('') }}
            >
              <UserPlus size={15} /> Créer un compte
            </button>
          )}
        </div>

        <form onSubmit={submit}>
          {mode === 'register' && (
            <label className="auth-field">
              <span>Nom affiché</span>
              <div className="auth-field__input">
                <User size={16} />
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Votre nom"
                  autoComplete="name"
                />
              </div>
            </label>
          )}

          <label className="auth-field">
            <span>Adresse e-mail</span>
            <div className="auth-field__input">
              <Mail size={16} />
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="vous@exemple.com"
                autoComplete="email"
                required
              />
            </div>
          </label>

          <label className="auth-field">
            <span>Mot de passe</span>
            <div className="auth-field__input">
              <Lock size={16} />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="6 caractères minimum"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 6 : undefined}
              />
            </div>
          </label>

          {error && <p className="auth-error">{error}</p>}

          <motion.button
            type="submit"
            className="btn btn--primary auth-submit"
            disabled={busy}
            whileHover={busy ? undefined : { y: -2 }}
            whileTap={busy ? undefined : { scale: 0.98 }}
          >
            <KeyRound size={16} />
            {busy
              ? 'Patientez…'
              : mode === 'login'
                ? 'Se connecter'
                : 'Créer le compte'}
          </motion.button>
        </form>

        <p className="auth-note">
          {allowRegistration
            ? 'Les comptes sont stockés localement sur le serveur (mot de passe haché). La clé API GoMobile reste saisie dans l’application et n’est jamais enregistrée.'
            : 'L’inscription est réservée aux invitations envoyées par l’administrateur. Demandez-lui un lien d’invitation pour créer votre compte.'}
        </p>
      </motion.div>
    </div>
  )
}
