import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

/**
 * Labeled control with an optional leading icon, hint and error message.
 * `as` can be "input", "select" or "textarea".
 */
export function Field({
  label,
  hint,
  error,
  icon: Icon,
  as = 'input',
  className = '',
  children,
  ...props
}) {
  const Control = as
  return (
    <label className={`field ${error ? 'field--error' : ''} ${className}`}>
      {label && <span className="field__label">{label}</span>}
      <span className="field__wrap">
        {Icon && <Icon size={16} className="field__icon" aria-hidden="true" />}
        {as === 'select' ? (
          <Control className="field__control field__control--select" {...props}>
            {children}
          </Control>
        ) : (
          <Control className="field__control" {...props} />
        )}
        {as === 'select' && <span className="field__chevron" aria-hidden="true" />}
      </span>
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error">{error}</span>}
    </label>
  )
}

/** Password input with a show / hide toggle — used for the API key. */
export function PasswordField({ label, hint, error, icon: Icon, ...props }) {
  const [visible, setVisible] = useState(false)
  return (
    <label className={`field ${error ? 'field--error' : ''}`}>
      {label && <span className="field__label">{label}</span>}
      <span className="field__wrap">
        {Icon && <Icon size={16} className="field__icon" aria-hidden="true" />}
        <input
          className="field__control field__control--password"
          type={visible ? 'text' : 'password'}
          autoComplete="off"
          {...props}
        />
        <button
          type="button"
          className="field__toggle"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Masquer la clé API' : 'Afficher la clé API'}
          tabIndex={-1}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error">{error}</span>}
    </label>
  )
}

/** Small on/off switch rendered as a real checkbox. */
export function Toggle({ label, description, checked, onChange }) {
  return (
    <label className="toggle">
      <span className="toggle__text">
        <span className="toggle__label">{label}</span>
        {description && <span className="toggle__description">{description}</span>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="toggle__track" aria-hidden="true">
        <span className="toggle__thumb" />
      </span>
    </label>
  )
}

export default Field
