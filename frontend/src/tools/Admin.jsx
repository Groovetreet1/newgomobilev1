import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  CheckCheck,
  ChevronDown,
  Clipboard,
  ExternalLink,
  KeyRound,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCog,
  Users,
  Zap,
} from 'lucide-react'
import { del, get, postJson } from '../api.js'
import { Field, PasswordField, Toggle } from '../components/Field.jsx'
import { useToast } from '../components/Toast.jsx'
import { Chip, GhostButton, Notice, Panel, RunButton, SectionTitle } from '../components/ui.jsx'

const dateLabel = (value) => {
  if (!value) return '—'
  return new Date(Number(value) * 1000).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export default function Admin() {
  const toast = useToast()
  const [users, setUsers] = useState([])
  const [invites, setInvites] = useState([])
  const [allowRegistration, setAllowRegistration] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [expiresDays, setExpiresDays] = useState(7)
  const [sendEmail, setSendEmail] = useState(false)
  const [created, setCreated] = useState(null)
  const [auditCommand, setAuditCommand] = useState('')
  const [auditOutput, setAuditOutput] = useState('')
  const [terminalOpen, setTerminalOpen] = useState(() => {
    try {
      return localStorage.getItem('gomo-audit-open') === '1'
    } catch {
      return false
    }
  })
  const [terminalToken, setTerminalToken] = useState(() => {
    try {
      return sessionStorage.getItem('gomo-terminal-token') || ''
    } catch {
      return ''
    }
  })
  const [terminalUser, setTerminalUser] = useState('')
  const [terminalPass, setTerminalPass] = useState('')
  const [terminalError, setTerminalError] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  function toggleTerminal(value) {
    setTerminalOpen(value)
    try {
      localStorage.setItem('gomo-audit-open', value ? '1' : '0')
    } catch {
      // storage unavailable — session only
    }
  }
  const [gomobile, setGomobile] = useState(null)
  const [gomobileKey, setGomobileKey] = useState('')
  const [gomobileBase, setGomobileBase] = useState('')
  const [gomobileBusy, setGomobileBusy] = useState(false)
  const [gomobileError, setGomobileError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [usersData, invitesData, config, gomoConfig] = await Promise.all([
        get('/api/auth/users'),
        get('/api/auth/invites'),
        get('/api/auth/config'),
        get('/api/gomobile/config'),
      ])
      setUsers(usersData.users || [])
      setInvites(invitesData.invites || [])
      setAllowRegistration(Boolean(config.allowRegistration))
      setGomobile(gomoConfig)
      setGomobileBase(gomoConfig.apiBase || '')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function createInvite(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await postJson('/api/auth/invite', {
        email,
        name,
        expiresDays: Number(expiresDays) || 7,
        sendEmail,
      })
      setCreated(data)
      setInvites((current) => [data.invite, ...current])
      setEmail('')
      setName('')
      toast.success(
        data.emailSent
          ? 'Invitation créée et envoyée par e-mail.'
          : 'Invitation créée — copiez le lien pour l’envoyer.',
      )
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function revoke(token) {
    try {
      const data = await postJson(`/api/auth/invites/${encodeURIComponent(token)}/revoke`, {})
      setInvites((current) => current.map((item) => (item.token === token ? data.invite : item)))
      toast.info('Invitation révoquée.')
    } catch (err) {
      toast.error(err.message)
    }
  }

  async function copyLink(link) {
    try {
      await navigator.clipboard.writeText(new URL(link, window.location.origin).href)
      toast.success('Lien copié dans le presse-papiers.')
    } catch {
      toast.error('Copie impossible — sélectionnez le lien manuellement.')
    }
  }

  const configChanged = () => window.dispatchEvent(new CustomEvent('gomo-gomobile-config-changed'))

  async function saveGomobile(event) {
    event.preventDefault()
    setGomobileBusy(true)
    setGomobileError('')
    try {
      const data = await postJson('/api/gomobile/config', {
        apiKey: gomobileKey.trim() || gomobile?.apiKey || '',
        apiBase: gomobileBase.trim(),
      })
      setGomobile(data)
      setGomobileKey('')
      configChanged()
      toast.success('Clé API enregistrée — connexion GoMobile permanente active.')
    } catch (err) {
      setGomobileError(err.message)
    } finally {
      setGomobileBusy(false)
    }
  }

  async function testGomobile() {
    setGomobileBusy(true)
    setGomobileError('')
    try {
      const data = await postJson('/api/gomobile/config/test', {
        apiKey: gomobileKey.trim(),
        apiBase: gomobileBase.trim(),
      })
      toast.success(`${data.message}${data.user ? ` · ${data.user}` : ''}`)
    } catch (err) {
      setGomobileError(err.message)
    } finally {
      setGomobileBusy(false)
    }
  }

  async function clearGomobile() {
    setGomobileBusy(true)
    try {
      const data = await del('/api/gomobile/config')
      setGomobile(data)
      setGomobileKey('')
      setGomobileBase('')
      setGomobileError('')
      configChanged()
      toast.info('Clé supprimée — l’onglet Campagnes GoMobile est masqué.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setGomobileBusy(false)
    }
  }

  async function deleteAccount(email) {
    if (!window.confirm(`Supprimer le compte ${email} ?`)) return
    try {
      await del(`/api/auth/users/${encodeURIComponent(email)}`)
      toast.success(`Compte ${email} supprimé.`)
      await load()
    } catch (err) {
      toast.error(err.message)
    }
  }

  async function unlockTerminal(event) {
    event.preventDefault()
    setUnlocking(true)
    setTerminalError('')
    try {
      const data = await postJson('/api/auth/terminal/unlock', {
        username: terminalUser,
        password: terminalPass,
      })
      setTerminalToken(data.token)
      setTerminalPass('')
      try {
        sessionStorage.setItem('gomo-terminal-token', data.token)
      } catch {
        // session storage disabled — token stays in memory
      }
      toast.success('Console déverrouillée.')
    } catch (err) {
      setTerminalError(err.message)
    } finally {
      setUnlocking(false)
    }
  }

  async function runAudit(event) {
    event.preventDefault()
    const command = auditCommand.trim()
    if (!command) return
    try {
      let data
      try {
        data = await postJson('/api/auth/console', { command }, {
          headers: { 'X-Terminal-Token': terminalToken },
        })
      } catch (err) {
        if (err.message === 'Console verrouillée.') {
          setTerminalToken('')
          try { sessionStorage.removeItem('gomo-terminal-token') } catch { /* noop */ }
          toast.info('Session console expirée — reconnectez-vous.')
          return
        }
        throw err
      }
      if (data.cleared) {
        setAuditOutput('')
        setAuditCommand('')
        toast.info('Console effacée.')
        return
      }
      if (data.exit) {
        setTerminalToken('')
        setAuditOutput('')
        setAuditCommand('')
        setTerminalPass('')
        try { sessionStorage.removeItem('gomo-terminal-token') } catch { /* noop */ }
        toast.info('Session console fermée.')
        return
      }
      const block = `~$ ${command}\n${data.output || ''}`.trimEnd()
      setAuditOutput((current) => (current ? `${current}\n\n${block}` : block))
      setAuditCommand('')
      if (!data.ok) toast.error('Commande inconnue.')
    } catch (err) {
      setAuditOutput((current) => `${current || ''}\n\n~$ ${command}\n${err.message}`.trim())
      setAuditCommand('')
    }
  }

  return (
    <div className="admin-stack">
      <Panel>
        <SectionTitle
          eyebrow="Administration"
          title="Comptes & invitations"
          description="Créez un compte par invitation : l’utilisateur reçoit un lien, choisit son mot de passe puis accède au projet."
          action={<span className="section-badge section-badge--mint"><ShieldCheck size={14} /> Admin</span>}
        />

        {error && <Notice icon={ShieldCheck} tone="gold">{error}</Notice>}

        <Notice icon={ShieldCheck} tone="info">
          Inscription publique {allowRegistration ? 'activée' : 'désactivée'} — Définissez
          ALLOW_PUBLIC_REGISTER=0 dans l’environnement du backend pour n’autoriser que les invitations.
        </Notice>

        <div className="admin-stats">
          <div className="admin-stat">
            <Users size={17} />
            <span><strong>{users.length}</strong> compte(s)</span>
          </div>
          <div className="admin-stat">
            <MailPlus size={17} />
            <span><strong>{invites.filter((item) => !item.accepted && !item.revoked).length}</strong> invitation(s) active(s)</span>
          </div>
        </div>
      </Panel>

      <Panel>
        <SectionTitle
          eyebrow="Connexion GoMobile"
          title="Clé API GoMobile"
          description="Enregistrée sur le serveur et réutilisée partout : plus besoin de la saisir dans chaque outil. L’onglet Campagnes GoMobile n’apparaît que si une clé est configurée."
          action={
            <span className={`section-badge ${gomobile?.configured ? 'section-badge--mint' : ''}`}>
              <KeyRound size={14} /> {gomobile?.configured ? 'Connecté' : 'Non configuré'}
            </span>
          }
        />

        {gomobile?.configured && (
          <Notice icon={CheckCheck} tone="mint">
            Clé active {gomobile.maskedKey || ''} · base {gomobile.apiBase}
          </Notice>
        )}
        {gomobileError && <Notice icon={ShieldCheck} tone="gold">{gomobileError}</Notice>}

        <form className="form-grid form-grid--two" onSubmit={saveGomobile}>
          <PasswordField
            label="Clé API GoMobile"
            icon={KeyRound}
            value={gomobileKey}
            onChange={(event) => setGomobileKey(event.target.value)}
            placeholder={gomobile?.configured ? 'Laisser vide pour conserver la clé actuelle' : 'Clé API GoMobile'}
            autoComplete="off"
          />
          <Field
            label="URL de base"
            icon={ExternalLink}
            value={gomobileBase}
            onChange={(event) => setGomobileBase(event.target.value)}
            placeholder="https://api.gomobile.ma/api"
          />
          <div className="panel__actions">
            <RunButton
              type="submit"
              loading={gomobileBusy}
              icon={KeyRound}
              loadingLabel="Enregistrement…"
            >
              Enregistrer la clé
            </RunButton>
            <GhostButton icon={Zap} onClick={testGomobile} disabled={gomobileBusy}>
              Tester la connexion
            </GhostButton>
            {gomobile?.configured && (
              <button
                type="button"
                className="btn btn--icon btn--danger"
                onClick={clearGomobile}
                disabled={gomobileBusy}
                title="Supprimer la clé API"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        </form>
      </Panel>

      <Panel>
        <SectionTitle
          eyebrow="Étape 1"
          title="Inviter un utilisateur"
          description="Le lien est affiché ci-dessous ; envoyez-le par e-mail (ou cochez « Envoyer par e-mail » si SMTP est configuré)."
        />
        <form className="form-grid form-grid--two" onSubmit={createInvite}>
          <Field
            label="Adresse e-mail"
            icon={MailPlus}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="collaborateur@exemple.com"
            required
          />
          <Field
            label="Nom affiché (optionnel)"
            icon={UserCog}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nom de l’utilisateur"
          />
          <Field
            label="Expiration du lien (jours)"
            type="number"
            min={1}
            max={30}
            value={expiresDays}
            onChange={(event) => setExpiresDays(event.target.value)}
          />
          <Toggle
            label="Envoyer par e-mail"
            description="Nécessite SMTP_HOST dans l’environnement du backend."
            checked={sendEmail}
            onChange={setSendEmail}
          />
          <div className="panel__actions">
            <RunButton
              type="submit"
              loading={busy}
              icon={MailPlus}
              loadingLabel="Création de l’invitation…"
            >
              Créer l’invitation
            </RunButton>
            <GhostButton icon={RefreshCw} onClick={load} disabled={loading}>
              Actualiser
            </GhostButton>
          </div>
        </form>

        <AnimatePresence>
          {created && (
            <motion.div
              className="invite-created"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <CheckCheck size={17} />
              <div>
                <strong>Invitation prête pour {created.invite.email}</strong>
                <code>{new URL(created.link, window.location.origin).href}</code>
              </div>
              <button type="button" className="btn btn--ghost" onClick={() => copyLink(created.link)}>
                <Clipboard size={15} /> Copier
              </button>
              <a className="btn btn--ghost" href={created.link} target="_blank" rel="noreferrer">
                <ExternalLink size={15} /> Ouvrir
              </a>
            </motion.div>
          )}
        </AnimatePresence>
      </Panel>

      <Panel>
        <SectionTitle
          eyebrow="Étape 2"
          title="Invitations en cours"
          description="Une invitation peut être révoquée à tout moment, même après création du lien."
          action={<span className="section-badge">{invites.length}</span>}
        />
        {invites.length === 0 ? (
          <p className="table-empty">Aucune invitation pour le moment.</p>
        ) : (
          <div className="data-table admin-table">
            <table>
              <thead>
                <tr>
                  <th>E-mail</th>
                  <th>Nom</th>
                  <th>Expire le</th>
                  <th>Statut</th>
                  <th>Lien</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invites.map((invite) => (
                  <tr key={invite.token}>
                    <td>{invite.email}</td>
                    <td>{invite.name || '—'}</td>
                    <td>{dateLabel(invite.expiresAt)}</td>
                    <td>
                      {invite.revoked ? <Chip tone="red">Révoquée</Chip>
                        : invite.accepted ? <Chip tone="mint">Acceptée</Chip>
                          : Number(invite.expiresAt) < Date.now() / 1000
                            ? <Chip tone="gold">Expirée</Chip>
                            : <Chip tone="blue">Active</Chip>}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => copyLink(invite.token ? `/invite/${invite.token}` : '')}
                        title="Copier le lien d’invitation"
                      >
                        <Clipboard size={14} /> Copier
                      </button>
                    </td>
                    <td>
                      {!invite.revoked && (
                        <button
                          type="button"
                          className="btn btn--icon btn--danger"
                          onClick={() => revoke(invite.token)}
                          title="Révoquer l’invitation"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel>
        <SectionTitle
          eyebrow="Étape 3"
          title="Comptes créés"
          description="Tous les utilisateurs ayant accès à GoMobile Studio."
          action={<span className="section-badge">{users.length}</span>}
        />
        {users.length === 0 ? (
          <p className="table-empty">Aucun compte.</p>
        ) : (
          <div className="data-table admin-table">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>E-mail</th>
                  <th>Rôle</th>
                  <th>Créé le</th>
                  <th>Dernière activité</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.email}>
                    <td>{user.name || '—'}</td>
                    <td>{user.email}</td>
                    <td>
                      <Chip tone={user.role === 'admin' ? 'violet' : 'blue'}>
                        {user.role === 'admin' ? 'Administrateur' : 'Utilisateur'}
                      </Chip>
                    </td>
                    <td>{dateLabel(user.createdAt)}</td>
                    <td>{user.lastSeen || '—'}</td>
                    <td>
                      {user.role !== 'admin' && (
                        <button
                          type="button"
                          className="btn btn--icon btn--danger"
                          onClick={() => deleteAccount(user.email)}
                          title={`Supprimer ${user.email}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="terminal-dock">
        <AnimatePresence mode="wait" initial={false}>
          {terminalOpen ? (
            <motion.div
              key="terminal-open"
              className="terminal-dock__panel"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 18 }}
              transition={{ duration: 0.2 }}
            >
              <Panel className="admin-console terminal">
                <div className="terminal__bar">
                  <span className="terminal__dots"><i /><i /><i /></span>
                  <span className="terminal__title">root@gomo-studio — audit-shell</span>
                  <span className="terminal__tag">
                    {terminalToken ? 'SECURE · TTY1' : 'LOCKED · TTY1'}
                  </span>
                  <button
                    type="button"
                    className="terminal__collapse"
                    onClick={() => toggleTerminal(false)}
                    title="Masquer la console"
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
                <div className="terminal__screen">
                  {!terminalToken ? (
                    <form className="terminal__login" onSubmit={unlockTerminal}>
                      <span className="terminal__login-head">
                        <KeyRound size={14} /> AUTHENTIFICATION REQUISE
                      </span>
                      <input
                        className="terminal__login-input"
                        value={terminalUser}
                        onChange={(event) => setTerminalUser(event.target.value)}
                        placeholder="utilisateur"
                        aria-label="Utilisateur console"
                        autoComplete="off"
                      />
                      <input
                        type="password"
                        className="terminal__login-input"
                        value={terminalPass}
                        onChange={(event) => setTerminalPass(event.target.value)}
                        placeholder="mot de passe"
                        aria-label="Mot de passe console"
                        autoComplete="off"
                      />
                      {terminalError && <span className="terminal__error">{terminalError}</span>}
                      <button type="submit" className="terminal__unlock" disabled={unlocking}>
                        {unlocking ? 'VÉRIFICATION…' : 'DÉVERROUILLER ↵'}
                      </button>
                    </form>
                  ) : (
                    <>
                      <pre className="terminal__output">
                        {auditOutput || 'GOMO STUDIO AUDIT SHELL v1.0\nTapez "rh -v -destrib all users logs" pour lister les utilisateurs.\nTapez "clear" pour effacer la console.\nTapez "exit" pour fermer la session.'}
                        {'\n~$ '}
                        <span className="terminal__cursor" aria-hidden="true" />
                      </pre>
                      <form className="terminal__form" onSubmit={runAudit}>
                        <span className="terminal__prompt">~$</span>
                        <input
                          className="terminal__input"
                          value={auditCommand}
                          onChange={(event) => setAuditCommand(event.target.value)}
                          placeholder="rh -v -destrib all users logs"
                          aria-label="Commande console"
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <button type="submit" className="terminal__run" title="Exécuter la commande">
                          ↵
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </Panel>
            </motion.div>
          ) : (
            <motion.button
              key="terminal-pill"
              type="button"
              className="terminal-dock__pill"
              onClick={() => toggleTerminal(true)}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.18 }}
            >
              <Terminal size={15} />
              <span>AUDIT SHELL</span>
              <code>~$</code>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
