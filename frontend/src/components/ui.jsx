import { motion } from 'framer-motion'
import {
  AlertCircle,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Inbox,
  Loader2,
  Play,
} from 'lucide-react'
import { itemVariants, tapLift } from '../motion.js'

export function Panel({ className = '', children, ...props }) {
  return (
    <motion.section className={`panel ${className}`} variants={itemVariants} {...props}>
      {children}
    </motion.section>
  )
}

export function SectionTitle({ eyebrow, title, description, action }) {
  return (
    <div className="section-title">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="section-title__action">{action}</div>}
    </div>
  )
}

export function RunButton({ loading, children, icon: Icon = Play, loadingLabel = 'Traitement en cours…', ...props }) {
  return (
    <motion.button
      type="button"
      className="btn btn--primary btn--run"
      whileHover={loading ? undefined : { y: -2 }}
      whileTap={loading ? undefined : tapLift}
      disabled={loading}
      {...props}
    >
      <span className="btn__shimmer" aria-hidden="true" />
      {loading ? (
        <>
          <Loader2 className="spin" size={17} aria-hidden="true" />
          {loadingLabel}
        </>
      ) : (
        <>
          {Icon ? <Icon size={17} aria-hidden="true" /> : null}
          {children}
        </>
      )}
    </motion.button>
  )
}

export function GhostButton({ icon: Icon, children, className = '', ...props }) {
  return (
    <motion.button
      type="button"
      className={`btn btn--ghost ${className}`}
      whileHover={{ y: -2 }}
      whileTap={tapLift}
      {...props}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </motion.button>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, description }) {
  return (
    <motion.div
      className="state state--empty"
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35 }}
    >
      <div className="state__icon">
        <Icon size={28} strokeWidth={1.6} />
      </div>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
    </motion.div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <motion.div
      className="state state--error"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className="state__icon">
        <AlertCircle size={26} />
      </div>
      <div>
        <h3>Le traitement a échoué</h3>
        <p>{message || 'Une erreur inattendue est survenue.'}</p>
      </div>
      {onRetry && (
        <GhostButton icon={Loader2} onClick={onRetry}>
          Réessayer
        </GhostButton>
      )}
    </motion.div>
  )
}

export function LoadingState({ label = 'Analyse des fichiers en cours…' }) {
  return (
    <motion.div
      className="state state--loading"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <Loader2 className="spin" size={26} />
      <h3>{label}</h3>
      <div className="progress">
        <motion.div
          className="progress__bar"
          initial={{ width: '4%' }}
          animate={{ width: '92%' }}
          transition={{ duration: 4.5, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
      <p>Le backend traite vos données…</p>
    </motion.div>
  )
}

export function Chip({ children, tone = 'blue', className = '' }) {
  return <span className={`chip chip--${tone} ${className}`}>{children}</span>
}

export function Notice({ children, icon: Icon = AlertCircle, tone = 'info' }) {
  return (
    <motion.div className={`notice notice--${tone}`} variants={itemVariants}>
      <Icon size={17} aria-hidden="true" />
      <span>{children}</span>
    </motion.div>
  )
}

const FILE_ICONS = { zip: FileArchive, xlsx: FileSpreadsheet, xls: FileSpreadsheet, txt: FileText, csv: FileText }

export function fileIcon(kind) {
  return FILE_ICONS[String(kind || '').toLowerCase()] || FileText
}

export function formatSize(size) {
  if (!size && size !== 0) return null
  if (size < 1024) return `${size} o`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} Ko`
  return `${(size / (1024 * 1024)).toFixed(1)} Mo`
}

export default Panel
