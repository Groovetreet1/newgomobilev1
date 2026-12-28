import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  CheckCheck,
  Download,
  FileSpreadsheet,
  ListChecks,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { postForm } from '../api.js'
import { containerVariants, listVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Dropzone from '../components/Dropzone.jsx'
import { DownloadList, StatCard, StatsGrid } from '../components/ResultPanel.jsx'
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

export default function WafaSalaf() {
  const [files, setFiles] = useState([])
  const [reference, setReference] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const toast = useToast()

  async function run() {
    if (!files.length) {
      toast.error('Déposez au moins une liste à nettoyer.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      if (reference[0]) form.append('reference', reference[0])
      const data = await postForm('/api/wafasalaf/clean', form)
      setResult(data)
      const removed = (data.files || []).reduce((sum, item) => sum + (item.rowsRemoved || 0), 0)
      toast.success(`${removed} numéro(s) blacklisté(s) supprimé(s).`)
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
  }

  const items = result?.files || []
  const rowsIn = items.reduce((sum, item) => sum + (item.rowsIn || 0), 0)
  const rowsRemoved = items.reduce((sum, item) => sum + (item.rowsRemoved || 0), 0)
  const rowsOut = items.reduce((sum, item) => sum + (item.rowsOut || 0), 0)

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <Panel>
        <SectionTitle
          eyebrow="Étape 1 / 2"
          title="Nettoyage WafaSalaf Black liste"
          description="Tout numéro présent dans « Blackliste au 24-12-2026.xlsx » est retiré de la ligne correspondante."
          action={<span className="section-badge section-badge--mint"><ShieldCheck size={14} /> {result?.blacklistCount ? `${result.blacklistCount} numéros` : 'Référence du 24/12/2026'}</span>}
        />
        <div className="field-block">
          <span className="field__label">Listes à nettoyer <span className="required">*</span></span>
          <Dropzone
            accept=".xlsx,.xls,.csv"
            multiple
            files={files}
            onChange={setFiles}
            label="Déposez vos listes ici"
            hint=".xlsx · .xls · .csv — détection automatique de la colonne téléphone"
          />
        </div>
        <div className="field-block">
          <span className="field__label">Autre blackliste (optionnel)</span>
          <Dropzone
            accept=".xlsx,.xls,.csv"
            multiple={false}
            files={reference}
            onChange={setReference}
            label="Utiliser une autre blackliste"
            hint="sinon « Blackliste au 24-12-2026.xlsx » enregistré sur le serveur est utilisé"
          />
        </div>
        <div className="panel__actions">
          <RunButton loading={loading} onClick={run} icon={Play} loadingLabel="Nettoyage en cours…">
            Supprimer les numéros blacklistés
          </RunButton>
          {(files.length > 0 || result) && (
            <motion.button type="button" className="btn btn--ghost" onClick={reset} whileHover={{ y: -2 }}>
              <RotateCcw size={15} /> Nouvelle opération
            </motion.button>
          )}
        </div>
      </Panel>

      <AnimatePresence mode="wait">
        {loading && (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Panel><LoadingState label="Comparaison avec la blackliste WafaSalaf…" /></Panel>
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
                icon={ShieldCheck}
                title="Prêt à filtrer"
                description={`La référence « Blackliste au 24-12-2026.xlsx » est utilisée automatiquement (${'comparaison sur 9 chiffres'}) : +2126..., 06..., 2126... et 002126... sont reconnus comme identiques.`}
              />
            </Panel>
          </motion.div>
        )}
        {!loading && !error && result && (
          <motion.div key="result" className="tool__result" variants={containerVariants} initial="hidden" animate="show" exit={{ opacity: 0 }}>
            <Panel>
              <SectionTitle
                eyebrow="Étape 2 / 2"
                title="Synthèse du nettoyage"
                description="Fichiers finaux sans les numéros blacklistés."
                action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
              />
              <StatsGrid
                stats={[
                  { label: 'Fichiers', value: items.length, tone: 'blue', icon: FileSpreadsheet },
                  { label: 'Lignes avant', value: rowsIn, tone: 'violet', icon: ListChecks },
                  { label: 'Lignes supprimées', value: rowsRemoved, tone: 'red', icon: Trash2 },
                  { label: 'Lignes finales', value: rowsOut, tone: 'mint', icon: CheckCheck },
                ]}
              />
              {result.blacklistCount > 0 && (
                <Notice icon={ShieldCheck} tone="mint">
                  Référence : {result.blacklistRows} lignes · {result.blacklistCount} numéros uniques blacklistés.
                </Notice>
              )}
            </Panel>

            {items.map((item, index) => (
              <Panel key={`${item.name}-${index}`}>
                <SectionTitle
                  title={item.cleanFile?.name || item.name}
                  description={`Colonne téléphone : ${item.phoneColumn} · ${item.rowsRemoved} ligne(s) supprimée(s) sur ${item.rowsIn}.`}
                  action={<Chip tone={item.rowsRemoved ? 'gold' : 'mint'}>{item.rowsOut} lignes finales</Chip>}
                />
                <DownloadList
                  files={[item.cleanFile, item.removedFile].filter(Boolean)}
                  title="Fichiers générés"
                  compact
                />
                {item.removedNumbers?.length > 0 && (
                  <div className="field-block">
                    <span className="field__label">Exemples de numéros supprimés</span>
                    <div className="info-chips" style={{ margin: 0 }}>
                      {item.removedNumbers.map((number) => (
                        <span className="info-chip" key={number}><ShieldAlert size={12} /> {number}</span>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
