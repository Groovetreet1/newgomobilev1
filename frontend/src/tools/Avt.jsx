import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCheck,
  ChevronDown,
  Copy,
  FileText,
  ListFilter,
  Megaphone,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { postForm } from '../api.js'
import { usePipeline } from '../PipelineContext.jsx'
import { containerVariants, itemVariants, listVariants, rowVariants } from '../motion.js'
import { useToast } from '../components/Toast.jsx'
import Dropzone from '../components/Dropzone.jsx'
import { DataTable, DownloadList, StatCard } from '../components/ResultPanel.jsx'
import { EmptyState, ErrorState, LoadingState, Notice, Panel, RunButton, SectionTitle } from '../components/ui.jsx'

export default function Avt() {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState({})
  const toast = useToast()
  const { setBoaLists, boaLists, navigate } = usePipeline()

  async function run() {
    if (!files.length) {
      toast.error('Ajoutez au moins un fichier .txt avant de lancer le traitement.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      const data = await postForm('/api/boa/clean', form)
      setResult(data)
      setOpen({})
      // The cleaned XLSX files are handed over to the campaign automation.
      const prepared = (data.results || [])
        .map((item) => item.validFile && ({
          name: item.validFile.name,
          url: item.validFile.url,
          size: item.validFile.size,
          rows: item.stats?.valid ?? 0,
          source: item.name,
        }))
        .filter(Boolean)
      setBoaLists(prepared)
      toast.success(
        `${prepared.length} liste(s) prête(s) pour les campagnes GoMobile.`,
      )
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  const results = result?.results || []

  return (
    <motion.div className="tool" variants={containerVariants} initial="hidden" animate="show">
      <Panel className="panel--compact">
        <SectionTitle
          eyebrow="Étape 1 / 2"
          title="Importer les fichiers AVT"
          description="Un ou plusieurs .txt → un XLSX par fichier."
          action={<span className="section-badge"><FileText size={14} /> .txt · multiple</span>}
        />
        <Dropzone
          accept=".txt"
          multiple
          compact
          inline
          files={files}
          onChange={setFiles}
          label="Déposez vos fichiers AVT"
          hint="ou cliquez pour parcourir (plusieurs fichiers)"
        />
        <div className="panel__actions">
          <RunButton loading={loading} onClick={run} icon={Play}>
            Nettoyer les contacts
          </RunButton>
          {files.length > 0 && <span className="action-hint">{files.length} fichier(s) sélectionné(s)</span>}
        </div>
      </Panel>

      <AnimatePresence mode="wait">
        {loading && (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Panel><LoadingState label="Nettoyage des fichiers AVT…" /></Panel>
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
                title="Prêt à nettoyer vos contacts"
                description="Les doublons et numéros invalides sont détectés automatiquement. Les fichiers propres et supprimés sont générés pour chaque AVT."
              />
            </Panel>
          </motion.div>
        )}

        {!loading && !error && result && (
          <motion.div key="result" className="tool__result" initial="hidden" animate="show" variants={containerVariants} exit={{ opacity: 0 }}>
            <Panel>
              <SectionTitle
                eyebrow="Étape 2 / 2"
                title="Résultats par fichier"
                description={`${results.length} fichier(s) traité(s) avec succès.`}
                action={<span className="section-badge section-badge--mint"><CheckCheck size={14} /> Terminé</span>}
              />
              <motion.div className="stats-grid stats-grid--compact" variants={listVariants} initial="hidden" animate="show">
                {results.map((item) => (
                  <StatCard
                    key={item.name}
                    label={item.name}
                    value={item.stats?.valid}
                    suffix={`/${item.stats?.input ?? 0} valides`}
                    tone="mint"
                    icon={ListFilter}
                  />
                ))}
              </motion.div>
            </Panel>

            {results.map((item, index) => {
              const expanded = open[index] ?? index === 0
              return (
                <Panel key={`${item.name}-${index}`}>
                  <button
                    type="button"
                    className="result-heading"
                    onClick={() => setOpen((current) => ({ ...current, [index]: !expanded }))}
                  >
                    <span className="result-heading__icon"><FileText size={18} /></span>
                    <span className="result-heading__text">
                      <strong>{item.name}</strong>
                      <small>{item.stats?.valid ?? 0} valides · {item.stats?.invalid ?? 0} invalides · {item.stats?.duplicates ?? 0} doublons</small>
                    </span>
                    <motion.span animate={{ rotate: expanded ? 180 : 0 }}>
                      <ChevronDown size={18} />
                    </motion.span>
                  </button>

                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.3 }}
                        className="result-body"
                      >
                        <motion.div className="stat-row" variants={listVariants} initial="hidden" animate="show">
                          <StatCard label="Entrées" value={item.stats?.input} tone="blue" icon={ListFilter} />
                          <StatCard label="Valides" value={item.stats?.valid} tone="mint" icon={CheckCheck} />
                          <StatCard label="Invalides" value={item.stats?.invalid} tone="red" icon={XCircle} />
                          <StatCard label="Doublons" value={item.stats?.duplicates} tone="gold" icon={Copy} />
                          <StatCard label="GSM vides" value={item.stats?.gsmEmpty} tone="violet" icon={ArrowRightLeft} />
                        </motion.div>
                        <DataTable columns={item.columns} rows={item.rows} emptyText="Aucune ligne à afficher" />
                        <DownloadList
                          files={[item.validFile, item.invalidFile].filter(Boolean)}
                          title="Fichiers de ce contact"
                          compact
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </Panel>
              )
            })}

            {boaLists.length > 0 && (
              <Panel>
                <SectionTitle
                  eyebrow="Étape suivante"
                  title="Passer aux campagnes GoMobile"
                  description="Les listes valides issues de ce nettoyage sont transmises à l’automatisation : aucun nouveau téléversement nécessaire."
                  action={
                    <span className="section-badge section-badge--mint">
                      <Megaphone size={14} /> {boaLists.length} liste(s)
                    </span>
                  }
                />
                <Notice icon={Megaphone} tone="mint">
                  Retrouvez ces listes dans l’onglet <strong>Campagnes GoMobile</strong> →
                  étape « Listes » → « Depuis AVT → APT ». La clé API reste saisie à ce moment-là.
                </Notice>
                <div className="panel__actions">
                  <RunButton
                    onClick={() => navigate?.('campaigns')}
                    icon={Megaphone}
                  >
                    Configurer les campagnes <ArrowRight size={15} />
                  </RunButton>
                </div>
              </Panel>
            )}

            {result.archives?.length > 0 && (
              <Panel>
                <SectionTitle
                  title="Archives groupées"
                  description="Téléchargez tous les fichiers valides ou tous les fichiers supprimés en une seule archive."
                />
                <DownloadList files={result.archives} />
              </Panel>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
