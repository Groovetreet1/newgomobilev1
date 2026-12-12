import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCheck,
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
import { DownloadList, StatCard } from '../components/ResultPanel.jsx'
import { EmptyState, ErrorState, LoadingState, Notice, Panel, RunButton, SectionTitle } from '../components/ui.jsx'

export default function Avt() {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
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
                {[
                  { label: 'Entrées', key: 'input', tone: 'blue', icon: ListFilter },
                  { label: 'Valides', key: 'valid', tone: 'mint', icon: CheckCheck },
                  { label: 'Invalides', key: 'invalid', tone: 'red', icon: XCircle },
                  { label: 'Doublons', key: 'duplicates', tone: 'gold', icon: Copy },
                  { label: 'GSM vides', key: 'gsmEmpty', tone: 'violet', icon: ArrowRightLeft },
                ].map((stat) => (
                  <StatCard
                    key={stat.key}
                    label={stat.label}
                    value={results.reduce((total, item) => total + (Number(item.stats?.[stat.key]) || 0), 0)}
                    tone={stat.tone}
                    icon={stat.icon}
                  />
                ))}
              </motion.div>
              <DownloadList
                files={results.flatMap((item) => [item.validFile, item.invalidFile].filter(Boolean))}
                title="Fichiers par liste"
                compact
              />
            </Panel>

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
