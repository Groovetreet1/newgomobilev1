import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  CheckCheck,
  Copy,
  FileSpreadsheet,
  Info,
  MessageSquare,
  PhoneOff,
  Play,
  Rows3,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { postForm } from '../api.js'
import Field from '../components/Field.jsx'
import { containerVariants, itemVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Dropzone from '../components/Dropzone.jsx'
import { DownloadList, DataTable, StatsGrid } from '../components/ResultPanel.jsx'
import { EmptyState, ErrorState, LoadingState, Notice, Panel, RunButton, SectionTitle } from '../components/ui.jsx'

export default function Eqdom() {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [activeSheet, setActiveSheet] = useState(0)
  const [mode, setMode] = useState('appel')
  const toast = useToast()

  async function run() {
    if (!files.length) {
      toast.error('Ajoutez un fichier Excel avant de lancer le traitement.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const form = new FormData()
      form.append('file', files[0])
      form.append('mode', mode)
      const data = await postForm('/api/eqdom/process', form)
      setResult(data)
      setActiveSheet(0)
      toast.success('Fichier EQDOM traité avec succès.')
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  const total = (result?.stats || []).find(
    (row) => String(row.Feuille || '').toUpperCase() === 'TOTAL',
  ) || result?.stats?.[0]

  const statCards = [
    { label: 'Lignes en entrée', value: total?.['Lignes originales'], tone: 'blue', icon: Rows3 },
    { label: 'Lignes valides', value: total?.['Lignes valides'], tone: 'mint', icon: CheckCheck },
    { label: 'Lignes non valides', value: total?.['Lignes non valides'], tone: 'red', icon: XCircle },
    { label: 'Sans téléphone', value: total?.['Sans téléphone'], tone: 'gold', icon: PhoneOff },
    { label: 'Mauvais préfixe', value: total?.mauvaisPrefixe ?? total?.['Mauvais prefixe'], tone: 'gold', icon: AlertTriangle },
    { label: 'Doublons', value: total?.['Doublons'], tone: 'violet', icon: Copy },
    ...(mode === 'sms'
      ? [{ label: '05 supprimés (SMS)', value: total?.['SMS 05 supprimés'] ?? 0, tone: 'gold', icon: MessageSquare }]
      : []),
  ]

  const sheets = result?.sheets || []
  const sheetIndex = Math.min(activeSheet, Math.max(0, sheets.length - 1))
  const sheet = sheets[sheetIndex]

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <Panel>
        <SectionTitle
          eyebrow="Étape 1 / 2"
          title="Importer le fichier EQDOM"
          description="Un seul classeur Excel est traité à la fois. Les feuilles sont analysées séparément."
          action={<span className="section-badge"><FileSpreadsheet size={14} /> .xlsx · .xls</span>}
        />
        <Field
          label="Type de traitement"
          as="select"
          icon={MessageSquare}
          value={mode}
          onChange={(event) => setMode(event.target.value)}
          hint={
            mode === 'sms'
              ? 'SMS : les numéros commençant par 05 sont supprimés (06 / 07 conservés).'
              : 'Appel : tous les numéros marocains 05 / 06 / 07 sont conservés.'
          }
        >
          <option value="appel">Appel · 05 / 06 / 07</option>
          <option value="sms">SMS · 06 / 07 (05 supprimés)</option>
        </Field>
        <Dropzone
          accept=".xlsx,.xls"
          multiple={false}
          files={files}
          onChange={setFiles}
          label="Déposez le classeur EQDOM ici"
          hint="ou cliquez pour choisir un fichier Excel"
        />
        <div className="panel__actions">
          <RunButton loading={loading} onClick={run} icon={Play}>
            Lancer le traitement
          </RunButton>
          {files.length > 0 && (
            <span className="action-hint">
              {files[0].name} · {(files[0].size / 1024).toFixed(0)} Ko
            </span>
          )}
        </div>
      </Panel>

      <AnimatePresence mode="wait">
        {loading && (
          <motion.div key="loading" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Panel><LoadingState label="Nettoyage et segmentation en cours…" /></Panel>
          </motion.div>
        )}

        {!loading && error && (
          <motion.div key="error" className="tool__state" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Panel><ErrorState message={error} onRetry={run} /></Panel>
          </motion.div>
        )}

        {!loading && !error && !result && (
          <motion.div key="empty" className="tool__state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Panel>
              <EmptyState
                icon={Sparkles}
                title="Prêt à traiter vos données"
                description="Importez un classeur puis lancez le traitement pour obtenir les statistiques, un aperçu et les fichiers générés."
              />
            </Panel>
          </motion.div>
        )}

        {!loading && !error && result && (
          <motion.div key="result" className="tool__result" initial="hidden" animate="show" exit={{ opacity: 0 }} variants={containerVariants}>
            <Panel>
              <SectionTitle
                eyebrow="Étape 2 / 2"
                title="Résultats du traitement"
                description="Vue d’ensemble des lignes contrôlées toutes feuilles confondues."
                action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
              />
              {result?.mode === 'sms' && (
                <Notice icon={MessageSquare} tone="mint">
                  Mode SMS : les numéros 05 ont été supprimés. Fichiers ZIP : EQDOM_MRKG_FIC_SMS_SEGEMENT1_DATE.xlsx, SEGEMENT2_DATE.xlsx, …
                </Notice>
              )}
              {total?.Remarque && (
                <Notice icon={Info} tone="gold">{total.Remarque}</Notice>
              )}
              <StatsGrid stats={statCards} />
            </Panel>

            <Panel>
              <SectionTitle
                title="Aperçu des données"
                description={`${sheets.length} feuille${sheets.length > 1 ? 's' : ''} analysée${sheets.length > 1 ? 's' : ''}`}
              />
              {sheets.length > 1 && (
                <div className="tabs">
                  {sheets.map((item, index) => (
                    <button
                      type="button"
                      key={item.name || index}
                      className={`tab ${index === sheetIndex ? 'tab--active' : ''}`}
                      onClick={() => setActiveSheet(index)}
                    >
                      {index === sheetIndex && (
                        <motion.span
                          layoutId="eqdom-sheet-pill"
                          className="tab__pill"
                          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                        />
                      )}
                      <span className="tab__label">{item.name || `Feuille ${index + 1}`}</span>
                    </button>
                  ))}
                </div>
              )}
              <DataTable columns={sheet?.columns} rows={sheet?.rows} emptyText="Aucune ligne à afficher" />
            </Panel>

            <Panel>
              <SectionTitle
                title="Fichiers générés"
                description="Téléchargez le classeur global ou l’archive complète."
              />
              <DownloadList files={result.files} />
            </Panel>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
