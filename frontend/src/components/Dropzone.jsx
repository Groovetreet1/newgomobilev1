import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Layers3,
  UploadCloud,
  X,
} from 'lucide-react'

function acceptList(accept) {
  if (!accept) return []
  const values = Array.isArray(accept) ? accept : String(accept).split(',')
  return values.map((value) => value.trim().toLowerCase()).filter(Boolean)
}

function isAccepted(name, allowed) {
  if (!allowed.length) return true
  const lower = name.toLowerCase()
  const ext = `.${lower.split('.').pop()}`
  return allowed.some((rule) => rule === ext || rule === lower || rule === `*.${ext.slice(1)}`)
}

function FileChip({ file, index, onRemove }) {
  const Icon = /\.xlsx?$/i.test(file.name) ? FileSpreadsheet : FileText
  return (
    <motion.li
      key={`${file.name}-${file.size}-${index}`}
      className="file-chip"
      layout
      initial={{ opacity: 0, y: 10, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 20, scale: 0.9 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
    >
      <Icon size={16} aria-hidden="true" />
      <span className="file-chip__name" title={file.name}>
        {file.name}
      </span>
      <span className="file-chip__size">{(file.size / 1024).toFixed(0)} Ko</span>
      <CheckCircle2 size={14} className="file-chip__ok" aria-hidden="true" />
      <button
        type="button"
        className="file-chip__remove"
        onClick={(event) => {
          event.stopPropagation()
          onRemove(index)
        }}
        aria-label={`Retirer ${file.name}`}
      >
        <X size={13} />
      </button>
    </motion.li>
  )
}

/**
 * Controlled drag & drop zone.
 * files / onChange are owned by the parent view.
 */
export default function Dropzone({
  accept,
  multiple = false,
  files = [],
  onChange,
  label = 'Déposez vos fichiers ici',
  hint = 'ou cliquez pour parcourir votre ordinateur',
  compact = false,
  inline = false,
}) {
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const dragDepth = useRef(0)
  const inputRef = useRef(null)
  const allowed = acceptList(accept)

  function addFiles(fileList) {
    const incoming = Array.from(fileList || [])
    if (!incoming.length) return

    const invalid = incoming.filter((file) => !isAccepted(file.name, allowed))
    const accepted = incoming.filter((file) => isAccepted(file.name, allowed))

    if (invalid.length) {
      setError(
        `Format non accepté : ${invalid.map((file) => file.name).join(', ')}${
          allowed.length ? ` (attendu : ${allowed.join(', ')})` : ''
        }`,
      )
    } else {
      setError('')
    }

    if (!accepted.length) return

    const known = new Set(files.map((file) => `${file.name}:${file.size}`))
    const unique = accepted.filter((file) => !known.has(`${file.name}:${file.size}`))
    if (!unique.length) return

    onChange(multiple ? [...files, ...unique] : unique.slice(0, 1))
  }

  function onDrop(event) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    addFiles(event.dataTransfer.files)
  }

  function onDragEnter(event) {
    event.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }

  function onDragLeave(event) {
    event.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  function removeFile(index) {
    onChange(files.filter((_, i) => i !== index))
    setError('')
  }

  const rest = files.length - 1

  return (
    <div className="dropzone-wrap">
      <motion.div
        className={`dropzone ${dragging ? 'dropzone--active' : ''} ${compact ? 'dropzone--compact' : ''} ${inline ? 'dropzone--inline' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={label}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragEnter={onDragEnter}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        animate={dragging ? { scale: 1.018, y: -4 } : { scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 340, damping: 18 }}
      >
        <motion.div
          className="dropzone__icon"
          animate={dragging ? { y: [0, -8, 0], rotate: [0, -8, 8, 0] } : { y: 0, rotate: 0 }}
          transition={dragging ? { duration: 0.9, repeat: Infinity } : { duration: 0.3 }}
        >
          <UploadCloud size={compact ? 22 : 30} strokeWidth={1.7} />
        </motion.div>
        <div className="dropzone__text">
          <strong>{dragging ? 'Relâchez pour ajouter les fichiers' : label}</strong>
          <span>{hint}</span>
          {allowed.length > 0 && (
            <span className="dropzone__formats">Formats acceptés : {allowed.join(', ')}</span>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          hidden
          onChange={(event) => {
            addFiles(event.target.files)
            event.target.value = ''
          }}
        />
      </motion.div>

      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            className="dropzone__error"
            initial={{ opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0 }}
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {files.length > 0 && (
          <motion.ul className="file-list" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <FileChip file={files[0]} index={0} onRemove={removeFile} />

            {rest > 0 && (
              <motion.li
                key="file-summary"
                className="file-chip file-chip--summary"
                layout
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
              >
                <button
                  type="button"
                  className="file-chip__toggle"
                  onClick={() => setExpanded((value) => !value)}
                  aria-expanded={expanded}
                >
                  <Layers3 size={15} aria-hidden="true" />
                  <span>
                    {expanded
                      ? 'Masquer les autres'
                      : `+${rest} autre${rest > 1 ? 's' : ''}`}{' '}
                    <small>· {files.length} au total</small>
                  </span>
                  <motion.span animate={{ rotate: expanded ? 180 : 0 }}>
                    <ChevronDown size={14} />
                  </motion.span>
                </button>
                {expanded && (
                  <button
                    type="button"
                    className="file-chip__clear"
                    onClick={() => {
                      onChange([])
                      setExpanded(false)
                    }}
                    title="Tout retirer"
                    aria-label="Tout retirer"
                  >
                    <X size={13} />
                  </button>
                )}
              </motion.li>
            )}

            <AnimatePresence initial={false}>
              {expanded && files.slice(1).map((file, index) => (
                <FileChip key={`${file.name}-${file.size}-${index + 1}`} file={file} index={index + 1} onRemove={removeFile} />
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}
