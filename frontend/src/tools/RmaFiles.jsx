import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Building2,
  CheckCheck,
  Download,
  ExternalLink,
  FileSpreadsheet,
  ListChecks,
  Play,
  RotateCcw,
  ShieldAlert,
  UploadCloud,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { postForm } from '../api.js'
import { containerVariants, listVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Dropzone from '../components/Dropzone.jsx'
import { DataTable, StatsGrid } from '../components/ResultPanel.jsx'
import {
  Chip,
  ErrorState,
  LoadingState,
  Notice,
  Panel,
  RunButton,
  SectionTitle,
} from '../components/ui.jsx'

const RMA_ADMIN_URL = 'https://api.rma.assurcall.ma/admin/?entity=File&action=list&menuIndex=5&submenuIndex=-1'

export default function RmaFiles() {
  const [files, setFiles] = useState([])
  const [reference, setReference] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [openUsers, setOpenUsers] = useState({})
  const toast = useToast()

  const entries = useMemo(
    () => (result?.files || []).flatMap((file) =>
      (file.entries || []).map((entry) => ({ ...entry, file: file.name, fileRows: file.rows })),
    ),
    [result],
  )
  const unmatched = result?.unmatched || []
  const totalRows = (result?.files || []).reduce((sum, file) => sum + (file.rows || 0), 0)
  const matchedRows = entries.reduce((sum, entry) => sum + (entry.rows || 0), 0)

  async function run() {
    if (!files.length) {
      toast.error('Déposez au moins un fichier RMA traité.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    setOpenUsers({})
    try {
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      if (reference[0]) form.append('reference', reference[0])
      const data = await postForm('/api/rma/match-files', form)
      setResult(data)
      toast.success(
        `${data.files?.length || 0} fichier(s) analysé(s) · ${entries.length} correspondance(s).`
      )
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  function reset() {
    setFiles([])
    setReference([])
    setResult(null)
    setError('')
    setOpenUsers({})
  }

  function downloadCsv() {
    const lines = [
      ['Fichier', 'Intermediaire', 'Code agence', 'Agence', 'Utilisateur', 'Lignes'].join(';'),
      ...entries.map((entry) => [
        entry.file,
        entry.intermediaire,
        entry.codeAgence,
        entry.agence,
        (entry.users || []).join(' | '),
        entry.rows,
      ].map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(';')),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'RMA_AGENCE_UTILISATEUR.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <Panel>
        <SectionTitle
          eyebrow="Étape 1 / 2"
          title="Fichiers RMA traités & référence UserSI"
          description="Chaque colonne Intermediaire est résolue vers le Code agence, l’Agence et le(s) Utilisateur SI actif(s) via UserSI_Actifs_FINAL.xlsx."
          action={<span className="section-badge"><UploadCloud size={14} /> .xlsx · .xls · .csv</span>}
        />
        <div className="field-block">
          <span className="field__label">Fichiers RMA traités <span className="required">*</span></span>
          <Dropzone
            accept=".xlsx,.xls,.csv"
            multiple
            files={files}
            onChange={setFiles}
            label="Déposez les fichiers RMA traités ici"
            hint="ou cliquez pour sélectionner plusieurs classeurs Excel"
          />
        </div>
        <div className="field-block">
          <span className="field__label">Référence UserSI_Actifs_FINAL.xlsx (optionnel)</span>
          <Dropzone
            accept=".xlsx,.xls"
            multiple={false}
            files={reference}
            onChange={setReference}
            label="Utiliser une autre référence UserSI"
            hint="sinon UserSI_Actifs_FINAL.xlsx enregistré sur le serveur est utilisé"
          />
        </div>
        <div className="panel__actions">
          <RunButton loading={loading} onClick={run} icon={Play} loadingLabel="Analyse en cours…">
            Identifier Agence &amp; Utilisateur
          </RunButton>
          {(files.length > 0 || result) && (
            <motion.button
              type="button"
              className="btn btn--ghost"
              onClick={reset}
              whileHover={{ y: -2 }}
            >
              <RotateCcw size={15} /> Nouvelle opération
            </motion.button>
          )}
        </div>
      </Panel>

      <AnimatePresence mode="wait">
        {loading && (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Panel><LoadingState label="Résolution des Intermediaire → Agence / Utilisateur…" /></Panel>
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
              <Notice icon={ListChecks} tone="mint">
                Déposez vos fichiers RMA traités puis cliquez sur « Identifier Agence &amp; Utilisateur »
                pour préparer les créations de fichiers dans l’admin RMA.
              </Notice>
            </Panel>
          </motion.div>
        )}
        {!loading && !error && result && (
          <motion.div key="result" className="tool__result" variants={containerVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
            <Panel>
              <SectionTitle
                eyebrow="Étape 2 / 2"
                title="Correspondances identifiées"
                description="Agence et Utilisateur déduits de la colonne Intermediaire via UserSI_Actifs_FINAL.xlsx."
                action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Prêt</span>}
              />
              <StatsGrid
                stats={[
                  { label: 'Fichiers analysés', value: result.files?.length || 0, tone: 'blue', icon: FileSpreadsheet },
                  { label: 'Lignes totales', value: totalRows, tone: 'violet', icon: ListChecks },
                  { label: 'Lignes identifiées', value: matchedRows, tone: 'mint', icon: UserCheck },
                  { label: 'Non résolus', value: unmatched.length, tone: unmatched.length ? 'red' : 'mint', icon: unmatched.length ? ShieldAlert : CheckCheck },
                ]}
              />
              {result.referenceRows ? (
                <Notice icon={CheckCheck} tone="mint">
                  Référence UserSI : {result.referenceRows} lignes · mapping MAPPING_AGENCES_DEFAULT actif.
                </Notice>
              ) : null}
              {unmatched.length > 0 && (
                <Notice icon={ShieldAlert} tone="gold">
                  {unmatched.length} intermediaire(s) non résolu(s) — voir le détail ci-dessous.
                </Notice>
              )}
            </Panel>

            <Panel>
              <SectionTitle
                title="Détail par fichier / Intermediaire"
                description="Un Intermediaire peut correspondre à plusieurs utilisateurs SI actifs ; choisissez celui à utiliser lors de l’ajout du fichier dans l’admin RMA."
                action={<Chip tone="mint">{entries.length} correspondance(s)</Chip>}
              />
              <div style={{ display: 'grid', gap: 10 }}>
                <AnimatePresence initial={false}>
                  {entries.map((entry, index) => {
                    const key = `${entry.file}-${entry.intermediaire}-${index}`
                    const open = !!openUsers[key]
                    return (
                      <motion.div
                        key={key}
                        className="info-chip"
                        style={{ width: '100%', flexDirection: 'column', alignItems: 'stretch', padding: 0, marginBottom: 10 }}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px' }}>
                          <FileSpreadsheet size={15} />
                          <strong title={entry.file}>{entry.file}</strong>
                          <Chip tone="blue">{entry.rows} lignes</Chip>
                          <span title={entry.intermediaire}><Chip tone="gold">Intermediaire : {entry.intermediaire}</Chip></span>
                          <Building2 size={15} />
                          <strong>{entry.agence}</strong>
                          <Chip tone="mint">{entry.codeAgence}</Chip>
                          <button
                            type="button"
                            className="btn btn--ghost"
                            style={{ marginLeft: 'auto' }}
                            onClick={() => setOpenUsers((current) => ({ ...current, [key]: !current[key] }))}
                          >
                            <UserCheck size={14} /> {(entry.users || []).length} utilisateur(s)
                          </button>
                        </div>
                        <AnimatePresence initial={false}>
                          {open && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              style={{ overflow: 'hidden', padding: '0 14px 10px' }}
                            >
                              <div className="info-chips" style={{ margin: 0 }}>
                                {(entry.users || []).length ? entry.users.map((user) => (
                                  <span className="info-chip" key={user}><strong>{user}</strong></span>
                                )) : <span className="muted">Aucun utilisateur SI actif pour cette agence.</span>}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </div>
              <div className="panel__actions">
                {entries.length > 0 && (
                  <motion.button type="button" className="btn btn--secondary" onClick={downloadCsv} whileHover={{ y: -2 }}>
                    <Download size={15} /> Exporter le matching CSV
                  </motion.button>
                )}
                <motion.a
                  className="btn btn--primary"
                  href={RMA_ADMIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  whileHover={{ y: -2 }}
                >
                  <ExternalLink size={15} /> Ouvrir l’admin RMA (Add File)
                </motion.a>
              </div>
              <Notice icon={ShieldAlert} tone="gold">
                Connectez-vous d’abord à l’admin RMA dans le nouvel onglet, puis utilisez « Add File » :
                champ <strong>Echéancié</strong> = fichier RMA traité, <strong>Agence</strong> = agence
                identifiée ci-dessus, <strong>User</strong> = utilisateur SI correspondant.
              </Notice>
            </Panel>

            {unmatched.length > 0 && (
              <Panel>
                <SectionTitle
                  title="Intermediaire non résolus"
                  description="Aucune correspondance dans UserSI_Actifs_FINAL.xlsx ni dans le mapping des agences."
                  action={<Chip tone="red"><XCircle size={13} /> {unmatched.length}</Chip>}
                />
                <DataTable
                  columns={['Fichier', 'Intermediaire', 'Lignes', 'Raison']}
                  rows={unmatched.map((item) => [item.file, item.intermediaire, item.rows, item.reason])}
                />
              </Panel>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
