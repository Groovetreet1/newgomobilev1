import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, KeyRound, Lock, Mail, ShieldCheck, User } from 'lucide-react'
import { get, postJson, setToken } from '../api.js'
import { itemVariants } from '../motion.js'

/**
 * Invitation page reached from the emailed link /invite/<token>.
 * The invitee checks the email address, then chooses their own password.
 */
export default function Invite({ token, onAuthenticated }) {
  const [info, setInfo] = useState(null)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    get(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((data) => {
        if (cancelled) return
        setInfo(data.invite)
        setName(data.invite?.name || '')
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  async function submit(event) {
    event.preventDefault()
    if (password !== confirm) {
      setError('Les mots de passe ne correspondent pas.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const data = await postJson(`/api/auth/invite/${encodeURIComponent(token)}/accept`, {
        name,
        password,
      })
      setToken(data.token)
      window.history.replaceState({}, '', '/')
      onAuthenticated(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const expired = info && Number(info.expiresAt) < Date.now() / 1000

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
            <span>Invitation à créer votre compte</span>
          </div>
        </motion.div>

        {loading ? (
          <p className="auth-note">Vérification de l’invitation…</p>
        ) : info ? (
          <form onSubmit={submit}>
            <div className="invite-email">
              <span className="invite-email__icon"><Mail size={17} /></span>
              <span>
                <small>Cette invitation est destinée à</small>
                <strong>{info.email}</strong>
              </span>
              {info.accepted && <span className="chip chip--gold">Déjà utilisée</span>}
              {info.revoked && <span className="chip chip--red">Révoquée</span>}
              {expired && <span className="chip chip--red">Expirée</span>}
            </div>

            <label className="auth-field">
              <span>Votre nom affiché</span>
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

            <label className="auth-field">
              <span>Choisissez un mot de passe</span>
              <div className="auth-field__input">
                <Lock size={16} />
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="6 caractères minimum"
                  autoComplete="new-password"
                  required
                  minLength={6}
                />
              </div>
            </label>

            <label className="auth-field">
              <span>Confirmez le mot de passe</span>
              <div className="auth-field__input">
                <CheckCircle2 size={16} />
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Répétez le mot de passe"
                  autoComplete="new-password"
                  required
                  minLength={6}
                />
              </div>
            </label>

            {error && <p className="auth-error">{error}</p>}

            <motion.button
              type="submit"
              className="btn btn--primary auth-submit"
              disabled={busy || info.accepted || info.revoked || expired}
              whileHover={busy ? undefined : { y: -2 }}
              whileTap={busy ? undefined : { scale: 0.98 }}
            >
              <KeyRound size={16} />
              {busy ? 'Création du compte…' : 'Créer mon compte et accéder'}
            </motion.button>
          </form>
        ) : (
          <>
            <p className="auth-error">{error || 'Invitation introuvable.'}</p>
            <a className="btn btn--ghost auth-submit" href="/">
              Retour à la connexion
            </a>
          </>
        )}

        <p className="auth-note">
          L’accès est réservé aux personnes invitées. Votre mot de passe est haché sur le serveur
          et n’est jamais stocké en clair.
        </p>
      </motion.div>
    </div>
  )
}
