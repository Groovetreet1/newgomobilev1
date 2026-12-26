import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  CircleCheck,
  Clock3,
  Copy,
  Download,
  FileSpreadsheet,
  Hash,
  Layers3,
  ListChecks,
  Loader2,
  Plus,
  PlugZap,
  Rocket,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Workflow,
  X,
  XCircle,
} from 'lucide-react'
import { get, postForm, postJson } from '../api.js'
import { usePipeline } from '../PipelineContext.jsx'
import { containerVariants, itemVariants, listVariants, rowVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Field, { Toggle } from '../components/Field.jsx'
import Dropzone from '../components/Dropzone.jsx'
import {
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  Panel,
  RunButton,
  SectionTitle,
} from '../components/ui.jsx'
import { DataTable, DownloadList, StatsGrid } from '../components/ResultPanel.jsx'

const STEPS = [
  { number: 1, label: 'Connexion', icon: PlugZap },
  { number: 2, label: 'Listes', icon: FileSpreadsheet },
  { number: 3, label: 'Vérification', icon: ListChecks },
  { number: 4, label: 'Planification & options', icon: Settings2 },
  { number: 5, label: 'Lancement', icon: Rocket },
]

// Variant labels (not plain objects) so nested Panels inherit "show"/"exit".
const STEP_VARIANTS = {
  hidden: { opacity: 0, x: -14 },
  show: { opacity: 1, x: 0, transition: { duration: 0.24 } },
  exit: { opacity: 0, x: 14, transition: { duration: 0.18 } },
}

const DEFAULT_OPTIONS = {
  activate: true,
  cleanFiles: true,
  skipPast: true,
  shiftPastRetries: false,
  allowDuplicate: false,
  createCampaigns: true,
  createEmpty: false,
  enableAmd: true,
  retryOnVoicemail: false,
  recordCall: false,
}

const OPTION_FIELDS = [
  { key: 'activate', label: 'Activer les campagnes après création' },
  { key: 'cleanFiles', label: 'Nettoyer les numéros & dédupliquer' },
  { key: 'skipPast', label: 'Ignorer les relances déjà passées' },
  { key: 'shiftPastRetries', label: 'Décaler les relances ratées (garder 3 tentatives)' },
  { key: 'allowDuplicate', label: 'Autoriser un doublon de campagne' },
  { key: 'createCampaigns', label: 'Créer les campagnes' },
  { key: 'createEmpty', label: 'Créer la campagne si audience vide' },
  { key: 'enableAmd', label: 'Détection répondeur (AMD)' },
  { key: 'retryOnVoicemail', label: 'Réessayer si répondeur' },
  { key: 'recordCall', label: 'Enregistrer les appels' },
]

function Stepper({ step, user, catalogue, preparedLists, boaLists, checked, confirmed, runResult, onNavigate }) {
  return (
    <motion.div className="stepper" variants={itemVariants}>
      {STEPS.map((item, index) => {
        const Icon = item.icon
        const done =
          (item.number === 1 && !!user) ||
          (item.number === 2 && preparedLists.length > 0) ||
          (item.number === 3 && !!checked) ||
          (item.number === 4 && !!confirmed) ||
          (item.number === 5 && !!runResult)
        const active = step === item.number
        const reachable =
          item.number === 1 ||
          (item.number === 2 && !!user && !!catalogue) ||
          (item.number === 3 && preparedLists.length > 0) ||
          (item.number === 4 && preparedLists.length > 0) ||
          (item.number === 5 && !!checked && preparedLists.some((list) => list.included))
        return (
          <div className="stepper__item" key={item.number}>
            <button
              type="button"
              className={`stepper__btn ${active ? 'stepper__btn--active' : ''} ${done ? 'stepper__btn--done' : ''}`}
              disabled={!reachable}
              onClick={() => reachable && onNavigate(item.number)}
            >
              {active && (
                <motion.span
                  layoutId="campaign-step-pill"
                  className="stepper__pill"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                />
              )}
              <span className="stepper__circle">
                {done ? <Check size={15} /> : <Icon size={16} />}
              </span>
              <span className="stepper__text">
                <small>Étape {item.number}</small>
                <strong>{item.label}</strong>
              </span>
            </button>
            {index < STEPS.length - 1 && <span className={`stepper__line ${done ? 'stepper__line--done' : ''}`} />}
          </div>
        )
      })}
    </motion.div>
  )
}

function ChipsGroup({ title, icon: Icon, items, selected, onSelect, labelKey, multiple = false }) {
  return (
    <div className="catalogue-group">
      <div className="catalogue-group__head">
        <Icon size={16} />
        <strong>{title}</strong>
        <span>{items.length}</span>
      </div>
      {items.length ? (
        <div className="chip-cloud">
          {items.map((item, index) => {
            const id = String(item.id ?? '')
            const value = labelKey === 'number' ? String(item.number ?? '') : String(item.name ?? id)
            const isSelected = multiple
              ? (Array.isArray(selected) ? selected.includes(id) : false)
              : selected === id
            return (
              <motion.button
                key={`${id}-${index}`}
                type="button"
                className={`select-chip ${isSelected ? 'select-chip--active' : ''}`}
                onClick={() => onSelect(id, value)}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
              >
                <span className="select-chip__dot" />
                {value}
                {isSelected && <Check size={13} />}
              </motion.button>
            )
          })}
        </div>
      ) : (
        <p className="muted">Aucun élément disponible.</p>
      )}
    </div>
  )
}

function InlineError({ message }) {
  if (!message) return null
  return (
    <motion.div className="inline-error" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
      <AlertCircle size={16} /> {message}
    </motion.div>
  )
}

function PreparedListCard({ list, flows, onUpdate, onRemove }) {
  const stats = list.stats || {}
  const retries = Array.isArray(list.retries) ? list.retries : [14, 16.5]
  const [expanded, setExpanded] = useState(false)
  const flowName = flows.find((flow) => flow.id === list.flowId)?.name || ''

  function updateRetry(index, value) {
    const next = [...retries]
    next[index] = value
    onUpdate({ retries: next })
  }

  return (
    <motion.div
      layout
      className="catalogue-group"
      style={{ borderColor: list.included ? undefined : 'rgba(255, 255, 255, 0.06)' }}
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: list.included ? 1 : 0.68, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 20, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 280, damping: 24 }}
    >
      <div className="catalogue-group__head">
        <FileSpreadsheet size={16} />
        <strong title={list.name}>{list.name}</strong>
        {list.dateSuffix && <Chip tone="violet">{list.dateSuffix}</Chip>}
        {!expanded && (
          <>
            <span className="catalogue-group__inline" title={list.audienceName}>{list.audienceName}</span>
            <span className="catalogue-group__inline catalogue-group__inline--muted">{flowName || 'flux manquant'}</span>
          </>
        )}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            marginLeft: 'auto',
            fontSize: 11,
            color: '#d6e0f7',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={!!list.included}
            onChange={(event) => onUpdate({ included: event.target.checked })}
            style={{ accentColor: '#4f8cff' }}
          />
          Inclure
        </label>
        {onRemove && (
          <motion.button
            type="button"
            className="btn btn--ghost btn--icon btn--danger"
            onClick={onRemove}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            aria-label={`Supprimer la liste ${list.name}`}
            title="Supprimer cette liste"
          >
            <Trash2 size={15} />
          </motion.button>
        )}
        <motion.button
          type="button"
          className="btn btn--ghost btn--icon"
          onClick={() => setExpanded((value) => !value)}
          aria-label={expanded ? 'Masquer les détails' : 'Afficher les détails'}
          title={expanded ? 'Masquer les détails' : 'Modifier flux, audience, horaires…'}
        >
          <motion.span animate={{ rotate: expanded ? 180 : 0 }}>
            <ChevronDown size={16} />
          </motion.span>
        </motion.button>
      </div>

      {!expanded && (
        <div className="catalogue-group__summary">
          <span>{stats.rows_in ?? 0} entrées</span>
          <strong className="mint">· {stats.rows_out ?? 0} valides</strong>
          <span>· {stats.invalid ?? 0} invalides</span>
          <span>· {stats.duplicates ?? 0} doublons</span>
        </div>
      )}

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            className="result-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22 }}
          >
            <StatsGrid
              stats={[
                { label: 'Entrées', value: stats.rows_in ?? 0, tone: 'blue', icon: Layers3 },
                { label: 'Valides', value: stats.rows_out ?? 0, tone: 'mint', icon: CheckCheck },
                { label: 'Invalides', value: stats.invalid ?? 0, tone: 'red', icon: XCircle },
                { label: 'Doublons', value: stats.duplicates ?? 0, tone: 'gold', icon: Copy },
              ]}
            />
            {(list.headers || []).length > 0 && (
              <div className="info-chips" style={{ marginTop: 12, marginBottom: 0 }}>
                {list.headers.map((header) => (
                  <span className="info-chip" key={header}>
                    <strong>{String(header)}</strong>
                  </span>
                ))}
              </div>
            )}
            <div className="form-grid form-grid--two" style={{ marginTop: 10 }}>
              <Field
                label="Flux"
                as="select"
                icon={Workflow}
                value={list.flowId || ''}
                onChange={(event) => onUpdate({ flowId: event.target.value })}
              >
                <option value="">— Choisir un flux —</option>
                {flows.map((flow) => (
                  <option key={flow.id} value={flow.id}>{flow.name}</option>
                ))}
              </Field>
              <Field
                label="Nom de l’audience"
                icon={Users}
                value={list.audienceName || ''}
                onChange={(event) => onUpdate({ audienceName: event.target.value })}
              />
              <Field
                label="Heure de lancement"
                icon={Clock3}
                type="number"
                min="0"
                max="23"
                value={list.hour}
                onChange={(event) => onUpdate({ hour: event.target.value })}
                hint="Format 24 h (0 – 23)"
              />
              <div className="field-block" style={{ marginTop: 0 }}>
                <span className="field__label">Relances (heures)</span>
                <div className="retries">
                  {retries.map((retry, index) => (
                    <div className="retry-item" key={index}>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={retry}
                        onChange={(event) => updateRetry(index, event.target.value)}
                        aria-label={`Relance ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {list.file?.url && (
              <motion.a
                className="link-button"
                href={list.file.url}
                download={list.file.name}
                style={{ marginTop: 12 }}
                whileHover={{ y: -2 }}
              >
                <Download size={14} /> Télécharger la liste préparée
              </motion.a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

function stepLabel(item) {
  if (typeof item === 'string') return item
  return item?.label || item?.message || 'Étape'
}

function stepDetail(item) {
  if (typeof item === 'string') return ''
  return item?.detail || item?.description || ''
}

export default function Campaigns() {
  const { boaLists, setBoaLists, persisted } = usePipeline()

  // Session retained in memory across tool switches (no disk, no logs).
  const [step, setStep] = persisted('step', 1)

  // Étape 1 — Connexion et catalogue
  const [apiKey] = persisted('apiKey', '')
  const [apiBase] = persisted('apiBase', 'https://api.gomobile.ma/api')
  const [apiConfig, setApiConfig] = useState(null)
  const autoConnected = useRef(false)
  const [testing, setTesting] = useState(false)
  const [user, setUser] = persisted('user', null)
  const [testError, setTestError] = useState('')
  const [catalogue, setCatalogue] = persisted('catalogue', null)
  const [loadingCatalogue, setLoadingCatalogue] = useState(false)
  const [catalogueOpen, setCatalogueOpen] = useState(false)
  const [catalogueError, setCatalogueError] = useState('')
  const [selection, setSelection] = persisted('selection', { audience: '', flow: '', did: '' })
  const [operationBusy, setOperationBusy] = useState(false)
  const [operationResult, setOperationResult] = useState(null)
  const [operationError, setOperationError] = useState('')

  // Étape 2 — Préparation des listes
  const [files, setFiles] = useState([])
  const [phoneColumn, setPhoneColumn] = useState('TEL_GSM')
  const [clean, setClean] = useState(true)
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState('')
  const [preparedLists, setPreparedLists] = persisted('preparedLists', [])

  // Étape 3 — Vérification des doublons
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [checkResult, setCheckResult] = useState(null)

  // Étape 4 — Options
  const [options, setOptions] = useState({ ...DEFAULT_OPTIONS })
  const [didIds, setDidIds] = useState([])
  const [didManual, setDidManual] = useState('')
  const [timeoutMs, setTimeoutMs] = useState('30000')
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [scheduleDate, setScheduleDate] = useState(() => {
    const now = new Date() // J0 by default — the user adjusts the hour/date as needed
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })
  const [confirmed, setConfirmed] = useState(false)

  // Étape 5 — Lancement avancé
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState('')
  const [runResult, setRunResult] = useState(null)

  // Mode simple (historique)
  const [simpleOpen, setSimpleOpen] = useState(false)
  const [listName, setListName] = useState('')
  const [audienceName, setAudienceName] = useState('')
  const [flowId, setFlowId] = useState('')
  const [didId, setDidId] = useState('')
  const [hour, setHour] = useState('10')
  const [retries, setRetries] = useState([14, 16.5])
  const [contactsText, setContactsText] = useState('')
  const [activate, setActivate] = useState(true)
  const [launching, setLaunching] = useState(false)
  const [launchResult, setLaunchResult] = useState(null)
  const [launchError, setLaunchError] = useState('')

  const toast = useToast()
  const flows = catalogue?.flows || []
  const includedLists = preparedLists.filter((item) => item.included)
  const includedNames = includedLists
    .map((item) => String(item.audienceName || '').trim())
    .filter(Boolean)
  const checkRows = (checkResult?.rows || []).map((row) => [
    row.name,
    row.audiences ?? 0,
    row.campaigns ?? 0,
    row.statuses || row.error || '—',
  ])
  const hasExisting = (checkResult?.rows || []).some(
    (row) => Number(row.audiences) > 0 || Number(row.campaigns) > 0,
  )
  const resultRows = (runResult?.results || []).map((item) => [
    item.name,
    item.audience,
    item.campaignId,
    item.flow,
    item.startAt,
    item.status,
  ])
  const manualDidIds = didManual
    .split(/[\s,;]+/)
    .map((value) => value.trim())
    .filter(Boolean)
  const allDidIds = Array.from(new Set([...didIds, ...manualDidIds]))

  // Flow auto-suggestion: same scoring as gomobile.py (ACTIVATION → flow Activation…).
  useEffect(() => {
    if (!catalogue?.flows?.length || !preparedLists.length) return
    let cancelled = false
    async function assign() {
      const updates = []
      for (const list of preparedLists) {
        if (list.flowId) continue
        try {
          const data = await postJson('/api/campaigns/suggest-flow', {
            audienceName: list.audienceName || '',
            flows: catalogue.flows,
          })
          if (data?.flowId) updates.push([list.key, data.flowId])
        } catch {
          // Keep the manual selector available if suggestion fails.
        }
      }
      if (cancelled || !updates.length) return
      setPreparedLists((current) => current.map((list) => {
        const hit = updates.find(([key]) => key === list.key)
        return hit ? { ...list, flowId: hit[1] } : list
      }))
    }
    assign()
    return () => { cancelled = true }
  }, [catalogue, preparedLists])

  // DID from the GoMobile platform: preselect the first available number.
  useEffect(() => {
    if (!catalogue?.dids?.length || didIds.length > 0) return
    const first = catalogue.dids.find((item) => item.id) || catalogue.dids[0]
    if (first?.id) setDidIds([first.id])
  }, [catalogue])

  // The key comes from the admin dashboard: fetch its masked summary only.
  useEffect(() => {
    get('/api/gomobile/config').then(setApiConfig).catch(() => {})
  }, [])

  // Automatic connection with the saved key — no credential entry here.
  useEffect(() => {
    if (autoConnected.current || !apiKey.trim() || user) return
    autoConnected.current = true
    testConnection()
  }, [apiKey, user])

  async function testConnection() {
    if (!apiKey.trim() || !apiBase.trim()) {
      setTestError('Clé API non configurée — ajoutez-la dans l’onglet Administration.')
      return
    }
    setTesting(true)
    setTestError('')
    try {
      const data = await postJson('/api/campaigns/test', { apiKey: apiKey.trim(), apiBase: apiBase.trim() })
      setUser(data.user || {})
      toast.success(data.message || 'Connexion établie.')
      // Catalogue reloaded right after login: no extra click needed.
      await loadCatalogue({ silent: true })
    } catch (err) {
      setTestError(err.message)
      toast.error(err.message)
    } finally {
      setTesting(false)
    }
  }

  async function loadCatalogue(opts = {}) {
    const { silent = false, goToLists = false } = opts || {}
    setLoadingCatalogue(true)
    setCatalogueError('')
    try {
      const data = await postJson('/api/campaigns/catalog', { apiKey: apiKey.trim(), apiBase: apiBase.trim() })
      setCatalogue(data)
      if (!silent) toast.success('Catalogue chargé avec succès.')
      if (goToLists) setStep(2)
      return data
    } catch (err) {
      setCatalogueError(err.message)
      if (!silent) toast.error(err.message)
      return null
    } finally {
      setLoadingCatalogue(false)
    }
  }

  async function runOperation(action) {
    if (!apiKey.trim()) {
      toast.error('Clé API non configurée — ajoutez-la dans l’onglet Administration.')
      return
    }
    setOperationBusy(true)
    setOperationError('')
    setOperationResult(null)
    try {
      const data = await postJson('/api/campaigns/api-operation', {
        apiKey: apiKey.trim(),
        apiBase: apiBase.trim(),
        action,
        filters: {},
      })
      setOperationResult(data)
      if (action === 'disconnect') {
        setUser(null)
        setCatalogue(null)
        setStep(1)
        toast.success('Session GoMobile déconnectée.')
      } else {
        toast.success(`Opération « ${action} » terminée.`)
      }
    } catch (err) {
      setOperationError(err.message)
      toast.error(err.message)
    } finally {
      setOperationBusy(false)
    }
  }

  async function prepareLists() {
    if (!files.length) {
      setPrepareError('Ajoutez au moins un fichier à préparer.')
      toast.error('Ajoutez au moins un fichier à préparer.')
      return
    }
    setPreparing(true)
    setPrepareError('')
    setPreparedLists([])
    setCheckResult(null)
    setRunResult(null)
    try {
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      form.append('phoneColumn', phoneColumn.trim() || 'TEL_GSM')
      form.append('clean', clean ? 'true' : 'false')
      const data = await postForm('/api/campaigns/prepare', form)
      const lists = (data.lists || []).map((list, index) => ({
        ...list,
        key: list.id ?? `${list.name || 'liste'}-${index}`,
        flowId: '',
        audienceName: list.suggestedAudience || list.name || '',
        hour: '10',
        retries: [14, 16.5],
        included: true,
      }))
      setPreparedLists(lists)
      toast.success(data.message || `${lists.length} liste${lists.length > 1 ? 's' : ''} préparée${lists.length > 1 ? 's' : ''}.`)
    } catch (err) {
      setPrepareError(err.message)
      toast.error(err.message)
    } finally {
      setPreparing(false)
    }
  }

  async function prepareFromBoa() {
    if (!boaLists.length) {
      toast.error('Aucune liste issue de AVT → APT. Lancez d’abord un nettoyage.')
      return
    }
    setPreparing(true)
    setPrepareError('')
    setPreparedLists([])
    setCheckResult(null)
    setRunResult(null)
    try {
      const data = await postJson('/api/campaigns/prepare-from-boa', {
        lists: boaLists.map((item) => ({ name: item.name, url: item.url })),
        phoneColumn: phoneColumn.trim() || 'TEL_GSM',
        clean,
      })
      const lists = (data.lists || []).map((list, index) => ({
        ...list,
        key: list.id ?? `${list.name || 'liste'}-${index}`,
        flowId: '',
        audienceName: list.suggestedAudience || list.name || '',
        hour: '10',
        retries: [14, 16.5],
        included: true,
      }))
      setPreparedLists(lists)
      if (!apiKey.trim()) {
        toast.error('Connexion GoMobile en cours — vérifiez la clé dans l’administration.')
        return
      }
      // Refresh the platform data after the import, then move to the lists.
      if (!user) await testConnection()
      else await loadCatalogue({ silent: true })
      setStep(2)
      toast.success(`${lists.length} liste(s) AVT → APT importée(s) dans la planification.`)
    } catch (err) {
      setPrepareError(err.message)
      toast.error(err.message)
    } finally {
      setPreparing(false)
    }
  }

  function updatePrepared(key, patch) {
    setPreparedLists((current) =>
      current.map((list) => (list.key === key ? { ...list, ...patch } : list)),
    )
    if ('audienceName' in patch) setCheckResult(null)
  }

  async function checkAudiences() {
    if (!includedNames.length) {
      setCheckError('Incluez au moins une liste avec un nom d’audience.')
      toast.error('Incluez au moins une liste avec un nom d’audience.')
      return
    }
    setChecking(true)
    setCheckError('')
    try {
      const data = await postJson('/api/campaigns/check', {
        apiKey: apiKey.trim(),
        apiBase: apiBase.trim(),
        names: includedNames,
      })
      setCheckResult(data)
      toast.success('Vérification terminée.')
    } catch (err) {
      setCheckError(err.message)
      toast.error(err.message)
    } finally {
      setChecking(false)
    }
  }

  async function runAdvanced() {
    if (!confirmed) {
      setRunError('Confirmez la création à l’étape 4 avant de lancer.')
      toast.error('Confirmez la création à l’étape 4 avant de lancer.')
      return
    }
    if (!includedLists.length) {
      setRunError('Incluez au moins une liste à automatiser.')
      toast.error('Incluez au moins une liste à automatiser.')
      return
    }
    if (includedLists.some((list) => !String(list.audienceName || '').trim() || !list.flowId)) {
      setRunError('Chaque liste incluse doit avoir un nom d’audience et un flux.')
      toast.error('Chaque liste incluse doit avoir un nom d’audience et un flux.')
      return
    }
    setRunning(true)
    setRunError('')
    setRunResult(null)
    try {
      const data = await postJson('/api/campaigns/run', {
        apiKey: apiKey.trim(),
        apiBase: apiBase.trim(),
        scheduleDate,
        lists: includedLists.map((list) => ({
          name: list.name,
          audienceName: String(list.audienceName).trim(),
          flowId: list.flowId,
          phoneColumn: phoneColumn.trim() || 'TEL_GSM',
          fileUrl: list.file?.url || '',
          hour: Number(list.hour) || 0,
          retries: (Array.isArray(list.retries) ? list.retries : [])
            .filter((value) => String(value).trim() !== '')
            .map(Number)
            .filter((value) => Number.isFinite(value)),
        })),
        options: {
          ...options,
          didIds: allDidIds,
          timeoutMs: Number(timeoutMs) || 30000,
        },
      })
      setRunResult(data)
      toast.success(data.message || 'Automatisation terminée avec succès.')
    } catch (err) {
      setRunError(err.message)
      toast.error(err.message)
    } finally {
      setRunning(false)
    }
  }

  async function launch() {
    if (!listName.trim() || !audienceName.trim() || !flowId || !didId) {
      setLaunchError('Renseignez le nom de liste, l’audience, le flux et le DID.')
      return
    }
    const contacts = contactsText
      .split(/[\n;,]+/)
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => ({ TEL_GSM: value }))

    setLaunching(true)
    setLaunchError('')
    setLaunchResult(null)
    try {
      const data = await postJson('/api/campaigns/launch', {
        apiKey: apiKey.trim(),
        apiBase: apiBase.trim(),
        listName: listName.trim(),
        scheduleDate,
        audienceName: audienceName.trim(),
        flowId,
        didId,
        hour: Number(hour) || 0,
        retries: retries.map(Number).filter((value) => Number.isFinite(value)),
        activate,
        contacts,
      })
      setLaunchResult(data)
      toast.success(data.message || 'Campagne lancée avec succès.')
    } catch (err) {
      setLaunchError(err.message)
      toast.error(err.message)
    } finally {
      setLaunching(false)
    }
  }

  function resetCampaign() {
    setLaunchResult(null)
    setLaunchError('')
    setListName('')
    setContactsText('')
    setRetries([14, 16.5])
  }

  // Repart d'une opération vierge : listes, vérifications, résultats et options
  // sont effacés. La connexion GoMobile et la clé API restent en place.
  function startNewOperation() {
    setBoaLists([])
    setFiles([])
    setPreparedLists([])
    setSelection({ audience: '', flow: '', did: '' })
    setCatalogueOpen(false)
    setOptionsOpen(false)
    setCheckResult(null)
    setCheckError('')
    setPrepareError('')
    setRunResult(null)
    setRunError('')
    setOperationResult(null)
    setOperationError('')
    setConfirmed(false)
    setOptions({ ...DEFAULT_OPTIONS })
    setDidManual('')
    resetCampaign()
    setStep(1)
  }

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <Stepper
        step={step}
        user={user}
        catalogue={catalogue}
        preparedLists={preparedLists}
        boaLists={boaLists}
        checked={checkResult}
        confirmed={confirmed}
        runResult={runResult}
        onNavigate={(value) => setStep(value)}
      />

      <AnimatePresence mode="wait">
        {step === 1 && (
          <motion.div key="step-1" className="campaign-step" variants={STEP_VARIANTS} initial="hidden" animate="show" exit="exit">
            <Panel>
              <SectionTitle
                eyebrow="Étape 1 sur 5"
                title="Connexion à l’API GoMobile"
                description="La clé est configurée une seule fois dans l’administration et utilisée automatiquement ici."
                action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Clé connectée</span>}
              />
              <Notice icon={ShieldCheck} tone="mint">
                Clé API GoMobile connectée{apiConfig?.maskedKey ? ` · ${apiConfig.maskedKey}` : ''} — gérée depuis l’onglet Administration. Aucune saisie nécessaire ici.
              </Notice>
              <InlineError message={testError} />
              <div className="panel__actions">
                <motion.button
                  type="button"
                  className="btn btn--secondary"
                  disabled={testing}
                  whileHover={testing ? undefined : { y: -2 }}
                  whileTap={testing ? undefined : { scale: 0.97 }}
                  onClick={testConnection}
                >
                  {testing ? <Loader2 className="spin" size={16} /> : <PlugZap size={16} />}
                  {testing ? 'Vérification…' : 'Vérifier la connexion'}
                </motion.button>
                {user && (
                  <motion.button
                    type="button"
                    className="btn btn--ghost"
                    disabled={!catalogue}
                    onClick={() => setStep(2)}
                    whileHover={catalogue ? { y: -2 } : undefined}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                  >
                    Continuer <ArrowRight size={16} />
                  </motion.button>
                )}
              </div>

              <AnimatePresence>
                {user && (
                  <motion.div
                    className="user-card"
                    initial={{ opacity: 0, y: 12, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <span className="user-card__avatar"><CircleCheck size={20} /></span>
                    <div>
                      <strong>{user.name || 'Compte GoMobile'}</strong>
                      <span>{user.email || 'Utilisateur connecté'}</span>
                    </div>
                    <Chip tone="mint">Connecté</Chip>
                  </motion.div>
                )}
              </AnimatePresence>
            </Panel>

            {boaLists.length > 0 && (
              <Panel>
                <SectionTitle
                  eyebrow="Depuis AVT → APT"
                  title={`${boaLists.length} liste(s) prête(s) pour les campagnes`}
                  description="Les fichiers nettoyés sont déjà sur le serveur. Importez-les pour choisir le flux, l’audience et les relances de chaque campagne."
                  action={<span className="section-badge section-badge--mint"><FileSpreadsheet size={14} /> Pipeline actif</span>}
                />
                <div className="catalogue-list">
                  {boaLists.map((item) => (
                    <span key={item.url} className="catalogue-item">
                      <FileSpreadsheet size={14} />
                      <span>{item.source || item.name}</span>
                      <strong>{item.rows ?? 0} valides</strong>
                      <button
                        type="button"
                        className="catalogue-item__remove"
                        title="Retirer cette liste"
                        aria-label={`Retirer ${item.source || item.name}`}
                        onClick={() => setBoaLists((current) =>
                          current.filter((entry) => entry.url !== item.url),
                        )}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="panel__actions">
                  <RunButton
                    loading={preparing}
                    onClick={prepareFromBoa}
                    icon={ArrowRight}
                    loadingLabel="Import en cours…"
                  >
                    Importer ces listes et continuer
                  </RunButton>
                </div>
              </Panel>
            )}

            <Panel className="panel--compact">
              <button
                type="button"
                className="result-heading"
                onClick={() => setCatalogueOpen((value) => !value)}
                aria-expanded={catalogueOpen}
              >
                <span className="result-heading__icon"><Layers3 size={18} /></span>
                <span className="result-heading__text">
                  <strong>Ressources du compte · Catalogue</strong>
                  <small>
                    {catalogue
                      ? `${(catalogue.audiences || []).length} audience(s) · ${(catalogue.flows || []).length} flux · ${(catalogue.dids || []).length} DID`
                      : 'Audiences, flux et DID disponibles sur votre compte'}
                  </small>
                </span>
                <motion.span animate={{ rotate: catalogueOpen ? 180 : 0 }}>
                  <ChevronDown size={18} />
                </motion.span>
              </button>

              <AnimatePresence initial={false}>
              {catalogueOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ overflow: 'hidden' }}
                >
              <SectionTitle
                eyebrow="Ressources du compte"
                title="Charger le catalogue"
                description="Récupérez les audiences, flux et DID disponibles sur votre compte."
                action={<span className="section-badge"><Layers3 size={14} /> Catalogue</span>}
              />
              <div className="panel__actions">
                <motion.button
                  type="button"
                  className="btn btn--secondary"
                  disabled={loadingCatalogue}
                  whileHover={loadingCatalogue ? undefined : { y: -2 }}
                  whileTap={loadingCatalogue ? undefined : { scale: 0.97 }}
                  onClick={() => loadCatalogue()}
                >
                  {loadingCatalogue ? <Loader2 className="spin" size={16} /> : <RotateCcw size={16} />}
                  {loadingCatalogue ? 'Chargement…' : catalogue ? 'Recharger le catalogue' : 'Charger le catalogue'}
                </motion.button>
              </div>
              <InlineError message={catalogueError} />

              <AnimatePresence mode="wait">
                {!catalogue && !loadingCatalogue && (
                  <motion.p key="hint" className="muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    Cliquez sur « Charger le catalogue » pour afficher les ressources disponibles.
                  </motion.p>
                )}
                {loadingCatalogue && (
                  <motion.div key="loading" className="skeleton-grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="skeleton-block">
                        <div className="skeleton skeleton--title" />
                        <div className="skeleton" />
                        <div className="skeleton skeleton--short" />
                      </div>
                    ))}
                  </motion.div>
                )}
                {catalogue && (
                  <motion.div key="catalogue" className="catalogue" variants={listVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
                    <motion.div variants={itemVariants}>
                      <Field
                        label={`Audiences (${(catalogue.audiences || []).length})`}
                        as="select"
                        icon={Users}
                        value={selection.audience}
                        onChange={(event) => {
                          const id = event.target.value
                          const item = (catalogue.audiences || []).find(
                            (audience) => audience.id === id,
                          )
                          setSelection((current) => ({ ...current, audience: id }))
                          if (item) setAudienceName(item.name)
                        }}
                      >
                        <option value="">— Choisir une audience —</option>
                        {(catalogue.audiences || []).map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </Field>
                    </motion.div>
                    <motion.div variants={itemVariants}>
                      <ChipsGroup
                        title="Flux"
                        icon={Workflow}
                        items={flows}
                        selected={selection.flow}
                        onSelect={(id) => {
                          setSelection((current) => ({ ...current, flow: id }))
                          setFlowId(id)
                        }}
                      />
                    </motion.div>
                    <motion.div variants={itemVariants}>
                      <ChipsGroup
                        title="DIDs"
                        icon={Hash}
                        labelKey="number"
                        items={catalogue.dids || []}
                        selected={selection.did}
                        onSelect={(id) => {
                          setSelection((current) => ({ ...current, did: id }))
                          setDidId(id)
                        }}
                      />
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>

              {catalogue && (
                <div className="panel__actions panel__actions--end">
                  <motion.button type="button" className="btn btn--primary" onClick={() => setStep(2)} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
                    Préparer les listes <ArrowRight size={16} />
                  </motion.button>
                </div>
              )}
                </motion.div>
              )}
              </AnimatePresence>
            </Panel>

          </motion.div>
        )}

        {step === 2 && (
          <motion.div key="step-2" className="campaign-step" variants={STEP_VARIANTS} initial="hidden" animate="show" exit="exit">
            {boaLists.length === 0 && (
            <Panel className="panel--compact">
              <SectionTitle
                eyebrow="Étape 2 sur 5"
                title="Préparer les listes"
                description="Fichiers de contacts → une fiche par liste."
                action={<span className="section-badge section-badge--mint"><FileSpreadsheet size={14} /> .xlsx · .xls · .csv · .txt</span>}
              />
              <Dropzone
                accept=".xlsx,.xls,.csv,.txt"
                multiple
                files={files}
                onChange={setFiles}
                label="Déposez vos fichiers de contacts ici"
                hint="ou cliquez pour sélectionner plusieurs fichiers"
              />
              <div className="form-grid form-grid--two" style={{ marginTop: 16 }}>
                <Field
                  label="Colonne du numéro de téléphone"
                  icon={Hash}
                  value={phoneColumn}
                  onChange={(event) => setPhoneColumn(event.target.value)}
                  hint="Nom de la colonne contenant les numéros"
                />
                <div className="toggle-block">
                  <Toggle
                    label="Nettoyer les numéros & dédupliquer"
                    description="Les numéros invalides et les doublons sont retirés."
                    checked={clean}
                    onChange={setClean}
                  />
                </div>
              </div>
              <div className="panel__actions">
                <RunButton loading={preparing} onClick={prepareLists} icon={FileSpreadsheet} loadingLabel="Préparation en cours…">
                  Préparer les listes
                </RunButton>
              </div>
              <InlineError message={prepareError} />
            </Panel>
            )}

            <AnimatePresence mode="wait">
              {preparing && (
                <motion.div key="preparing" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Préparation des listes en cours…" /></Panel>
                </motion.div>
              )}
              {!preparing && prepareError && (
                <motion.div key="prepare-error" className="tool__state" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={prepareError} onRetry={prepareLists} /></Panel>
                </motion.div>
              )}
              {!preparing && !prepareError && !preparedLists.length && (
                <motion.div key="prepare-empty" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={Sparkles}
                      title="Aucune liste préparée"
                      description="Ajoutez vos fichiers puis cliquez sur « Préparer les listes » pour obtenir une fiche par fichier."
                    />
                  </Panel>
                </motion.div>
              )}
              {!preparing && !prepareError && preparedLists.length > 0 && (
                <motion.div key="prepared" className="tool__result" variants={containerVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
                  <Panel className="panel--compact">
                    <SectionTitle
                      title="Listes préparées"
                      description="Flux, audience et relances par liste."
                      action={
                        <div className="panel__actions" style={{ margin: 0 }}>
                          <Chip tone="mint">{preparedLists.length} liste{preparedLists.length > 1 ? 's' : ''}</Chip>
                          <motion.button
                            type="button"
                            className="btn btn--primary"
                            disabled={!includedLists.length}
                            onClick={() => setStep(3)}
                            whileHover={includedLists.length ? { y: -2 } : undefined}
                            whileTap={includedLists.length ? { scale: 0.97 } : undefined}
                          >
                            Vérifier les doublons <ArrowRight size={15} />
                          </motion.button>
                        </div>
                      }
                    />
                    <div style={{ display: 'grid', gap: 10 }}>
                      <AnimatePresence initial={false}>
                        {preparedLists.map((list) => (
                          <PreparedListCard
                            key={list.key}
                            list={list}
                            flows={flows}
                            onUpdate={(patch) => updatePrepared(list.key, patch)}
                            onRemove={() => setPreparedLists((current) =>
                              current.filter((item) => item.key !== list.key),
                            )}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                    <div className="panel__actions panel__actions--end">
                      <motion.button
                        type="button"
                        className="btn btn--primary"
                        disabled={!includedLists.length}
                        onClick={() => setStep(3)}
                        whileHover={includedLists.length ? { y: -2 } : undefined}
                        whileTap={includedLists.length ? { scale: 0.97 } : undefined}
                      >
                        Vérifier les doublons <ArrowRight size={16} />
                      </motion.button>
                    </div>
                  </Panel>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div key="step-3" className="campaign-step" variants={STEP_VARIANTS} initial="hidden" animate="show" exit="exit">
            <Panel>
              <SectionTitle
                eyebrow="Étape 3 sur 5"
                title="Vérifier les audiences et campagnes existantes"
                description="Contrôlez les noms d’audience avant toute création pour éviter les doublons."
                action={<span className="section-badge"><ListChecks size={14} /> Doublons</span>}
              />
              <Notice icon={ShieldCheck} tone="mint">
                Seules les listes incluses et pourvues d’un nom d’audience sont vérifiées.
              </Notice>
              <div className="info-chips">
                {includedNames.length ? (
                  includedNames.map((name, index) => (
                    <span className="info-chip" key={`${name}-${index}`}><strong>{name}</strong></span>
                  ))
                ) : (
                  <span className="muted">Aucun nom d’audience disponible.</span>
                )}
              </div>
              <div className="panel__actions">
                <RunButton loading={checking} onClick={checkAudiences} icon={ShieldCheck} loadingLabel="Vérification en cours…">
                  Vérifier les audiences et campagnes existantes
                </RunButton>
              </div>
              <InlineError message={checkError} />
            </Panel>

            <AnimatePresence mode="wait">
              {checking && (
                <motion.div key="checking" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Vérification des audiences et campagnes…" /></Panel>
                </motion.div>
              )}
              {!checking && checkError && (
                <motion.div key="check-error" className="tool__state" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={checkError} onRetry={checkAudiences} /></Panel>
                </motion.div>
              )}
              {!checking && !checkError && !checkResult && (
                <motion.div key="check-empty" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={Sparkles}
                      title="Vérification en attente"
                      description="Lancez la vérification pour afficher les audiences et campagnes portant déjà ces noms."
                    />
                  </Panel>
                </motion.div>
              )}
              {!checking && !checkError && checkResult && (
                <motion.div key="check-result" className="tool__result" variants={containerVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
                  <Panel>
                    <SectionTitle
                      title="Résultat de la vérification"
                      description={checkResult.message || 'Comparaison effectuée avec les audiences et campagnes du compte.'}
                      action={<Chip tone={hasExisting ? 'gold' : 'mint'}>{hasExisting ? 'Doublons détectés' : 'Aucun doublon'}</Chip>}
                    />
                    {hasExisting && (
                      <Notice icon={ShieldAlert} tone="gold">
                        Des audiences ou campagnes portent déjà ces noms. Activez « Autoriser un doublon de campagne » à l’étape 4 si vous souhaitez poursuivre malgré tout.
                      </Notice>
                    )}
                    <DataTable
                      columns={['Nom', 'Audiences', 'Campagnes', 'Statuts']}
                      rows={checkRows}
                      emptyText="Aucune correspondance trouvée"
                    />
                    <div className="panel__actions panel__actions--end">
                      <motion.button type="button" className="btn btn--primary" onClick={() => setStep(4)} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
                        Continuer vers la planification <ArrowRight size={16} />
                      </motion.button>
                    </div>
                  </Panel>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {step === 4 && (
          <motion.div key="step-4" className="campaign-step" variants={STEP_VARIANTS} initial="hidden" animate="show" exit="exit">
            <Panel className="panel--compact">
              <SectionTitle
                eyebrow="Étape 4 sur 5"
                title="Planification & options"
                description="Date, DID et options de création."
                action={<span className="section-badge"><Settings2 size={14} /> Options</span>}
              />

              <button
                type="button"
                className="result-heading"
                onClick={() => setOptionsOpen((value) => !value)}
              >
                <span className="result-heading__icon"><Settings2 size={18} /></span>
                <span className="result-heading__text">
                  <strong>Options avancées</strong>
                  <small>{OPTION_FIELDS.filter((field) => options[field.key]).length} activée(s) · AMD · relances · doublons · enregistrement…</small>
                </span>
                <motion.span animate={{ rotate: optionsOpen ? 180 : 0 }}>
                  <ChevronDown size={18} />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {optionsOpen && (
                  <motion.div
                    className="result-body"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.25 }}
                  >
                    <div className="form-grid form-grid--two">
                      {OPTION_FIELDS.map((field) => (
                        <div className="toggle-block" key={field.key}>
                          <Toggle
                            label={field.label}
                            checked={!!options[field.key]}
                            onChange={(value) => setOptions((current) => ({ ...current, [field.key]: value }))}
                          />
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="form-grid form-grid--two" style={{ marginTop: 12 }}>
                <Field
                  label="Date de planification"
                  icon={CalendarDays}
                  type="date"
                  value={scheduleDate}
                  onChange={(event) => setScheduleDate(event.target.value)}
                  hint="J0 par défaut. Ajustez l’heure T1 dans chaque liste (heure de Casablanca)."
                />
                <div className="field-block" style={{ marginTop: 0 }}>
                  <span className="field__label">DIDs du catalogue (sélection multiple)</span>
                  <ChipsGroup
                    title="DIDs disponibles"
                    icon={Hash}
                    labelKey="number"
                    items={catalogue?.dids || []}
                    selected={didIds}
                    multiple
                    onSelect={(id) =>
                      setDidIds((current) =>
                        current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
                      )
                    }
                  />
                </div>
                <Field
                  label="UUID de DIDs supplémentaires"
                  icon={Hash}
                  as="textarea"
                  rows="2"
                  placeholder="uuid1, uuid2, uuid3"
                  value={didManual}
                  onChange={(event) => setDidManual(event.target.value)}
                  hint="Séparés par des virgules"
                />
                <Field
                  label="Délai d’attente (ms)"
                  icon={Clock3}
                  type="number"
                  min="0"
                  step="1000"
                  value={timeoutMs}
                  onChange={(event) => setTimeoutMs(event.target.value)}
                  hint="Durée maximale d’un appel, en millisecondes"
                />
              </div>

              <div className="panel__actions panel__actions--end" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Toggle
                  label="Je confirme la création des campagnes"
                  checked={confirmed}
                  onChange={setConfirmed}
                />
                <motion.button
                  type="button"
                  className="btn btn--primary"
                  disabled={!confirmed}
                  onClick={() => setStep(5)}
                  whileHover={confirmed ? { y: -2 } : undefined}
                  whileTap={confirmed ? { scale: 0.97 } : undefined}
                >
                  Passer au lancement <ArrowRight size={16} />
                </motion.button>
              </div>
            </Panel>
          </motion.div>
        )}

        {step === 5 && (
          <motion.div key="step-5" className="campaign-step" variants={STEP_VARIANTS} initial="hidden" animate="show" exit="exit">
            <Panel>
              <SectionTitle
                eyebrow="Étape 5 sur 5"
                title="Lancer l’automatisation"
                description="Création des audiences, import des contacts et lancement des campagnes."
                action={<span className="section-badge section-badge--mint"><Rocket size={14} /> Lancement</span>}
              />
              {!confirmed && (
                <Notice icon={ShieldAlert} tone="gold">
                  Cochez « Je confirme la création... » à l’étape 4 pour activer le lancement.
                </Notice>
              )}
              <Notice icon={ShieldCheck} tone="mint">
                {includedLists.length} liste{includedLists.length > 1 ? 's' : ''} · {allDidIds.length} DID{allDidIds.length > 1 ? 's' : ''} · délai de {Number(timeoutMs) || 30000} ms
              </Notice>
              <div className="info-chips">
                {includedLists.map((list) => (
                  <span className="info-chip" key={list.key}>
                    <strong>{list.audienceName || list.name}</strong> <span>{list.flowId || 'flux manquant'}</span>
                  </span>
                ))}
              </div>
              <InlineError message={runError} />
              <div className="panel__actions">
                <RunButton
                  loading={running}
                  disabled={running || !confirmed}
                  icon={Rocket}
                  onClick={runAdvanced}
                  loadingLabel="Lancement en cours…"
                >
                  🚀 Lancer l’automatisation
                </RunButton>
                {runResult && (
                  <RunButton icon={RotateCcw} onClick={startNewOperation}>
                    Nouvelle opération
                  </RunButton>
                )}
              </div>
            </Panel>

            <AnimatePresence mode="wait">
              {running && (
                <motion.div key="running" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Création des audiences et campagnes en cours…" /></Panel>
                </motion.div>
              )}
              {!running && runError && (
                <motion.div key="run-error" className="tool__state" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={runError} onRetry={runAdvanced} /></Panel>
                </motion.div>
              )}
              {!running && !runError && !runResult && (
                <motion.div key="run-empty" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={Sparkles}
                      title="Prêt pour le lancement"
                      description="Les étapes exécutées et les résultats par liste apparaîtront ici une fois l’automatisation terminée."
                    />
                  </Panel>
                </motion.div>
              )}
              {!running && !runError && runResult && (
                <motion.div key="run-result" className="tool__result" variants={containerVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
                  <Panel>
                    <SectionTitle
                      title="Automatisation terminée"
                      description={runResult.message || 'Toutes les étapes ont été exécutées.'}
                      action={<Chip tone="mint"><CircleCheck size={13} /> Succès</Chip>}
                    />
                    <motion.ol className="steps-timeline" variants={listVariants} initial="hidden" animate="show">
                      {(runResult.steps || []).map((item, index) => (
                        <motion.li key={index} variants={rowVariants}>
                          <span className="steps-timeline__index">{index + 1}</span>
                          <div>
                            <strong>{stepLabel(item)}</strong>
                            {stepDetail(item) && <span>{stepDetail(item)}</span>}
                          </div>
                        </motion.li>
                      ))}
                    </motion.ol>
                    {runResult.report?.url && (
                      <>
                        <div className="panel__actions">
                          <motion.a
                            className="btn btn--ghost"
                            href={runResult.report.url}
                            download={runResult.report.name}
                            whileHover={{ y: -2 }}
                          >
                            ⬇️ Télécharger le rapport CSV
                          </motion.a>
                        </div>
                        <DownloadList files={[runResult.report]} title="Rapport généré" compact />
                      </>
                    )}
                  </Panel>
                  <Panel>
                    <SectionTitle
                      title="Résultats par liste"
                      description="Audiences, campagnes et départ de chaque liste automatisée."
                    />
                    <DataTable
                      columns={['Liste', 'Audience', 'Campagne ID', 'Flow', 'Départ', 'Statut']}
                      rows={resultRows}
                      emptyText="Aucun résultat à afficher"
                    />
                  </Panel>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <Panel>
        <motion.button
          type="button"
          className="result-heading"
          onClick={() => setSimpleOpen((value) => !value)}
          aria-expanded={simpleOpen}
        >
          <span className="result-heading__icon"><Settings2 size={18} /></span>
          <span className="result-heading__text">
            <strong>Mode simple</strong>
            <small>Lancer une seule campagne à partir d’une liste de contacts</small>
          </span>
          <motion.span animate={{ rotate: simpleOpen ? 180 : 0 }} style={{ marginLeft: 'auto', color: 'var(--muted)' }}>
            <ChevronDown size={18} />
          </motion.span>
        </motion.button>
        <AnimatePresence initial={false}>
          {simpleOpen && (
            <motion.div
              className="result-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28 }}
              style={{ overflow: 'hidden' }}
            >
              <SectionTitle
                eyebrow="Mode simple"
                title="Planifier la campagne"
                description="Composez votre campagne à partir des ressources du catalogue."
                action={<span className="section-badge section-badge--mint"><Rocket size={14} /> Lancement</span>}
              />
              <div className="form-grid form-grid--two">
                <Field label="Nom de la liste" icon={Users} placeholder="Ex. Recouvrement Septembre" value={listName} onChange={(event) => setListName(event.target.value)} />
                <Field label="Nom de l’audience" icon={Users} placeholder="Sélectionnez une audience" value={audienceName} onChange={(event) => setAudienceName(event.target.value)} />
                <Field label="Flux" as="select" icon={Workflow} value={flowId} onChange={(event) => setFlowId(event.target.value)}>
                  <option value="">— Choisir un flux —</option>
                  {flows.map((flow) => (
                    <option key={flow.id} value={flow.id}>{flow.name}</option>
                  ))}
                </Field>
                <Field label="DID" as="select" icon={Hash} value={didId} onChange={(event) => setDidId(event.target.value)}>
                  <option value="">— Choisir un DID —</option>
                  {(catalogue?.dids || []).map((did) => (
                    <option key={did.id} value={did.id}>{did.number}</option>
                  ))}
                </Field>
                <Field
                  label="Heure de lancement"
                  icon={Clock3}
                  type="number"
                  min="0"
                  max="23"
                  value={hour}
                  onChange={(event) => setHour(event.target.value)}
                  hint="Format 24 h (0 – 23)"
                />
              </div>

              <div className="field-block">
                <span className="field__label">Relances (heures)</span>
                <div className="retries">
                  <AnimatePresence initial={false}>
                    {retries.map((retry, index) => (
                      <motion.div
                        key={index}
                        className="retry-item"
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                      >
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={retry}
                          onChange={(event) => setRetries((current) => current.map((value, i) => (i === index ? event.target.value : value)))}
                          aria-label={`Relance ${index + 1}`}
                        />
                        <button
                          type="button"
                          onClick={() => setRetries((current) => current.filter((_, i) => i !== index))}
                          aria-label={`Supprimer la relance ${index + 1}`}
                        >
                          <X size={14} />
                        </button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  <motion.button
                    type="button"
                    className="add-chip"
                    onClick={() => setRetries((current) => [...current, 24])}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.96 }}
                  >
                    <Plus size={14} /> Ajouter
                  </motion.button>
                </div>
              </div>

              <div className="form-grid form-grid--two">
                <Field
                  label="Contacts (optionnel)"
                  as="textarea"
                  rows="4"
                  placeholder={'0612345678\n0623456789'}
                  value={contactsText}
                  onChange={(event) => setContactsText(event.target.value)}
                  hint="Un numéro par ligne ou séparé par des virgules"
                />
                <div className="toggle-block">
                  <Toggle
                    label="Activer la campagne"
                    description="La campagne sera immédiatement active après le lancement."
                    checked={activate}
                    onChange={setActivate}
                  />
                </div>
              </div>

              <InlineError message={launchError} />
              <div className="panel__actions">
                <RunButton loading={launching} onClick={launch} icon={Rocket} loadingLabel="Lancement en cours…">
                  Lancer la campagne
                </RunButton>
                {launchResult && (
                  <motion.button type="button" className="btn btn--ghost" onClick={resetCampaign} whileHover={{ y: -2 }}>
                    Nouvelle campagne
                  </motion.button>
                )}
              </div>

              <AnimatePresence>
                {launchResult && (
                  <motion.div
                    key="launch-result"
                    variants={itemVariants}
                    initial="hidden"
                    animate="show"
                    exit={{ opacity: 0 }}
                  >
                    <Panel>
                      <SectionTitle
                        title="Campagne lancée"
                        description={launchResult.message || 'Toutes les étapes ont été exécutées.'}
                        action={<Chip tone="mint"><CircleCheck size={13} /> Succès</Chip>}
                      />
                      <motion.ol className="steps-timeline" variants={listVariants} initial="hidden" animate="show">
                        {(launchResult.steps || []).map((item, index) => (
                          <motion.li key={index} variants={rowVariants}>
                            <span className="steps-timeline__index">{index + 1}</span>
                            <div>
                              <strong>{stepLabel(item)}</strong>
                              {stepDetail(item) && <span>{stepDetail(item)}</span>}
                            </div>
                          </motion.li>
                        ))}
                      </motion.ol>
                    </Panel>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </Panel>
    </motion.div>
  )
}
