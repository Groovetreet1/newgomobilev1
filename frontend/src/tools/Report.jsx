import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Download,
  FileBarChart2,
  Globe2,
  Hash,
  KeyRound,
  Layers3,
  PhoneCall,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react'
import { postForm, postJson } from '../api.js'
import { containerVariants, listVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import { usePipeline } from '../PipelineContext.jsx'
import Dropzone from '../components/Dropzone.jsx'
import Field from '../components/Field.jsx'
import { DataTable, DownloadList, StatsGrid, StatCard } from '../components/ResultPanel.jsx'
import {
  Chip,
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingState,
  Notice,
  Panel,
  RunButton,
  SectionTitle,
} from '../components/ui.jsx'

const STAT_LABELS = {
  totalCalls: 'Appels totaux',
  contactsTotal: 'Contacts',
  callsWithAudio: 'Appels avec audio',
  callsWithoutAudio: 'Appels sans audio',
  invalidCalls: 'Appels invalides',
  durationTotal: 'Durée totale',
  outSviLines: 'Lignes OUT_SVI',
  outReportLines: 'Lignes OUT_REPORT',
}

const DTMF_KEYWORDS = ['input', 'dtmf', 'digit', 'key', 'touche', 'saisie', 'chiffre', 'reponse']

// Mapping des préfixes de fichiers d’appels vers les préfixes OUT (identique au backend).
const CALL_PREFIX_TO_OUT = {
  ACT: 'ACTIVATION',
  ATT: 'ATTRITIONS',
  CNA: 'CARTENACTIVE',
  CNR: 'CARTENREMISE',
  WLCM: 'WELCOME',
}

const STAT_TONES = ['blue', 'mint', 'gold', 'violet', 'red']

const MODES = [
  { value: 'simple', label: 'Simple (1 campagne)', icon: FileBarChart2 },
  { value: 'batch', label: 'Batch (multi-campagnes)', icon: Layers3 },
]

// Variants de bascule entre les deux modes (avec propagation aux panneaux enfants).
const MODE_VARIANTS = {
  hidden: { opacity: 0, x: -14 },
  show: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.24, staggerChildren: 0.06, delayChildren: 0.05 },
  },
  exit: { opacity: 0, x: 14, transition: { duration: 0.18 } },
}

function humanLabel(key) {
  if (STAT_LABELS[key]) return STAT_LABELS[key]
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (letter) => letter.toUpperCase())
}

function extractOutPrefix(filename) {
  const base = String(filename || '').replace(/\.(txt|csv)$/i, '')
  const match = base.match(/^(.+?)_OUT_(?:SVI|REPORT)_/i)
  return match ? match[1] : base
}

function inferCallPrefix(filename) {
  const match = String(filename || '').match(/^([A-Za-z]+)/)
  const prefix = match ? match[1].toUpperCase() : ''
  return CALL_PREFIX_TO_OUT[prefix] || prefix || '—'
}

async function readCallHeader(file) {
  const text = await file.text()
  const firstLine = String(text || '').split(/\r?\n/, 1)[0].replace(/^\uFEFF/, '')
  const semicolons = (firstLine.match(/;/g) || []).length
  const commas = (firstLine.match(/,/g) || []).length
  const delimiter = semicolons > commas ? ';' : ','
  const columns = firstLine
    .split(delimiter)
    .map((column) => column.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
  const dtmf = columns.find((column) => {
    const key = column.toLowerCase().replace(/[\s_:;-]/g, '')
    return !key.includes('branch') && DTMF_KEYWORDS.some((word) => key.includes(word))
  }) || ''
  return { filename: file.name, columns, dtmf }
}

function sumStat(campaigns, key) {
  return campaigns.reduce((total, campaign) => {
    const value = Number(campaign?.stats?.[key])
    return total + (Number.isFinite(value) ? value : 0)
  }, 0)
}

function PreviewBlock({ label, filename, content }) {
  return (
    <div className="file-preview">
      <div className="file-preview__head">
        <span><FileBarChart2 size={15} /> {label} · {filename || 'sans nom'}</span>
        <span className="file-preview__lines">
          {(content || '').split('\n').filter(Boolean).length} lignes
        </span>
      </div>
      <pre>{content || 'Aucun contenu disponible.'}</pre>
    </div>
  )
}

const BATCH_STEPS = [
  { number: 1, label: 'Fichiers OUT', icon: FileBarChart2 },
  { number: 2, label: 'Session admin', icon: ShieldCheck },
  { number: 3, label: 'Génération', icon: Play },
  { number: 4, label: 'Téléchargement', icon: Download },
]

function ReportStepper({ step, onNavigate, ready }) {
  return (
    <motion.div className="stepper report-stepper" variants={listVariants}>
      {BATCH_STEPS.map((item, index) => {
        const Icon = item.icon
        const active = step === item.number
        const done = item.number < step
        const reachable = item.number <= step || (item.number === 2 && ready)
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
                  layoutId="report-step-pill"
                  className="stepper__pill"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                />
              )}
              <span className="stepper__circle">{done ? <Check size={15} /> : <Icon size={16} />}</span>
              <span className="stepper__text">
                <small>Étape {item.number}</small>
                <strong>{item.label}</strong>
              </span>
            </button>
            {index < BATCH_STEPS.length - 1 && (
              <span className={`stepper__line ${done ? 'stepper__line--done' : ''}`} />
            )}
          </div>
        )
      })}
    </motion.div>
  )
}

export default function Report() {
  const [mode] = useState('batch')

  // ── Mode simple ────────────────────────────────────────────────────────────
  const [svi, setSvi] = useState([])
  const [report, setReport] = useState([])
  const [calls, setCalls] = useState([])
  const [audioDuration, setAudioDuration] = useState('')
  const [treatmentDate, setTreatmentDate] = useState('')
  const [prefix, setPrefix] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [activeFile, setActiveFile] = useState(0)
  const [callDebug, setCallDebug] = useState(null)

  // ── Mode batch ─────────────────────────────────────────────────────────────
  const [batchOutFiles, setBatchOutFiles] = useState([])
  const [batchCallFiles, setBatchCallFiles] = useState([])
  const { persisted } = usePipeline()
  const [batchCallSource] = useState('admin')
  const [batchApiKey, setBatchApiKey] = persisted('apiKey', '')
  const [batchApiBase, setBatchApiBase] = persisted('apiBase', 'https://api.gomobile.ma/api')
  const [batchOrgId, setBatchOrgId] = useState('a09d4fcd-6975-4af8-8cc8-f662e0321b82')
  const [batchSessionCookie, setBatchSessionCookie] = useState('')
  const [batchSessionId, setBatchSessionId] = useState('')
  const [batchCampaignIds, setBatchCampaignIds] = useState('')
  const [adminValidation, setAdminValidation] = useState(null)
  const [validatingAdmin, setValidatingAdmin] = useState(false)
  const [adminFieldsOpen, setAdminFieldsOpen] = useState(false)
  const [batchAudioDuration, setBatchAudioDuration] = useState('50')
  const [batchTreatmentDate, setBatchTreatmentDate] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchResult, setBatchResult] = useState(null)
  const [batchError, setBatchError] = useState('')
  const [expandedCampaigns, setExpandedCampaigns] = useState([])
  const [batchStep, setBatchStep] = useState(1)

  // ── Mode admin GoMobile ────────────────────────────────────────────────────
  const [adminOpen, setAdminOpen] = useState(false)
  const [adminOrganizationId, setAdminOrganizationId] = useState('')
  const [adminCampaignId, setAdminCampaignId] = useState('')
  const [adminSessionCookie, setAdminSessionCookie] = useState('')
  const [adminSessionId, setAdminSessionId] = useState('')
  const [adminApiBase, setAdminApiBase] = useState('https://admin.gomobile.ma/api')
  const [adminAudioDuration, setAdminAudioDuration] = useState('25')
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminResult, setAdminResult] = useState(null)
  const [adminError, setAdminError] = useState('')

  const toast = useToast()

  async function run() {
    if (!svi.length || !report.length) {
      toast.error('Ajoutez les fichiers OUT_SVI et OUT_REPORT avant de lancer l’export.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const form = new FormData()
      form.append('svi', svi[0])
      form.append('report', report[0])
      if (calls[0]) form.append('calls', calls[0])
      form.append('audioDuration', audioDuration)
      form.append('treatmentDate', treatmentDate)
      form.append('prefix', prefix)
      const data = await postForm('/api/boa/report', form)
      setResult(data)
      setActiveFile(0)
      toast.success(`${data.files?.length || 0} fichier(s) généré(s).`)
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  function handleSimpleCalls(next) {
    setCalls(next)
    const file = next?.[0]
    if (!file) {
      setCallDebug(null)
      return
    }
    readCallHeader(file)
      .then(setCallDebug)
      .catch((err) => setCallDebug({ filename: file.name, columns: [], dtmf: '', error: err.message }))
  }

  async function validateAdminSession() {
    if (!batchSessionCookie.trim()) {
      toast.error('Renseignez le cookie de session admin.')
      return
    }
    setValidatingAdmin(true)
    setAdminValidation(null)
    try {
      const data = await postJson('/api/boa/admin-validate', {
        sessionCookie: batchSessionCookie.trim(),
        sessionId: batchSessionId.trim(),
        organizationId: batchOrgId.trim(),
        apiBase: batchApiBase.trim() || 'https://api.gomobile.ma/api',
      })
      setAdminValidation({ ok: true, ...data })
      toast.success('Session admin valide.')
    } catch (err) {
      setAdminValidation({ ok: false, message: err.message })
      toast.error(err.message)
    } finally {
      setValidatingAdmin(false)
    }
  }

  async function runBatch() {
    if (!readyPairs.length) {
      toast.error('Ajoutez au moins une paire OUT_SVI + OUT_REPORT complète.')
      return
    }
    setBatchLoading(true)
    setBatchError('')
    setBatchResult(null)
    try {
      const form = new FormData()
      batchOutFiles.forEach((file) => form.append('outFiles', file))
      batchCallFiles.forEach((file) => form.append('callFiles', file))
      form.append('audioDuration', batchAudioDuration)
      form.append('treatmentDate', batchTreatmentDate.replaceAll('-', '.'))
      form.append('callSource', batchCallSource)
      form.append('apiKey', batchApiKey)
      form.append('apiBase', batchApiBase.trim() || 'https://api.gomobile.ma/api')
      form.append('organizationId', batchOrgId)
      form.append('sessionCookie', batchSessionCookie)
      form.append('sessionId', batchSessionId)
      form.append('campaignIds', batchCampaignIds)
      const data = await postForm('/api/boa/report/batch', form)
      setBatchResult(data)
      setBatchStep(4)
      setExpandedCampaigns([])
      toast.success(`${data.campaigns?.length || 0} campagne(s) générée(s).`)
    } catch (err) {
      setBatchError(err.message)
      toast.error(err.message)
    } finally {
      setBatchLoading(false)
    }
  }

  async function runAdmin() {
    if (!firstPair?.svi || !firstPair?.report) {
      toast.error('Déposez une paire OUT_SVI + OUT_REPORT complète pour le mode admin.')
      return
    }
    if (!adminOrganizationId.trim() || !adminCampaignId.trim() || !adminSessionCookie.trim()) {
      toast.error('Renseignez l’organization ID, le campaign ID et le cookie de session.')
      return
    }
    setAdminLoading(true)
    setAdminError('')
    setAdminResult(null)
    try {
      const [outSviContent, outReportContent] = await Promise.all([
        firstPair.svi.text(),
        firstPair.report.text(),
      ])
      const data = await postJson('/api/campaigns/boa-delivery', {
        organizationId: adminOrganizationId.trim(),
        campaignId: adminCampaignId.trim(),
        sessionCookie: adminSessionCookie.trim(),
        sessionId: adminSessionId.trim(),
        apiBase: adminApiBase.trim() || 'https://admin.gomobile.ma/api',
        audioDuration: Number(adminAudioDuration) || 25,
        outSviFilename: firstPair.svi.name,
        outSviContent,
        outReportFilename: firstPair.report.name,
        outReportContent,
      })
      setAdminResult(data)
      toast.success('Fichiers générés via l’API admin.')
    } catch (err) {
      setAdminError(err.message)
      toast.error(err.message)
    } finally {
      setAdminLoading(false)
    }
  }

  // ── Valeurs dérivées — simple ──────────────────────────────────────────────
  const files = result?.files || []
  const fileIndex = Math.min(activeFile, Math.max(0, files.length - 1))
  const currentFile = files[fileIndex]
  const stats = Object.entries(result?.stats || {}).map(([key, value], index) => ({
    label: humanLabel(key),
    value: value,
    tone: STAT_TONES[index % STAT_TONES.length],
    icon: CheckCheck,
  }))

  // ── Valeurs dérivées — batch ───────────────────────────────────────────────
  const pairs = useMemo(() => {
    const byPrefix = new Map()
    batchOutFiles.forEach((file) => {
      const key = extractOutPrefix(file.name)
      const pair = byPrefix.get(key) || { prefix: key, svi: null, report: null }
      const upper = file.name.toUpperCase()
      if (upper.includes('OUT_SVI')) pair.svi = file
      else if (upper.includes('OUT_REPORT')) pair.report = file
      byPrefix.set(key, pair)
    })
    return Array.from(byPrefix.values())
  }, [batchOutFiles])

  const readyPairs = pairs.filter((pair) => pair.svi && pair.report)
  const incompletePairs = pairs.filter((pair) => !pair.svi || !pair.report)
  const firstPair = readyPairs[0] || null
  const callMappings = batchCallFiles.map((file) => ({ name: file.name, prefix: inferCallPrefix(file.name) }))

  const campaigns = batchResult?.campaigns || []
  const recapObjects = batchResult?.recap?.rows || []
  const recapColumns = batchResult?.recap?.columns || []
  const recapRows = (batchResult?.recap?.rows || []).map((row) =>
    Array.isArray(row) ? row : recapColumns.map((column) => row?.[column]),
  )
  const skipped = batchResult?.skipped || []
  const batchFiles = batchResult?.files || []
  const sumRecap = (label) => recapObjects.reduce(
    (total, row) => total + (Number(row?.[label]) || 0), 0,
  )
  const batchStats = [
    {
      label: 'Campagnes traitées',
      value: recapObjects.length || campaigns.length,
      tone: 'mint',
      icon: Layers3,
    },
    {
      label: 'Appels totaux',
      value: recapObjects.length ? sumRecap('Appels') : sumStat(campaigns, 'totalCalls'),
      tone: 'blue',
      icon: PhoneCall,
    },
    {
      label: 'Lignes DTMF',
      value: recapObjects.length
        ? sumRecap('IN_SVI lignes DTMF')
        : campaigns.reduce((total, campaign) => total + (Number(campaign?.svi?.recordCount) || 0), 0),
      tone: 'gold',
      icon: Hash,
    },
    {
      label: 'Interactions',
      value: recapObjects.length ? sumRecap('Interactions (DTMF)') : sumStat(campaigns, 'interactions'),
      tone: 'violet',
      icon: Activity,
    },
  ]

  function toggleCampaign(prefix) {
    setExpandedCampaigns((current) =>
      current.includes(prefix) ? current.filter((item) => item !== prefix) : [...current, prefix],
    )
  }

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <AnimatePresence mode="wait">
        {mode === 'simple' ? (
          <motion.div key="simple" variants={MODE_VARIANTS} initial="hidden" animate="show" exit="exit">
            <Panel>
              <SectionTitle
                eyebrow="Étape 1 / 2"
                title="Fichiers source"
                description="Déposez les exports OUT_SVI et OUT_REPORT, puis complétez les paramètres d’export."
                action={<span className="section-badge"><FileBarChart2 size={14} /> .txt</span>}
              />
              <div className="form-grid form-grid--two">
                <div className="field-block">
                  <span className="field__label">OUT_SVI <span className="required">*</span></span>
                  <Dropzone accept=".txt" multiple={false} compact files={svi} onChange={setSvi} label="Fichier OUT_SVI" hint="déposez ou cliquez pour choisir un .txt" />
                </div>
                <div className="field-block">
                  <span className="field__label">OUT_REPORT <span className="required">*</span></span>
                  <Dropzone accept=".txt" multiple={false} compact files={report} onChange={setReport} label="Fichier OUT_REPORT" hint="déposez ou cliquez pour choisir un .txt" />
                </div>
              </div>
              <div className="field-block">
                <span className="field__label">Fichier d’appels (optionnel)</span>
                <Dropzone
                  accept=".csv,.xlsx,.xls"
                  multiple={false}
                  compact
                  files={calls}
                  onChange={handleSimpleCalls}
                  label="Appels complémentaires"
                  hint="csv ou classeur Excel"
                />
              </div>

              <AnimatePresence initial={false}>
                {callDebug && (
                  <motion.div
                    className="field-block"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ overflow: 'hidden' }}
                  >
                    <span className="field__label">Debug : colonnes détectées</span>
                    {callDebug.error ? (
                      <Notice icon={AlertTriangle} tone="gold">
                        Impossible de lire l’en-tête de {callDebug.filename} : {callDebug.error}
                      </Notice>
                    ) : (
                      <Notice icon={CheckCheck} tone="mint">
                        <strong>{callDebug.filename}</strong> — {callDebug.columns.length} colonne(s) détectée(s) :{' '}
                        {callDebug.columns.join(' | ') || '—'}
                        <br />
                        Colonne DTMF : <strong>{callDebug.dtmf || 'non détectée'}</strong>
                      </Notice>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </Panel>

            <Panel>
              <SectionTitle title="Paramètres d’export" description="Ces valeurs sont injectées dans les fichiers générés." />
              <div className="form-grid form-grid--three">
                <Field
                  label="Durée audio (secondes)"
                  icon={Timer}
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="Ex. 45"
                  value={audioDuration}
                  onChange={(event) => setAudioDuration(event.target.value)}
                />
                <Field
                  label="Date de traitement"
                  icon={CalendarDays}
                  placeholder="Ex. 04/12/2026"
                  value={treatmentDate}
                  onChange={(event) => setTreatmentDate(event.target.value)}
                />
                <Field
                  label="Préfixe"
                  icon={Hash}
                  placeholder="Ex. IN"
                  value={prefix}
                  onChange={(event) => setPrefix(event.target.value)}
                />
              </div>
              <div className="panel__actions">
                <RunButton loading={loading} onClick={run} icon={Play}>
                  Générer les fichiers
                </RunButton>
                {(svi.length > 0 || report.length > 0) && (
                  <span className="action-hint">
                    {svi.length + report.length + calls.length} fichier(s) prêt(s)
                  </span>
                )}
              </div>
            </Panel>

            <AnimatePresence mode="wait">
              {loading && (
                <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Génération de IN_REPORT et IN_SVI…" /></Panel>
                </motion.div>
              )}

              {!loading && error && (
                <motion.div key="error" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={error} onRetry={run} /></Panel>
                </motion.div>
              )}

              {!loading && !error && !result && (
                <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={Sparkles}
                      title="En attente des fichiers"
                      description="Les fichiers IN_REPORT et IN_SVI générés apparaîtront ici avec un aperçu de leur contenu."
                    />
                  </Panel>
                </motion.div>
              )}

              {!loading && !error && result && (
                <motion.div key="result" className="tool__result" initial="hidden" animate="show" variants={containerVariants} exit={{ opacity: 0 }}>
                  {stats.length > 0 && (
                    <Panel>
                      <SectionTitle
                        eyebrow="Étape 2 / 2"
                        title="Résultats de l’export"
                        description="Statistiques calculées à partir des fichiers sources."
                        action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
                      />
                      <motion.div className="stats-grid" variants={listVariants} initial="hidden" animate="show">
                        {stats.map((stat) => <StatCard key={stat.label} {...stat} />)}
                      </motion.div>
                    </Panel>
                  )}

                  <Panel>
                    <SectionTitle
                      title="Fichiers générés"
                      description="Aperçu du contenu et téléchargement individuel."
                    />
                    {files.length > 1 && (
                      <div className="tabs">
                        {files.map((file, index) => (
                          <button
                            type="button"
                            key={`${file.name}-${index}`}
                            className={`tab ${index === fileIndex ? 'tab--active' : ''}`}
                            onClick={() => setActiveFile(index)}
                          >
                            {index === fileIndex && (
                              <motion.span
                                layoutId="report-file-pill"
                                className="tab__pill"
                                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                              />
                            )}
                            <span className="tab__label">{file.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <AnimatePresence mode="wait">
                      {currentFile && (
                        <motion.div
                          key={currentFile.name}
                          className="file-preview"
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.22 }}
                        >
                          <div className="file-preview__head">
                            <span><FileBarChart2 size={15} /> {currentFile.name}</span>
                            <span className="file-preview__lines">
                              {(currentFile.content || '').split('\n').filter(Boolean).length} lignes
                            </span>
                          </div>
                          <pre>{currentFile.content || 'Aucun aperçu disponible pour ce fichier.'}</pre>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    <DownloadList files={files} />
                  </Panel>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        ) : (
          <motion.div className="report-stack" key="batch" variants={MODE_VARIANTS} initial="hidden" animate="show" exit="exit">
            <ReportStepper
              step={batchStep}
              ready={readyPairs.length > 0}
              onNavigate={setBatchStep}
            />
            <AnimatePresence mode="wait">
            {batchStep === 1 && (
              <motion.div
                className="report-step"
                key="report-step-1"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
            <Panel className="panel--compact">
              <SectionTitle
                eyebrow="Étape 1 / 3"
                title="Déposer TOUS les OUT_SVI + OUT_REPORT"
                description="Appariement automatique par préfixe (ex. CARTENACTIVE → CARTENACTIVE)."
                action={<span className="section-badge"><FileBarChart2 size={14} /> .txt</span>}
              />
              <Dropzone
                accept=".txt"
                multiple
                compact
                inline
                files={batchOutFiles}
                onChange={setBatchOutFiles}
                label="Tous les fichiers OUT_SVI et OUT_REPORT"
                hint="déposez plusieurs .txt ou cliquez pour les sélectionner"
              />

              <AnimatePresence initial={false}>
                {pairs.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ overflow: 'hidden' }}
                  >
                    <div className="field-block">
                      <span className="field__label">Paires détectées ({readyPairs.length}/{pairs.length})</span>
                      <div className="info-chips">
                        <AnimatePresence initial={false}>
                          {pairs.map((pair) => (
                            <motion.div
                              key={pair.prefix}
                              layout
                              className="info-chip"
                              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 7, minWidth: 190 }}
                              initial={{ opacity: 0, y: 10, scale: 0.94 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, x: 18, scale: 0.9 }}
                              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                                <Hash size={14} /> <strong>{pair.prefix}</strong>
                              </span>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                <span title={pair.svi?.name || ''}>
                                  <Chip tone={pair.svi ? 'mint' : 'red'}>
                                    {pair.svi ? 'OUT_SVI ✓' : 'OUT_SVI manquant'}
                                  </Chip>
                                </span>
                                <span title={pair.report?.name || ''}>
                                  <Chip tone={pair.report ? 'mint' : 'red'}>
                                    {pair.report ? 'OUT_REPORT ✓' : 'OUT_REPORT manquant'}
                                  </Chip>
                                </span>
                              </div>
                            </motion.div>
                          ))}
                        </AnimatePresence>
                      </div>
                    </div>
                    {incompletePairs.length > 0 && (
                      <Notice icon={AlertTriangle} tone="gold">
                        Campagne(s) incomplète(s), ignorée(s) :{' '}
                        {incompletePairs
                          .map((pair) => `${pair.prefix} (${!pair.svi ? 'OUT_SVI manquant' : 'OUT_REPORT manquant'})`)
                          .join(' — ')}
                      </Notice>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </Panel>
            <div className="panel__actions panel__actions--end">
              <RunButton
                icon={ArrowRight}
                disabled={!readyPairs.length}
                onClick={() => setBatchStep(2)}
              >
                Suivant
              </RunButton>
            </div>
              </motion.div>
            )}

            {batchStep === 2 && (
              <motion.div
                className="report-step"
                key="report-step-2"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
            <Panel>
              <SectionTitle
                eyebrow="Étape 2 / 3"
                title="Mode de génération"
                description="Les fichiers IN sont générés via le dashboard GoMobile avec la session admin."
                action={<span className="section-badge"><ShieldCheck size={14} /> Admin</span>}
              />
              <Field
                label="Comment générer les fichiers IN (identique au dashboard) ?"
                as="select"
                icon={Globe2}
              >
                <option value="admin">Via dashboard GoMobile (session admin)</option>
              </Field>

              <button
                  type="button"
                  className="result-heading"
                  style={{ marginTop: 16 }}
                  onClick={() => setAdminFieldsOpen((value) => !value)}
                >
                  <span className="result-heading__icon"><ShieldCheck size={18} /></span>
                  <span className="result-heading__text">
                    <strong>Paramètres session admin</strong>
                    <small>Organization ID · cookie wos_admin_session · x-session-id</small>
                  </span>
                  <motion.span animate={{ rotate: adminFieldsOpen ? 180 : 0 }}>
                    <ChevronDown size={18} />
                  </motion.span>
                </button>
                {adminFieldsOpen && (
                <div className="form-grid form-grid--two" style={{ marginTop: 12 }}>
                  <Field
                    label="Organization ID"
                    icon={Hash}
                    value={batchOrgId}
                    onChange={(event) => setBatchOrgId(event.target.value)}
                  />
                  <Field
                    label="x-session-id (optionnel)"
                    icon={Hash}
                    value={batchSessionId}
                    onChange={(event) => setBatchSessionId(event.target.value)}
                  />
                  <Field
                    label="Cookie session admin (wos_admin_session)"
                    icon={KeyRound}
                    value={batchSessionCookie}
                    onChange={(event) => setBatchSessionCookie(event.target.value)}
                    hint="Jamais stocké sur le disque"
                  />
                  <Field
                    label="IDs campagnes (JSON prefix → ID, optionnel)"
                    icon={Layers3}
                    value={batchCampaignIds}
                    onChange={(event) => setBatchCampaignIds(event.target.value)}
                    hint='Ex. {"CARTENACTIVE":"uuid-..."}'
                  />
                  <Notice icon={ShieldCheck} tone="gold">
                    Mode identique au bouton « BOA: results (IN files) » du dashboard GoMobile.
                    La session est validée avant la génération.
                  </Notice>
                  <div className="panel__actions" style={{ marginTop: 4 }}>
                    <motion.button
                      type="button"
                      className="btn btn--secondary"
                      disabled={validatingAdmin || !batchSessionCookie.trim()}
                      onClick={validateAdminSession}
                      whileHover={validatingAdmin ? undefined : { y: -2 }}
                      whileTap={validatingAdmin ? undefined : { scale: 0.97 }}
                    >
                      <ShieldCheck size={16} />
                      {validatingAdmin ? 'Validation…' : 'Tester la session admin'}
                    </motion.button>
                  </div>
                  {adminValidation && (
                    <Notice icon={adminValidation.ok ? CheckCheck : ShieldAlert} tone={adminValidation.ok ? 'mint' : 'gold'}>
                      {adminValidation.ok
                        ? `Session valide · ${adminValidation.campaignsPreview ?? 0} campagne(s) visible(s).`
                        : `Test indicatif : ${adminValidation.message} — la génération dashboard sera tentée quand même.`}
                    </Notice>
                  )}
                </div>
                )}
            </Panel>
            <div className="panel__actions">
              <GhostButton icon={ArrowLeft} onClick={() => setBatchStep(1)}>
                Précédent
              </GhostButton>
              <RunButton icon={ArrowRight} onClick={() => setBatchStep(3)}>
                Suivant
              </RunButton>
            </div>
              </motion.div>
            )}

            {batchStep === 3 && (
              <motion.div
                className="report-step"
                key="report-step-3"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
            <Panel>
              <SectionTitle
                eyebrow="Étape 3 / 3"
                title="Paramètres de génération batch"
                description="Ces valeurs sont appliquées à toutes les campagnes détectées."
              />
              <div className="form-grid form-grid--three">
                <Field
                  label="Durée audio (secondes)"
                  icon={Timer}
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="Ex. 50"
                  value={batchAudioDuration}
                  onChange={(event) => setBatchAudioDuration(event.target.value)}
                />
                <Field
                  label="Date de traitement"
                  icon={CalendarDays}
                  type="date"
                  value={batchTreatmentDate}
                  onChange={(event) => setBatchTreatmentDate(event.target.value)}
                  hint="J0 par défaut — ajustable"
                />
              </div>
              <div className="panel__actions">
                <RunButton loading={batchLoading} onClick={runBatch} icon={Play} loadingLabel="Génération batch en cours…">
                  Lancer la génération batch
                </RunButton>
                {pairs.length > 0 && (
                  <span className="action-hint">
                    {readyPairs.length} campagne(s) prête(s) · {batchOutFiles.length + batchCallFiles.length} fichier(s)
                  </span>
                )}
              </div>

              <motion.div style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                <motion.button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setAdminOpen((value) => !value)}
                  whileHover={{ y: -2 }}
                >
                  <KeyRound size={16} /> Mode admin GoMobile
                  <motion.span animate={{ rotate: adminOpen ? 180 : 0 }}>
                    <ChevronDown size={15} />
                  </motion.span>
                </motion.button>

                <AnimatePresence initial={false}>
                  {adminOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      style={{ overflow: 'hidden' }}
                    >
                      <Notice icon={ShieldCheck} tone="mint">
                        Le cookie de session est transmis uniquement au backend pour cette requête. Il n’est jamais stocké ni journalisé.
                      </Notice>
                      <div className="form-grid form-grid--three">
                        <Field
                          label="Organization ID"
                          icon={Layers3}
                          placeholder="Ex. a09d4fcd-…"
                          value={adminOrganizationId}
                          onChange={(event) => setAdminOrganizationId(event.target.value)}
                        />
                        <Field
                          label="Campaign ID"
                          icon={Hash}
                          placeholder="ID de la campagne"
                          value={adminCampaignId}
                          onChange={(event) => setAdminCampaignId(event.target.value)}
                        />
                        <Field
                          label="Cookie de session"
                          icon={KeyRound}
                          type="password"
                          autoComplete="off"
                          placeholder="Valeur de wos_admin_session"
                          value={adminSessionCookie}
                          onChange={(event) => setAdminSessionCookie(event.target.value)}
                        />
                        <Field
                          label="x-session-id (optionnel)"
                          icon={Hash}
                          placeholder="Ex. 1234"
                          value={adminSessionId}
                          onChange={(event) => setAdminSessionId(event.target.value)}
                        />
                        <Field
                          label="URL de base API"
                          icon={Globe2}
                          placeholder="https://admin.gomobile.ma/api"
                          value={adminApiBase}
                          onChange={(event) => setAdminApiBase(event.target.value)}
                        />
                        <Field
                          label="Durée audio (secondes)"
                          icon={Timer}
                          type="number"
                          min="0"
                          step="0.5"
                          value={adminAudioDuration}
                          onChange={(event) => setAdminAudioDuration(event.target.value)}
                        />
                      </div>
                      <div className="panel__actions">
                        <RunButton loading={adminLoading} onClick={runAdmin} icon={Play} loadingLabel="Génération admin en cours…">
                          Générer via l’API admin
                        </RunButton>
                        {firstPair && (
                          <span className="action-hint">
                            Paire utilisée : {firstPair.prefix} ({firstPair.svi.name} + {firstPair.report.name})
                          </span>
                        )}
                      </div>
                      <AnimatePresence initial={false}>
                        {adminError && (
                          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                            <Notice icon={AlertTriangle} tone="gold">{adminError}</Notice>
                          </motion.div>
                        )}
                        {adminResult && (
                          <motion.div
                            className="file-preview"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                          >
                            <div className="file-preview__head">
                              <span><FileBarChart2 size={15} /> Réponse de l’API admin</span>
                              <span className="file-preview__lines">JSON</span>
                            </div>
                            <pre>{JSON.stringify(adminResult, null, 2)}</pre>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </Panel>

            <AnimatePresence mode="wait">
              {batchLoading && (
                <motion.div key="batch-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Génération des IN_REPORT / IN_SVI de toutes les campagnes…" /></Panel>
                </motion.div>
              )}

              {!batchLoading && batchError && (
                <motion.div key="batch-error" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={batchError} onRetry={runBatch} /></Panel>
                </motion.div>
              )}

              {!batchLoading && !batchError && !batchResult && (
                <motion.div key="batch-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={Layers3}
                      title="En attente des campagnes"
                      description="Déposez les fichiers OUT_SVI et OUT_REPORT de chaque campagne pour générer le ZIP batch et le tableau récapitulatif."
                    />
                  </Panel>
                </motion.div>
              )}

              <div className="panel__actions">
                <GhostButton icon={ArrowLeft} onClick={() => setBatchStep(2)}>
                  Précédent
                </GhostButton>
              </div>
              </AnimatePresence>
              </motion.div>
            )}

            {batchStep === 4 && (
              <motion.div
                className="report-step"
                key="report-step-4"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
              {batchResult && (
                <motion.div
                  key="batch-result"
                  className="tool__result"
                  variants={containerVariants}
                  initial="hidden"
                  animate="show"
                  exit={{ opacity: 0 }}
                >
                  <Panel>
                    <SectionTitle
                      eyebrow="Résultats batch"
                      title="Synthèse de la génération"
                      description="Statistiques agrégées sur toutes les campagnes traitées."
                      action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
                    />
                    <StatsGrid stats={batchStats} />
                    {skipped.length > 0 && (
                      <Notice icon={AlertTriangle} tone="gold">
                        Campagne(s) ignorée(s) (paire incomplète) : {skipped.join(', ')}
                      </Notice>
                    )}
                  </Panel>

                  <Panel>
                    <SectionTitle
                      title="Tableau récapitulatif"
                      description="Une ligne par campagne générée, avec les compteurs IN_SVI et les statistiques d’appels."
                    />
                    <DataTable columns={recapColumns} rows={recapRows} />
                    <DownloadList files={batchFiles} title="Archive ZIP" />
                  </Panel>

                  {(batchResult?.campaignMatches?.length > 0 || batchResult?.adminResults?.length > 0) && (
                    <Panel>
                      <SectionTitle
                        title="Journal des opérations GoMobile"
                        description="Clé API GoMobile + session admin : correspondance des campagnes et génération IN."
                      />
                      {batchResult?.adminValidation?.message && (
                        <Notice
                          icon={batchResult.adminValidation.ok ? CheckCheck : ShieldAlert}
                          tone={batchResult.adminValidation.ok ? 'mint' : 'gold'}
                        >
                          {batchResult.adminValidation.message}
                        </Notice>
                      )}
                      {batchResult?.campaignMatches?.length > 0 && (
                        <DataTable
                          columns={['prefix', 'name', 'id', 'status']}
                          rows={batchResult.campaignMatches.map((item) => [item.prefix, item.name, item.id, item.status])}
                        />
                      )}
                      {batchResult?.adminResults?.length > 0 && (
                        <DataTable
                          columns={['prefix', 'status', 'files']}
                          rows={batchResult.adminResults.map((item) => [item.prefix, item.status, (item.files || []).join(', ')])}
                        />
                      )}
                    </Panel>
                  )}

                  <Panel>
                    <SectionTitle
                      title="Aperçu par campagne"
                      description="Dépliez une campagne pour consulter les fichiers IN_REPORT et IN_SVI générés."
                    />
                    <div className="info-chips">
                      <AnimatePresence initial={false}>
                        {campaigns.map((campaign, index) => {
                          const open = expandedCampaigns.includes(campaign.prefix)
                          return (
                            <motion.div
                              key={`${campaign.prefix}-${index}`}
                              layout
                              className="info-chip"
                              style={{ width: '100%', flexDirection: 'column', alignItems: 'stretch', padding: 0, marginBottom: 10 }}
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 300, damping: 24, delay: Math.min(index * 0.05, 0.3) }}
                            >
                              <motion.button
                                type="button"
                                onClick={() => toggleCampaign(campaign.prefix)}
                                className="btn btn--ghost"
                                style={{ justifyContent: 'space-between', width: '100%' }}
                                whileHover={{ y: -1 }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                                  <Hash size={15} /> <strong>{campaign.prefix}</strong>
                                  <Chip tone="mint">{campaign.svi?.recordCount || 0} lignes DTMF</Chip>
                                </span>
                                <motion.span animate={{ rotate: open ? 180 : 0 }}>
                                  <ChevronDown size={16} />
                                </motion.span>
                              </motion.button>
                              <AnimatePresence initial={false}>
                                {open && (
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    style={{ overflow: 'hidden', padding: open ? '0 12px 4px' : 0 }}
                                  >
                                    <PreviewBlock
                                      label="IN_REPORT"
                                      filename={campaign.report?.filename}
                                      content={campaign.report?.content}
                                    />
                                    <PreviewBlock
                                      label="IN_SVI"
                                      filename={campaign.svi?.filename}
                                      content={campaign.svi?.content}
                                    />
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </motion.div>
                          )
                        })}
                      </AnimatePresence>
                    </div>
                  </Panel>
                </motion.div>
              )}

              <div className="panel__actions panel__actions--end">
                <GhostButton
                  icon={ArrowLeft}
                  onClick={() => {
                    setBatchResult(null)
                    setBatchError('')
                    setBatchStep(1)
                  }}
                >
                  Nouvelle génération
                </GhostButton>
              </div>
              </motion.div>
            )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
