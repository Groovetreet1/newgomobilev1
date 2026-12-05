import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion'
import { ChevronDown, Download, FileArchive, FileSpreadsheet, FileText, Table2 } from 'lucide-react'
import { fileIcon, formatSize } from './ui.jsx'
import { listVariants, rowVariants } from '../motion.js'

/** Animated integer counter. */
export function CountUp({ value, duration = 0.9 }) {
  const numeric = Number(value)
  const motionValue = useMotionValue(0)
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    if (!Number.isFinite(numeric)) {
      setDisplay(0)
      return undefined
    }
    const controls = animate(motionValue, numeric, {
      duration,
      ease: 'easeOut',
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    })
    return () => controls.stop()
  }, [numeric, duration, motionValue])

  return <>{Number.isFinite(numeric) ? display.toLocaleString('fr-FR') : '—'}</>
}

export function StatCard({ label, value, tone = 'blue', icon: Icon, suffix }) {
  return (
    <motion.div
      className={`stat-card stat-card--${tone}`}
      variants={rowVariants}
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
    >
      <div className="stat-card__top">
        <span className="stat-card__icon">{Icon && <Icon size={17} />}</span>
        <span className="stat-card__label">{label}</span>
      </div>
      <div className="stat-card__value">
        <CountUp value={value} />
        {suffix && <span className="stat-card__suffix">{suffix}</span>}
      </div>
    </motion.div>
  )
}

export function StatsGrid({ stats = [] }) {
  if (!stats.length) return null
  return (
    <motion.div className="stats-grid" variants={listVariants} initial="hidden" animate="show">
      {stats.map((stat) => (
        <StatCard key={stat.label} {...stat} />
      ))}
    </motion.div>
  )
}

function cellText(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Scrollable, sticky-header table with a progressive "show more". */
export function DataTable({ columns = [], rows = [], pageSize = 30, emptyText = 'Aucune donnée' }) {
  const [expanded, setExpanded] = useState(false)
  const visible = useMemo(
    () => (expanded ? rows : rows.slice(0, pageSize)),
    [rows, expanded, pageSize],
  )

  if (!columns.length) {
    return <div className="table-empty">{emptyText}</div>
  }

  return (
    <div className="data-table">
      <div className="data-table__scroll">
        <table>
          <thead>
            <tr>
              <th className="data-table__index">#</th>
              {columns.map((column, index) => (
                <th key={`${column}-${index}`}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {visible.map((row, rowIndex) => (
                <motion.tr
                  key={rowIndex}
                  variants={rowVariants}
                  initial="hidden"
                  animate="show"
                  transition={{ delay: Math.min(rowIndex * 0.012, 0.4) }}
                >
                  <td className="data-table__index">{rowIndex + 1}</td>
                  {columns.map((column, colIndex) => {
                    const text = cellText(row?.[colIndex])
                    return (
                      <td key={`${column}-${colIndex}`} title={text}>
                        {text}
                      </td>
                    )
                  })}
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
        {!rows.length && <div className="table-empty">{emptyText}</div>}
      </div>
      <div className="data-table__footer">
        <span>
          <Table2 size={13} /> {rows.length.toLocaleString('fr-FR')} ligne
          {rows.length > 1 ? 's' : ''}
        </span>
        {rows.length > pageSize && (
          <button type="button" className="link-button" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Afficher moins' : `Afficher les ${rows.length.toLocaleString('fr-FR')} lignes`}
            <ChevronDown size={14} className={expanded ? 'flip' : ''} />
          </button>
        )}
      </div>
    </div>
  )
}

export function DownloadButton({ file, compact = false }) {
  if (!file?.url) return null
  const Icon = fileIcon(file.kind || file.name?.split('.').pop())
  return (
    <motion.a
      className={`download-btn ${compact ? 'download-btn--compact' : ''}`}
      href={file.url}
      download={file.name}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.97 }}
    >
      <span className={`download-btn__icon download-btn__icon--${file.kind || 'file'}`}>
        <Icon size={compact ? 16 : 19} />
      </span>
      <span className="download-btn__body">
        <strong>{file.name}</strong>
        {!compact && formatSize(file.size) && (
          <small>{formatSize(file.size)} · {String(file.kind || 'fichier').toUpperCase()}</small>
        )}
      </span>
      <Download size={16} className="download-btn__arrow" />
    </motion.a>
  )
}

export function DownloadList({ files = [], title, compact = false }) {
  const valid = files.filter((file) => file?.url)
  if (!valid.length) return null
  return (
    <div className="download-group">
      {title && <h4>{title}</h4>}
      <div className="download-grid">
        {valid.map((file, index) => (
          <DownloadButton key={`${file.name}-${index}`} file={file} compact={compact} />
        ))}
      </div>
    </div>
  )
}

export { FileArchive, FileSpreadsheet, FileText }
