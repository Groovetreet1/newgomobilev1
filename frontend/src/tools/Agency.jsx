import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  ClipboardCopy,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Hash,
  Info,
  Layers3,
  Map,
  Play,
  Plus,
  RotateCcw,
  Save,
  ScanSearch,
  Sparkles,
  Trash2,
  UploadCloud,
  UserCheck,
} from 'lucide-react'
import { get, postForm, postJson } from '../api.js'
import { identifyRmaFiles } from './rmaIdentity.js'
import { containerVariants, listVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Dropzone from '../components/Dropzone.jsx'
import Field, { Toggle } from '../components/Field.jsx'
import { DataTable, DownloadList, StatCard, StatsGrid } from '../components/ResultPanel.jsx'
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

const KINDS = [
  { value: 'rma', label: 'RMA' },
  { value: 'cat', label: 'CAT ASSURANCE' },
  { value: 'saham', label: 'SAHAM API' },
  { value: 'mamda', label: 'MAMDA Assurance Admin' },
  { value: 'mamdaApi', label: 'MAMDA API' },
]

const TABS = [
  { id: 'process', label: 'Traitement' },
  { id: 'analysis', label: 'Analyse & Police' },
  { id: 'mapping', label: 'Mapping' },
]

const MAPPING_LABELS = {
  pair: 'Mapping conforme',
  incomplet: 'Mapping incomplet',
  aucun: 'Aucun mapping détecté',
}

// Variant labels (not plain objects) so nested Panels inherit "show"/"exit".
const TAB_VARIANTS = {
  hidden: { opacity: 0, x: -12 },
  show: { opacity: 1, x: 0, transition: { duration: 0.22 } },
  exit: { opacity: 0, x: 12, transition: { duration: 0.18 } },
}

function textValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export default function Agency() {
  const [activeTab, setActiveTab] = useState('process')

  // Traitement
  const [files, setFiles] = useState([])
  const [referenceFile, setReferenceFile] = useState([])
  const [kind, setKind] = useState('rma')
  const [dateFormat, setDateFormat] = useState('FR')
  const [agencyCode, setAgencyCode] = useState('')
  const [customName, setCustomName] = useState('')
  const [supprNA, setSupprNA] = useState(false)
  const [codeBaseManuel, setCodeBaseManuel] = useState('')
  const [mois, setMois] = useState('')
  const [annee, setAnnee] = useState('')
  const [forceRegenererTous, setForceRegenererTous] = useState(false)
  const [ancienPrefixe, setAncienPrefixe] = useState('')
  const [nouveauPrefixe, setNouveauPrefixe] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [naOpen, setNaOpen] = useState({})
  const [rmaIdentity, setRmaIdentity] = useState([])
  const [identifying, setIdentifying] = useState(false)
  const [rmaCheck, setRmaCheck] = useState(null)
  const [checkingRma, setCheckingRma] = useState(false)

  // Analyse
  const [analysisFiles, setAnalysisFiles] = useState([])
  const [analysis, setAnalysis] = useState(null)
  const [analysisLoading, setAnalysisLoading] = useState(false)
  const [analysisError, setAnalysisError] = useState('')

  // Générateur de polices
  const [policeBase, setPoliceBase] = useState('')
  const [policeCount, setPoliceCount] = useState(10)
  const [policeMois, setPoliceMois] = useState('')
  const [policeAnnee, setPoliceAnnee] = useState('')
  const [generated, setGenerated] = useState(null)
  const [generatedLoading, setGeneratedLoading] = useState(false)
  const [generatedError, setGeneratedError] = useState('')
  const [numbersUrl, setNumbersUrl] = useState('')

  // Mapping
  const [mappingOpen, setMappingOpen] = useState(true)
  const [mapping, setMapping] = useState(null)
  const [mappingLoading, setMappingLoading] = useState(false)
  const [mappingError, setMappingError] = useState('')
  const [mappingBusy, setMappingBusy] = useState(false)
  const [agencyRows, setAgencyRows] = useState([])
  const [codeRows, setCodeRows] = useState([])
  const [selectedAgencyId, setSelectedAgencyId] = useState('')
  const [selectedCodeId, setSelectedCodeId] = useState('')
  const [importFiles, setImportFiles] = useState([])
  const [importMode, setImportMode] = useState('merge')
  const [importResult, setImportResult] = useState(null)
  const nextId = useRef(0)
  const toast = useToast()

  const isRma = kind === 'rma'
  const showSupprNA = kind === 'mamda' || kind === 'mamdaApi'

  function makeId(prefix) {
    nextId.current += 1
    return `${prefix}-${nextId.current}`
  }

  function applyMapping(data) {
    setMapping(data)
    const rows = Object.entries(data?.agencies || {}).map(([code, name]) => ({
      id: makeId('agency'),
      code: String(code),
      name: String(name ?? ''),
    }))
    setAgencyRows(rows)
    setSelectedAgencyId((current) =>
      rows.some((row) => row.id === current) ? current : rows[0]?.id || '',
    )
    const codes = (data?.codes || []).map((row) => ({
      id: makeId('code'),
      ancien: String(row?.ancien ?? ''),
      nouveau: String(row?.nouveau ?? ''),
    }))
    setCodeRows(codes)
    setSelectedCodeId((current) =>
      codes.some((row) => row.id === current) ? current : codes[0]?.id || '',
    )
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      setMappingLoading(true)
      setMappingError('')
      try {
        const data = await get('/api/agency/mapping')
        if (!cancelled) applyMapping(data)
      } catch (err) {
        if (!cancelled) {
          setMappingError(err.message)
          toast.error(err.message)
        }
      } finally {
        if (!cancelled) setMappingLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
    // Le mapping n’est chargé qu’une fois au montage, puis rafraîchi après chaque action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!generated?.numbers?.length) {
      setNumbersUrl('')
      return undefined
    }
    const url = URL.createObjectURL(
      new Blob([generated.numbers.join('\n')], { type: 'text/plain;charset=utf-8' }),
    )
    setNumbersUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [generated])

  useEffect(() => {
    if (kind !== 'rma' || !files.length) {
      setRmaCheck(null)
      return
    }
    let cancelled = false
    setCheckingRma(true)
    const form = new FormData()
    files.forEach((file) => form.append('files', file))
    postForm('/api/agency/rma-check', form)
      .then((data) => { if (!cancelled) setRmaCheck(data.checks || []) })
      .catch(() => { if (!cancelled) setRmaCheck(null) })
      .finally(() => { if (!cancelled) setCheckingRma(false) })
    return () => { cancelled = true }
  }, [files, kind])

  async function runMamdaChunked() {
    for (const file of files) {
      const prepared = await postForm('/api/agency/mamda-prepare', (() => {
        const form = new FormData()
        form.append('file', file)
        if (referenceFile[0]) form.append('reference', referenceFile[0])
        return form
      })())
      const parts = []
      for (let index = 0; index < prepared.chunks; index += 1) {
        const form = new FormData()
        form.append('job', prepared.job)
        form.append('chunkIndex', String(index))
        const part = await postForm('/api/agency/mamda-chunk', form)
        parts.push(new File(
          [await (await fetch(part.file.url)).blob()],
          part.file.name,
          { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        ))
      }
      const mergeForm = new FormData()
      parts.forEach((part) => mergeForm.append('chunks', part))
      mergeForm.append('supprNA', supprNA ? 'true' : 'false')
      const finalData = await postForm('/api/agency/mamda-merge', mergeForm)
      return finalData
    }
    return { ok: true, results: [], archives: [] }
  }

  async function run() {
    if (!files.length) {
      toast.error('Ajoutez au moins un fichier Excel à traiter.')
      return
    }
    if (kind === 'rma' && rmaCheck?.some((item) => item.policeInvalid > 0 || item.numericPolice > 0)) {
      toast.error('N° police non conforme (incomplet ou format nombre Excel) : traitement bloqué. Contactez l’agence et l’utilisateur SI affichés.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    setNaOpen({})
    setRmaIdentity([])
    try {
      if (kind === 'mamdaApi') {
        const data = await runMamdaChunked()
        setResult(data)
        toast.success(`${data.results?.length || 0} fichier(s) agence traité(s).`)
        return
      }
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      if (referenceFile[0]) form.append('reference', referenceFile[0])
      form.append('kind', kind)
      form.append('dateFormat', dateFormat)
      if (agencyCode.trim()) form.append('agencyCode', agencyCode.trim())
      form.append('customName', customName.trim())
      form.append('supprNA', supprNA ? 'true' : 'false')
      form.append('codeBaseManuel', codeBaseManuel.trim())
      form.append('mois', mois.trim())
      form.append('annee', annee.trim())
      form.append('forceRegenererTous', forceRegenererTous ? 'true' : 'false')
      form.append('ancienPrefixe', ancienPrefixe.trim())
      form.append('nouveauPrefixe', nouveauPrefixe.trim())
      const data = await postForm('/api/agency/process', form)
      setResult(data)
      toast.success(`${data.results?.length || 0} fichier(s) agence traité(s).`)
      if (kind === 'rma' && data.results?.some((item) => item.file?.url)) {
        setIdentifying(true)
        try {
          const identities = await identifyRmaFiles(
            data.results
              .filter((item) => item.file?.url && !item.info?.raisonEchec)
              .map((item) => ({ name: item.file.name, url: item.file.url })),
          )
          setRmaIdentity(identities)
        } catch (identityErr) {
          toast.error(`Identification Agence/Utilisateur : ${identityErr.message}`)
        } finally {
          setIdentifying(false)
        }
      }
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function copyValue(text, label) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} copié : ${text}`)
    } catch {
      toast.error('Copie impossible — autorisez le presse-papiers dans le navigateur.')
    }
  }

  async function analyze() {
    if (!analysisFiles[0]) {
      toast.error('Ajoutez un fichier Excel à analyser.')
      return
    }
    setAnalysisLoading(true)
    setAnalysisError('')
    setAnalysis(null)
    try {
      const form = new FormData()
      form.append('file', analysisFiles[0])
      const data = await postForm('/api/agency/analyze', form)
      setAnalysis(data)
      toast.success('Analyse du fichier terminée.')
    } catch (err) {
      setAnalysisError(err.message)
      toast.error(err.message)
    } finally {
      setAnalysisLoading(false)
    }
  }

  async function generate() {
    const count = Number(policeCount)
    if (!policeBase.trim()) {
      toast.error('Renseignez le code base.')
      return
    }
    if (!Number.isFinite(count) || count < 1 || count > 10000) {
      toast.error('Le nombre doit être compris entre 1 et 10000.')
      return
    }
    setGeneratedLoading(true)
    setGeneratedError('')
    setGenerated(null)
    try {
      const data = await postJson('/api/agency/generate-police', {
        codeBase: policeBase.trim(),
        n: count,
        mois: policeMois.trim(),
        annee: policeAnnee.trim(),
      })
      setGenerated(data)
      toast.success(`${data.count ?? data.numbers?.length ?? 0} numéros générés.`)
    } catch (err) {
      setGeneratedError(err.message)
      toast.error(err.message)
    } finally {
      setGeneratedLoading(false)
    }
  }

  async function copyNumbers() {
    const text = (generated?.numbers || []).join('\n')
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Numéros copiés dans le presse-papiers.')
    } catch {
      toast.error('Copie impossible dans ce navigateur.')
    }
  }

  async function refreshMapping() {
    const data = await get('/api/agency/mapping')
    applyMapping(data)
  }

  async function saveAgencies() {
    const agencies = {}
    agencyRows.forEach((row) => {
      const code = row.code.trim()
      if (code) agencies[code] = row.name.trim()
    })
    setMappingBusy(true)
    try {
      const data = await postJson('/api/agency/mapping', { agencies })
      await refreshMapping()
      toast.success(data.message || 'Mapping des agences enregistré.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMappingBusy(false)
    }
  }

  async function saveCodes() {
    const codes = codeRows
      .filter((row) => row.ancien.trim() && row.nouveau.trim())
      .map((row) => ({ ancien: row.ancien.trim(), nouveau: row.nouveau.trim() }))
    setMappingBusy(true)
    try {
      const data = await postJson('/api/agency/mapping', { codes })
      await refreshMapping()
      toast.success(data.message || 'Correspondances enregistrées.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMappingBusy(false)
    }
  }

  async function importMapping() {
    if (!importFiles[0]) {
      toast.error('Sélectionnez un fichier à importer.')
      return
    }
    setMappingBusy(true)
    try {
      const form = new FormData()
      form.append('file', importFiles[0])
      form.append('mode', importMode)
      const data = await postForm('/api/agency/mapping/import', form)
      setImportFiles([])
      setImportResult(data)
      await refreshMapping()
      toast.success(
        `${data.count ?? 0} agence(s) importée(s)` +
        `${data.swapped ? ' · colonnes inversées corrigées' : ''} · total ${Object.keys(data.agencies || {}).length}.`,
      )
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMappingBusy(false)
    }
  }

  async function resetMapping() {
    if (!window.confirm('Réinitialiser le mapping des agences et des codes aux valeurs par défaut ?')) {
      return
    }
    setMappingBusy(true)
    try {
      const data = await postJson('/api/agency/mapping/reset', {})
      applyMapping(data)
      toast.success('Mapping réinitialisé.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMappingBusy(false)
    }
  }

  const results = result?.results || []
  const rowCount = results.reduce((sum, item) => sum + (item.rows?.length || 0), 0)
  const isMamda = kind === 'mamda' || kind === 'mamdaApi'
  const naTotal = result?.nb_na ?? results.reduce((sum, item) =>
    sum + (item.info?.nb_na ?? item.info?.naCount ?? 0), 0)
  const missingAgencies = result?.agences_manquantes || results.reduce((all, item) => {
    for (const [name, count] of Object.entries(item.info?.agencesManquantes || {})) {
      all[name] = (all[name] || 0) + Number(count || 0)
    }
    return all
  }, {})
  const stats = [
    { label: 'Fichiers traités', value: results.length, tone: 'blue', icon: FileSpreadsheet },
    { label: 'Lignes générées', value: rowCount, tone: 'mint', icon: CheckCheck },
    ...(isMamda ? [{ label: 'Total NA (code_agence)', value: naTotal, tone: naTotal ? 'red' : 'mint', icon: AlertTriangle }] : []),
    { label: 'Archives', value: result?.archives?.length || 0, tone: 'gold', icon: Layers3 },
  ]
  const reportRows = result?.report?.rows || []
  const reportColumns = reportRows.length ? Object.keys(reportRows[0]) : []
  const reportTableRows = reportRows.map((row) => reportColumns.map((column) => row?.[column]))

  const quality = analysis?.qualite || {}
  const analysisStats = [
    { label: 'Codes détectés', value: analysis?.codesDetectes?.length ?? 0, tone: 'blue', icon: Layers3 },
    {
      label: 'Colonnes manquantes',
      value: analysis?.colonnesManquantes?.length ?? 0,
      tone: 'gold',
      icon: AlertTriangle,
    },
    { label: 'Polices invalides', value: quality.police_invalides ?? 0, tone: 'red', icon: FileText },
    { label: 'Dates invalides', value: quality.dates_invalides ?? 0, tone: 'violet', icon: CalendarDays },
  ]
  const sortedAgencies = [...agencyRows].sort((a, b) =>
    `${a.name} ${a.code}`.localeCompare(`${b.name} ${b.code}`, 'fr'),
  )
  const selectedAgency = agencyRows.find((row) => row.id === selectedAgencyId) || null
  const sortedCodes = [...codeRows].sort((a, b) =>
    `${a.ancien} ${a.nouveau}`.localeCompare(`${b.ancien} ${b.nouveau}`, 'fr'),
  )
  const selectedCode = codeRows.find((row) => row.id === selectedCodeId) || null
  // Le mapping n'est utile que pour le format RMA : on le masque sinon.
  const visibleTabs = isRma ? TABS : TABS.filter((tab) => tab.id !== 'mapping')

  useEffect(() => {
    if (!isRma && activeTab === 'mapping') setActiveTab('process')
  }, [isRma, activeTab])

  function updateSelectedAgency(patch) {
    setAgencyRows((rows) =>
      rows.map((row) =>
        row.id === selectedAgencyId ? { ...row, ...patch } : row,
      ),
    )
  }

  function updateSelectedCode(patch) {
    setCodeRows((rows) =>
      rows.map((row) =>
        row.id === selectedCodeId ? { ...row, ...patch } : row,
      ),
    )
  }

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <div className="tabs">
        {visibleTabs.map((tab) => (
          <button
            type="button"
            key={tab.id}
            className={`tab ${activeTab === tab.id ? 'tab--active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {activeTab === tab.id && (
              <motion.span
                layoutId="agency-tab-pill"
                className="tab__pill"
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
              />
            )}
            <span className="tab__label">{tab.label}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'process' && (
          <motion.div
            key="process"
            className="agency-step" variants={TAB_VARIANTS}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            <Panel>
              <SectionTitle
                eyebrow="Étape 1 / 2"
                title="Paramètres de traitement"
                description="Choisissez le format de sortie et le format de date, puis ajoutez les classeurs à convertir."
                action={<span className="section-badge"><Building2 size={14} /> Agence</span>}
              />

              <div className={`form-grid ${isRma ? 'form-grid--two' : 'form-grid--three'}`}>
                <Field
                  label="Format de sortie"
                  as="select"
                  value={kind}
                  onChange={(event) => setKind(event.target.value)}
                >
                  {KINDS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Field>
                <Field
                  label="Format de date"
                  as="select"
                  value={dateFormat}
                  onChange={(event) => setDateFormat(event.target.value)}
                >
                  <option value="FR">FR — jour/mois/année</option>
                  <option value="US">US — mois/jour/année</option>
                </Field>
                {!isRma && (
                  <Field
                    label="Code agence (optionnel)"
                    placeholder="Ex. AG-104"
                    value={agencyCode}
                    onChange={(event) => setAgencyCode(event.target.value)}
                  />
                )}
              </div>

              <AnimatePresence initial={false}>
                {!isRma && (
                  <motion.div
                    key="options-standard"
                    className="field-block"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                  >
                    {showSupprNA && (
                      <div className="field-block">
                        <span className="field__label">Liste des agences MAMDA (agence | code_agence)</span>
                        <Dropzone
                          accept=".xlsx,.xls,.csv"
                          multiple={false}
                          files={referenceFile}
                          onChange={setReferenceFile}
                          label="Téléverser la liste agence | code_agence"
                          hint="2 colonnes : agence et code_agence — sinon le Mapping enregistré est utilisé"
                        />
                      </div>
                    )}
                    <div className={`form-grid ${showSupprNA ? 'form-grid--two' : 'form-grid--three'}`}>
                      <Field
                        label="Nom du fichier"
                        placeholder="Ex. MAMDA_MARS"
                        value={customName}
                        onChange={(event) => setCustomName(event.target.value)}
                      />
                      {showSupprNA && (
                        <div className="toggle-block">
                          <Toggle
                            label="Supprimer les lignes NA (2 fichiers)"
                            description="Actif : 1 fichier sans NA + 1 fichier des lignes NA · Désactivé : 1 fichier avec les NA"
                            checked={supprNA}
                            onChange={setSupprNA}
                          />
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

              </AnimatePresence>

              {isRma && (checkingRma || rmaCheck?.length > 0) && (
                <div className="field-block">
                  <span className="field__label">Vérification avant lancement (RMA)</span>
                  {checkingRma ? (
                    <Notice icon={AlertTriangle} tone="mint">Vérification des entêtes, de l’agence et des N° Police…</Notice>
                  ) : (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {rmaCheck.map((item, index) => (
                        <Notice key={`${item.name}-${index}`} icon={item.ok ? CheckCheck : AlertTriangle} tone={item.ok ? 'mint' : 'gold'}>
                          <strong>{item.name}</strong> · {item.rows} lignes · agence : <strong>{item.agence || 'non détectée'}</strong>
                          {item.ok
                            ? ` · entête OK · ${item.policeTotal} N° Police valides (15 chiffres)`
                            : ` — ${item.issues.join(' · ')}`}
                          {(item.policeAnomalie || item.regenRequise) && item.contact && (
                            <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
                              <strong>À contacter pour corriger les N° Police :</strong>
                              <div className="info-chips" style={{ margin: 0 }}>
                                <span className="info-chip"><Building2 size={13} /> <strong>{item.contact.agence}</strong> ({item.contact.codeAgence})</span>
                                {(item.contact.users || []).map((user) => (
                                  <span className="info-chip" key={user}><UserCheck size={13} /> {user}</span>
                                ))}
                              </div>
                              <motion.button
                                type="button"
                                className="btn btn--secondary"
                                style={{ width: 'fit-content' }}
                                onClick={async () => {
                                  const text = [
                                    `Agence : ${item.contact.agence} (${item.contact.codeAgence})`,
                                    `Utilisateur(s) SI : ${(item.contact.users || []).join(', ')}`,
                                    `Fichier : ${item.name}`,
                                    `Ancien code ${item.oldCode} → nouveau code ${item.newCode}`,
                                  ].join('\n')
                                  try {
                                    await navigator.clipboard.writeText(text)
                                    toast.success('Coordonnées copiées.')
                                  } catch {
                                    toast.error('Copie impossible.')
                                  }
                                }}
                                whileHover={{ y: -2 }}
                              >
                                <ClipboardCopy size={14} /> Copier les coordonnées
                              </motion.button>
                            </div>
                          )}
                        </Notice>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="field-block">
                <span className="field__label">Fichiers à traiter</span>
                <Dropzone
                  accept=".xlsx,.xls"
                  multiple
                  files={files}
                  onChange={setFiles}
                  label="Déposez les classeurs agence ici"
                  hint="ou cliquez pour sélectionner plusieurs fichiers Excel"
                />
              </div>

              <div className="panel__actions">
                <RunButton loading={loading} onClick={run} icon={Play}>
                  Traiter les fichiers
                </RunButton>
                {files.length > 0 && <span className="action-hint">{files.length} classeur(s) prêt(s)</span>}
              </div>
            </Panel>

            <AnimatePresence mode="wait">
              {loading && (
                <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Traitement des fichiers agence…" /></Panel>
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
                    <Notice icon={Info}>
                      Le traitement applique les règles propres à chaque agence et génère un classeur par fichier source.
                    </Notice>
                    <EmptyState
                      icon={Sparkles}
                      title="Aucun résultat pour le moment"
                      description="Configurez les options, ajoutez vos classeurs puis lancez le traitement."
                    />
                  </Panel>
                </motion.div>
              )}

              {!loading && !error && result && (
                <motion.div key="result" className="tool__result" initial="hidden" animate="show" variants={containerVariants} exit={{ opacity: 0 }}>
                  <Panel>
                    <SectionTitle
                      eyebrow="Étape 2 / 2"
                      title="Synthèse du traitement"
                      description="Toutes les agences ont été traitées."
                      action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
                    />
                    <motion.div className="stats-grid" variants={listVariants} initial="hidden" animate="show">
                      {stats.map((stat) => <StatCard key={stat.label} {...stat} />)}
                    </motion.div>
                  </Panel>

                  {results.map((item, index) => {
                    const identity = rmaIdentity.find((entry) => entry.name === item.file?.name)
                    const agence = identity?.agence || ''
                    const users = identity?.users || []
                    const user = users[0] || ''
                    const echec = item.info?.raisonEchec || ''
                    return (
                      <Panel key={`${item.name}-${index}`}>
                        <SectionTitle
                          title={item.name}
                          description={echec ? 'Fichier non traité — aucune modification appliquée.' : 'Aperçu du classeur généré et téléchargement individuel.'}
                          action={
                            echec
                              ? <Chip tone="red"><AlertTriangle size={13} /> {echec}</Chip>
                              : isRma && agence
                                ? <span className="section-badge section-badge--mint"><ClipboardCopy size={14} /> RMA · prêt à copier</span>
                                : undefined
                          }
                        />
                        {echec && (
                          <Notice icon={AlertTriangle} tone="gold">
                            <strong>{echec}</strong> — traitement annulé pour ce fichier :
                            aucun N° Police, aucune date ni autre colonne n’a été modifié.
                            Chaque N° Police doit comporter 15 chiffres complets (ex. 661570526004119).
                            Corrigez le fichier source puis relancez.
                          </Notice>
                        )}
                        {isRma && !echec && (identifying || identity) && (
                          <div className="rma-identity">
                            <div className="rma-identity__row">
                              <span className="field__label">Agence</span>
                              <strong className="rma-identity__value">{agence || '—'}</strong>
                              {identity?.codeAgence && <Chip tone="violet">{identity.codeAgence}</Chip>}
                              <motion.button
                                type="button"
                                className="btn btn--secondary rma-identity__copy"
                                disabled={!agence}
                                onClick={() => copyValue(agence, 'Agence')}
                                whileHover={agence ? { y: -2 } : undefined}
                              >
                                <ClipboardCopy size={14} /> Copier Agence
                              </motion.button>
                            </div>
                            <div className="rma-identity__row">
                              <span className="field__label">Utilisateur</span>
                              <strong className="rma-identity__value">{user || '—'}</strong>
                              {users.length > 1 && (
                                <div className="info-chips" style={{ margin: 0 }}>
                                  {users.map((name) => (
                                    <button
                                      type="button"
                                      key={name}
                                      className="info-chip"
                                      style={{ cursor: 'pointer' }}
                                      title="Copier cet utilisateur"
                                      onClick={() => copyValue(name, 'Utilisateur')}
                                    >
                                      <ClipboardCopy size={12} /> {name}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <motion.button
                                type="button"
                                className="btn btn--secondary rma-identity__copy"
                                disabled={!user}
                                onClick={() => copyValue(user, 'Utilisateur')}
                                whileHover={user ? { y: -2 } : undefined}
                              >
                                <ClipboardCopy size={14} /> Copier Utilisateur
                              </motion.button>
                            </div>
                            {(agence || user) && (
                              <div className="rma-identity__row">
                                <motion.button
                                  type="button"
                                  className="btn btn--primary"
                                  onClick={() => copyValue([agence, user].filter(Boolean).join(' | '), 'Agence + Utilisateur')}
                                  whileHover={{ y: -2 }}
                                >
                                  <ClipboardCopy size={14} /> Copier Agence + Utilisateur
                                </motion.button>
                                <motion.a
                                  className="btn btn--ghost"
                                  href="https://api.rma.assurcall.ma/admin/?entity=File&action=list&menuIndex=5&submenuIndex=-1"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  whileHover={{ y: -2 }}
                                >
                                  Ouvrir l’admin RMA
                                </motion.a>
                              </div>
                            )}
                            {identity?.reason && (
                              <Notice icon={AlertTriangle} tone="gold">{identity.reason}</Notice>
                            )}
                          </div>
                        )}
                        <DataTable columns={item.columns} rows={item.rows} emptyText="Aucune ligne à afficher" />
                        <DownloadList files={[item.file].filter(Boolean)} compact />
                      </Panel>
                    )
                  })}

                  {isMamda && (
                    <Panel>
                      <SectionTitle
                        eyebrow="Contrôle mapping"
                        title="Lignes NA — agences manquantes"
                        description="Ces lignes n’ont pas pu être résolues par VLOOKUP. Corrigez la liste agence | code_agence ou le Mapping, puis relancez."
                        action={
                          <Chip tone={naTotal ? 'red' : 'mint'}>
                            {naTotal ? `${naTotal} NA (code_agence)` : 'Aucune NA'}
                          </Chip>
                        }
                      />
                      <Notice icon={supprNA ? CheckCheck : AlertTriangle} tone={supprNA ? 'mint' : 'gold'}>
                        {supprNA
                          ? 'Option « Supprimer les lignes NA » active : 1 fichier sans les lignes NA + 1 fichier contenant uniquement les lignes NA.'
                          : 'Option « Supprimer les lignes NA » désactivée : les lignes NA (code_agence = NA) restent dans le fichier final.'}
                      </Notice>
                      {Object.keys(missingAgencies).length > 0 && (
                        <Notice icon={AlertTriangle} tone="gold">
                          Agences à ajouter (code_agence = NA) :{' '}
                          {Object.entries(missingAgencies)
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 20)
                            .map(([name, count]) => `${name} (${count})`)
                            .join(' · ')}
                        </Notice>
                      )}
                      {results.map((item, index) => {
                        const naRows = item.info?.naRows || []
                        if (!naRows.length) return null
                        const cols = Object.keys(naRows[0])
                        const open = Boolean(naOpen[index])
                        return (
                          <motion.div key={`na-${item.name}-${index}`} style={{ marginTop: 12 }}>
                            <motion.button
                              type="button"
                              className="result-heading"
                              onClick={() => setNaOpen((current) => ({ ...current, [index]: !current[index] }))}
                            >
                              <span className="result-heading__icon"><AlertTriangle size={17} /></span>
                              <span className="result-heading__text">
                                <strong>{item.name}</strong>
                                <small>{item.info?.naCount || naRows.length} ligne(s) NA</small>
                              </span>
                              <motion.span animate={{ rotate: open ? 180 : 0 }}>
                                <ChevronDown size={18} />
                              </motion.span>
                            </motion.button>
                            <AnimatePresence initial={false}>
                              {open && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  style={{ overflow: 'hidden' }}
                                >
                                  <DataTable columns={cols} rows={naRows.map((row) => cols.map((c) => row?.[c]))} />
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </motion.div>
                        )
                      })}
                      {naTotal === 0 && (
                        <Notice icon={CheckCheck} tone="mint">
                          Toutes les agences ont été résolues — aucun VLOOKUP manquant.
                        </Notice>
                      )}
                    </Panel>
                  )}

                  {result.archives?.length > 0 && (
                    <Panel>
                      <SectionTitle title="Archives groupées" description="Téléchargez l’ensemble des fichiers générés." />
                      <DownloadList files={result.archives} />
                    </Panel>
                  )}

                  {isRma && result.report && (
                    <Panel>
                      <SectionTitle
                        eyebrow="Rapport après traitement"
                        title="Synthèse du traitement"
                        description="Synthèse des fichiers traités et des numéros régénérés."
                        action={<Chip tone="mint"><CheckCheck size={13} /> {reportRows.length} ligne(s)</Chip>}
                      />
                      <DataTable
                        columns={reportColumns}
                        rows={reportTableRows}
                        emptyText="Aucune ligne dans le rapport"
                      />
                      <DownloadList files={result.report.files} title="Télécharger le rapport" />
                    </Panel>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {activeTab === 'analysis' && (
          <motion.div
            key="analysis"
            className="agency-step" variants={TAB_VARIANTS}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            <Panel>
              <SectionTitle
                eyebrow="Contrôle qualité"
                title="Analyse d’un fichier agence"
                description="Détecte les doublons de code, les colonnes manquantes et les anomalies de qualité."
                action={<span className="section-badge"><ScanSearch size={14} /> .xlsx · .xls · .csv</span>}
              />
              <Dropzone
                accept=".xlsx,.xls,.csv"
                multiple={false}
                files={analysisFiles}
                onChange={setAnalysisFiles}
                label="Déposez le classeur à analyser"
                hint="ou cliquez pour choisir un fichier"
              />
              <div className="panel__actions">
                <RunButton loading={analysisLoading} onClick={analyze} icon={ScanSearch} loadingLabel="Analyse en cours…">
                  Analyser le fichier
                </RunButton>
                {analysisFiles[0] && (
                  <span className="action-hint">{analysisFiles[0].name}</span>
                )}
              </div>
            </Panel>

            <AnimatePresence mode="wait">
              {analysisLoading && (
                <motion.div key="analysis-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel><LoadingState label="Analyse du classeur en cours…" /></Panel>
                </motion.div>
              )}

              {!analysisLoading && analysisError && (
                <motion.div key="analysis-error" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Panel><ErrorState message={analysisError} onRetry={analyze} /></Panel>
                </motion.div>
              )}

              {!analysisLoading && !analysisError && !analysis && (
                <motion.div key="analysis-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Panel>
                    <EmptyState
                      icon={ScanSearch}
                      title="Aucune analyse effectuée"
                      description="Ajoutez un classeur puis lancez l’analyse pour vérifier les codes et la qualité des données."
                    />
                  </Panel>
                </motion.div>
              )}

              {!analysisLoading && !analysisError && analysis && (
                <motion.div
                  key="analysis-result"
                  className="tool__result"
                  initial="hidden"
                  animate="show"
                  variants={containerVariants}
                  exit={{ opacity: 0 }}
                >
                  <Panel>
                    <SectionTitle
                      eyebrow="Étape 2 / 2"
                      title="État du fichier"
                      description="Indicateurs calculés à partir du classeur analysé."
                      action={
                        <Chip tone={analysis.doubleCode ? 'gold' : 'mint'}>
                          {analysis.doubleCode ? 'Anomalie détectée' : 'Contrôle terminé'}
                        </Chip>
                      }
                    />
                    <StatsGrid stats={analysisStats} />

                    <AnimatePresence initial={false}>
                      {analysis.doubleCode && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                          <Notice icon={AlertTriangle} tone="gold">
                            Double code agence détecté
                            {analysis.nouveauCode ? ` — nouveau code : ${analysis.nouveauCode}` : ''}.
                          </Notice>
                        </motion.div>
                      )}
                      {!!analysis.colonnesManquantes?.length && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                          <Notice icon={AlertTriangle} tone="gold">
                            Colonnes manquantes : {analysis.colonnesManquantes.join(', ')}.
                          </Notice>
                        </motion.div>
                      )}
                      {analysis.mappingStatus === 'incomplet' && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                          <Notice icon={AlertTriangle} tone="gold">
                            Mapping incomplet : {analysis.mappingMessage || 'Vérifiez la correspondance des codes agence.'}
                          </Notice>
                        </motion.div>
                      )}
                      {analysis.mappingStatus === 'pair' && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                          <Notice icon={CheckCheck} tone="mint">
                            {analysis.mappingMessage || MAPPING_LABELS.pair}
                          </Notice>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="info-chips">
                      <span className="info-chip">
                        <span>Mapping</span>
                        <strong>{MAPPING_LABELS[analysis.mappingStatus] || analysis.mappingStatus || '—'}</strong>
                      </span>
                      {analysis.mappingCode && (
                        <span className="info-chip"><span>Code mapping</span><strong>{textValue(analysis.mappingCode)}</strong></span>
                      )}
                      {analysis.mappingAncien && (
                        <span className="info-chip"><span>Ancien code</span><strong>{textValue(analysis.mappingAncien)}</strong></span>
                      )}
                      {analysis.codeGeneration && (
                        <span className="info-chip"><span>Code de génération</span><strong>{textValue(analysis.codeGeneration)}</strong></span>
                      )}
                      {analysis.nomGeneration && (
                        <span className="info-chip"><span>Nom de génération</span><strong>{textValue(analysis.nomGeneration)}</strong></span>
                      )}
                      {analysis.agenceDetectee && (
                        <span className="info-chip"><span>Agence détectée</span><strong>{textValue(analysis.agenceDetectee)}</strong></span>
                      )}
                      {analysis.agenceSource && (
                        <span className="info-chip"><span>Source</span><strong>{textValue(analysis.agenceSource)}</strong></span>
                      )}
                      {quality.police_total != null && (
                        <span className="info-chip"><span>Polices contrôlées</span><strong>{textValue(quality.police_total)}</strong></span>
                      )}
                      {quality.dates_total != null && (
                        <span className="info-chip"><span>Dates contrôlées</span><strong>{textValue(quality.dates_total)}</strong></span>
                      )}
                      {analysis.codesDetectes?.length > 0 && (
                        <span className="info-chip"><span>Codes détectés</span><strong>{analysis.codesDetectes.join(', ')}</strong></span>
                      )}
                      {analysis.doubleDetails && typeof analysis.doubleDetails === 'object' &&
                        Object.entries(analysis.doubleDetails).map(([key, value]) => (
                          <span key={key} className="info-chip">
                            <span>{key}</span>
                            <strong>{textValue(value)}</strong>
                          </span>
                        ))}
                    </div>

                  </Panel>

                  <Panel>
                    <SectionTitle
                      title="Aperçu du classeur"
                      description="Les premières lignes du fichier analysé."
                    />
                    <DataTable
                      columns={analysis.columns || []}
                      rows={analysis.rows || []}
                      emptyText="Aucune ligne à afficher"
                    />
                  </Panel>
                </motion.div>
              )}
            </AnimatePresence>

            <Panel>
              <SectionTitle
                eyebrow="Utilitaire"
                title="Générateur de numéros de police"
                description="Créez une série de numéros à partir d’un code base."
                action={<span className="section-badge"><Hash size={14} /> Séquence</span>}
              />
              <div className="form-grid form-grid--three">
                <Field
                  label="Code base"
                  placeholder="Ex. 1234"
                  value={policeBase}
                  onChange={(event) => setPoliceBase(event.target.value)}
                />
                <Field
                  label="Nombre de numéros"
                  type="number"
                  min="1"
                  max="10000"
                  value={policeCount}
                  onChange={(event) => setPoliceCount(event.target.value)}
                />
                <Field
                  label="Mois (optionnel)"
                  placeholder="Ex. 01"
                  value={policeMois}
                  onChange={(event) => setPoliceMois(event.target.value)}
                />
                <Field
                  label="Année (optionnelle)"
                  placeholder="Ex. 2026"
                  value={policeAnnee}
                  onChange={(event) => setPoliceAnnee(event.target.value)}
                />
              </div>
              <div className="panel__actions">
                <RunButton loading={generatedLoading} onClick={generate} icon={Hash} loadingLabel="Génération en cours…">
                  Générer les numéros
                </RunButton>
              </div>

              <AnimatePresence mode="wait">
                {generatedLoading && (
                  <motion.div key="police-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <LoadingState label="Génération des numéros de police…" />
                  </motion.div>
                )}
                {!generatedLoading && generatedError && (
                  <motion.div key="police-error" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    <ErrorState message={generatedError} onRetry={generate} />
                  </motion.div>
                )}
                {!generatedLoading && !generatedError && !generated && (
                  <motion.div key="police-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <EmptyState
                      icon={Hash}
                      title="Aucun numéro généré"
                      description="Renseignez le code base puis lancez la génération pour obtenir la liste des numéros."
                    />
                  </motion.div>
                )}
                {!generatedLoading && !generatedError && generated && (
                  <motion.div
                    key="police-result"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.25 }}
                  >
                    <div className="panel__actions">
                      <Chip tone="mint">{generated.count ?? generated.numbers?.length ?? 0} numéros générés</Chip>
                      <GhostButton icon={Copy} onClick={copyNumbers}>
                        Copier
                      </GhostButton>
                      {numbersUrl && (
                        <motion.a
                          className="btn btn--ghost"
                          href={numbersUrl}
                          download="numeros_police.txt"
                          whileHover={{ y: -2 }}
                          whileTap={{ scale: 0.97 }}
                        >
                          <Download size={16} aria-hidden="true" />
                          Télécharger .txt
                        </motion.a>
                      )}
                    </div>
                    <div className="file-preview">
                      <div className="file-preview__head">
                        <span><FileText size={15} /> Numéros générés</span>
                        <span className="file-preview__lines">{generated.numbers?.length ?? 0} lignes</span>
                      </div>
                      <pre>{(generated.numbers || []).join('\n') || 'Aucun numéro généré.'}</pre>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </Panel>
          </motion.div>
        )}

        {activeTab === 'mapping' && (
          <motion.div
            key="mapping"
            className="agency-step" variants={TAB_VARIANTS}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            <Panel>
              <button
                type="button"
                className="result-heading"
                onClick={() => setMappingOpen((value) => !value)}
              >
                <span className="result-heading__icon"><Map size={18} /></span>
                <span className="result-heading__text">
                  <strong>Gestion du mapping</strong>
                  <small>{agencyRows.length} agence(s) · {codeRows.length} correspondance(s)</small>
                </span>
                <motion.span animate={{ rotate: mappingOpen ? 180 : 0 }}>
                  <ChevronDown size={18} />
                </motion.span>
              </button>

              <AnimatePresence initial={false}>
                {mappingOpen && (
                  <motion.div
                    className="result-body"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    {mappingLoading && <LoadingState label="Chargement du mapping…" />}
                    {!mappingLoading && mappingError && (
                      <ErrorState message={mappingError} onRetry={refreshMapping} />
                    )}
                    {!mappingLoading && !mappingError && (
                      <div className="form-grid form-grid--two">
                        <div className="catalogue-group">
                          <div className="catalogue-group__head">
                            <Building2 size={16} />
                            <strong>Agences</strong>
                            <span>{agencyRows.length}</span>
                          </div>

                          <div className="field-block">
                            <Field
                              label="Choisir une agence"
                              as="select"
                              icon={Building2}
                              value={selectedAgencyId}
                              onChange={(event) => setSelectedAgencyId(event.target.value)}
                            >
                              <option value="">— Sélectionner une agence —</option>
                              {sortedAgencies.map((row) => (
                                <option key={row.id} value={row.id}>
                                  {row.name} ({row.code})
                                </option>
                              ))}
                            </Field>
                          </div>

                          {selectedAgency ? (
                            <motion.div
                              key={selectedAgency.id}
                              className="form-grid form-grid--two"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.18 }}
                            >
                              <Field
                                label="Code"
                                placeholder="Ex. AGENT_A5863"
                                value={selectedAgency.code}
                                onChange={(event) => updateSelectedAgency({ code: event.target.value })}
                              />
                              <Field
                                label="Nom"
                                placeholder="Ex. AGENCE CENTRALE"
                                value={selectedAgency.name}
                                onChange={(event) => updateSelectedAgency({ name: event.target.value })}
                              />
                              <div className="panel__actions">
                                <motion.button
                                  type="button"
                                  className="btn btn--ghost"
                                  onClick={() => {
                                    const remaining = agencyRows.filter(
                                      (item) => item.id !== selectedAgency.id,
                                    )
                                    setAgencyRows(remaining)
                                    setSelectedAgencyId(remaining[0]?.id || '')
                                  }}
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.96 }}
                                >
                                  <Trash2 size={15} /> Supprimer cette agence
                                </motion.button>
                                <motion.button
                                  type="button"
                                  className="add-chip"
                                  onClick={() => {
                                    const row = { id: makeId('agency'), code: '', name: '' }
                                    setAgencyRows((rows) => [...rows, row])
                                    setSelectedAgencyId(row.id)
                                  }}
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.96 }}
                                >
                                  <Plus size={14} /> Nouvelle agence
                                </motion.button>
                              </div>
                            </motion.div>
                          ) : (
                            <motion.button
                              type="button"
                              className="add-chip"
                              onClick={() => {
                                const row = { id: makeId('agency'), code: '', name: '' }
                                setAgencyRows((rows) => [...rows, row])
                                setSelectedAgencyId(row.id)
                              }}
                              whileHover={{ y: -2 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              <Plus size={14} /> Ajouter une agence
                            </motion.button>
                          )}

                          <div className="panel__actions">
                            <motion.button
                              type="button"
                              className="btn btn--primary"
                              disabled={mappingBusy}
                              onClick={saveAgencies}
                              whileHover={mappingBusy ? undefined : { y: -2 }}
                              whileTap={mappingBusy ? undefined : { scale: 0.97 }}
                            >
                              <Save size={16} /> Enregistrer
                            </motion.button>
                          </div>

                          <div className="field-block">
                            <span className="field__label">Importer un fichier de mapping</span>
                            <Dropzone
                              accept=".xlsx,.xls,.csv"
                              multiple={false}
                              files={importFiles}
                              onChange={setImportFiles}
                              label="Déposez le classeur d’agences"
                              hint="la première colonne contient le code, la seconde le nom"
                            />
                            <Field
                              label="Mode d’import"
                              as="select"
                              value={importMode}
                              onChange={(event) => setImportMode(event.target.value)}
                            >
                              <option value="merge">Fusionner avec le mapping existant</option>
                              <option value="replace">Remplacer le mapping existant</option>
                            </Field>
                          </div>
                          <div className="panel__actions">
                            <motion.button
                              type="button"
                              className="btn btn--secondary"
                              disabled={mappingBusy}
                              onClick={importMapping}
                              whileHover={mappingBusy ? undefined : { y: -2 }}
                              whileTap={mappingBusy ? undefined : { scale: 0.97 }}
                            >
                              <UploadCloud size={16} /> Importer
                            </motion.button>
                            {importResult && (
                              <Notice icon={CheckCheck} tone="mint">
                                {importResult.count} importée(s) · colonnes{' '}
                                <strong>{importResult.columns?.code}</strong> →{' '}
                                <strong>{importResult.columns?.nom}</strong>
                                {importResult.swapped ? ' · inversion corrigée' : ''} ·{' '}
                                {importResult.skipped} ignorée(s)
                              </Notice>
                            )}
                            <motion.a
                              className="btn btn--ghost"
                              href="/api/agency/mapping/export"
                              download="MAPPING_AGENCES.xlsx"
                              whileHover={{ y: -2 }}
                              whileTap={{ scale: 0.97 }}
                            >
                              <Download size={16} /> Exporter .xlsx
                            </motion.a>
                            <motion.button
                              type="button"
                              className="btn btn--ghost"
                              disabled={mappingBusy}
                              onClick={resetMapping}
                              whileHover={mappingBusy ? undefined : { y: -2 }}
                              whileTap={mappingBusy ? undefined : { scale: 0.97 }}
                            >
                              <RotateCcw size={16} /> Réinitialiser
                            </motion.button>
                          </div>
                        </div>

                        <div className="catalogue-group">
                          <div className="catalogue-group__head">
                            <Layers3 size={16} />
                            <strong>Codes ancien → nouveau</strong>
                            <span>{codeRows.length}</span>
                          </div>

                          <div className="field-block">
                            <Field
                              label="Choisir une correspondance"
                              as="select"
                              icon={Layers3}
                              value={selectedCodeId}
                              onChange={(event) => setSelectedCodeId(event.target.value)}
                            >
                              <option value="">— Sélectionner une correspondance —</option>
                              {sortedCodes.map((row) => (
                                <option key={row.id} value={row.id}>
                                  {row.ancien} → {row.nouveau}
                                </option>
                              ))}
                            </Field>
                          </div>

                          {selectedCode ? (
                            <motion.div
                              key={selectedCode.id}
                              className="form-grid form-grid--two"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.18 }}
                            >
                              <Field
                                label="Ancien"
                                placeholder="Ex. 8059"
                                value={selectedCode.ancien}
                                onChange={(event) => updateSelectedCode({ ancien: event.target.value })}
                              />
                              <Field
                                label="Nouveau"
                                placeholder="Ex. 6725"
                                value={selectedCode.nouveau}
                                onChange={(event) => updateSelectedCode({ nouveau: event.target.value })}
                              />
                              <div className="panel__actions">
                                <motion.button
                                  type="button"
                                  className="btn btn--ghost"
                                  onClick={() => {
                                    const remaining = codeRows.filter(
                                      (item) => item.id !== selectedCode.id,
                                    )
                                    setCodeRows(remaining)
                                    setSelectedCodeId(remaining[0]?.id || '')
                                  }}
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.96 }}
                                >
                                  <Trash2 size={15} /> Supprimer
                                </motion.button>
                                <motion.button
                                  type="button"
                                  className="add-chip"
                                  onClick={() => {
                                    const row = { id: makeId('code'), ancien: '', nouveau: '' }
                                    setCodeRows((rows) => [...rows, row])
                                    setSelectedCodeId(row.id)
                                  }}
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.96 }}
                                >
                                  <Plus size={14} /> Nouvelle correspondance
                                </motion.button>
                              </div>
                            </motion.div>
                          ) : (
                            <motion.button
                              type="button"
                              className="add-chip"
                              onClick={() => {
                                const row = { id: makeId('code'), ancien: '', nouveau: '' }
                                setCodeRows((rows) => [...rows, row])
                                setSelectedCodeId(row.id)
                              }}
                              whileHover={{ y: -2 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              <Plus size={14} /> Ajouter une correspondance
                            </motion.button>
                          )}

                          <div className="panel__actions">
                            <motion.button
                              type="button"
                              className="btn btn--primary"
                              disabled={mappingBusy}
                              onClick={saveCodes}
                              whileHover={mappingBusy ? undefined : { y: -2 }}
                              whileTap={mappingBusy ? undefined : { scale: 0.97 }}
                            >
                              <Save size={16} /> Enregistrer
                            </motion.button>
                          </div>
                          <Notice icon={Info}>
                            Les correspondances enregistrées sont utilisées lors de l’analyse et du traitement des fichiers.
                          </Notice>
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </Panel>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
