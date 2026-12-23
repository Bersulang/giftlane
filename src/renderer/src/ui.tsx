import { AnimatePresence, motion } from 'motion/react'
import { useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react'

export function Field({ label, error, hint, wide, children }: { label: string; error?: string; hint?: string; wide?: boolean; children: (p: { id: string; 'aria-invalid': boolean; 'aria-describedby': string }) => ReactNode }) {
  const id = useId()
  return (
    <div className={`field${wide ? ' wide' : ''}${error ? ' bad' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': `${id}-note` })}
      <div id={`${id}-note`} aria-live="polite">
        <AnimatePresence initial={false} mode="wait">
          {(error || hint) && (
            <motion.p key={error ?? hint} className={error ? 'note error' : 'note'} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
              {error ?? hint}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

type TextProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: string
  wide?: boolean
  inputRef?: Ref<HTMLInputElement>
  /** 放在输入框里右侧的按钮 */
  action?: ReactNode
}
export function Text({ label, value, onChange, error, hint, wide, inputRef, action, ...rest }: TextProps) {
  return (
    <Field label={label} error={error} hint={hint} wide={wide}>
      {(p) => {
        const input = <input {...rest} {...p} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />
        return action ? <div className="with-action">{input}{action}</div> : input
      }}
    </Field>
  )
}

/** 眼睛：睁开表示正在显示 */
export function Eye({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className="eye" aria-pressed={on} aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
        <motion.circle cx="12" cy="12" r="3" initial={false} animate={{ scale: on ? 1 : 0.6, opacity: on ? 1 : 0.6 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} />
        <motion.path d="M4 4l16 16" initial={false} animate={{ pathLength: on ? 0 : 1, opacity: on ? 0 : 1 }} transition={{ duration: 0.2 }} />
      </svg>
    </button>
  )
}

export function Pills<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const group = useId()
  return (
    <div className="pills" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? 'on' : ''}>
          <input type="radio" name={group} checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.value === value && <motion.span layoutId={group} className="pill-bg" transition={{ type: 'spring', stiffness: 480, damping: 34 }} />}
          <span className="pill-text">{o.label}</span>
        </label>
      ))}
    </div>
  )
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <svg viewBox="0 0 20 20" aria-hidden>
        <motion.path d="M4.5 10.5l3.6 3.6 7.4-8" initial={false} animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }} transition={{ duration: 0.22 }} />
      </svg>
      <span>{children}</span>
    </label>
  )
}

const HOLD = 900
/** 按住才算确认，避免误点真实付款。键盘按住空格或回车同样有效。 */
export function HoldButton({ children, onDone, disabled }: { children: ReactNode; onDone: () => void; disabled?: boolean }) {
  const [held, setHeld] = useState(false)
  const timer = useRef<number>(0)
  const byKey = useRef(false)
  const down = () => {
    if (disabled || timer.current) return
    setHeld(true)
    timer.current = window.setTimeout(() => {
      timer.current = 0
      setHeld(false)
      onDone()
    }, HOLD)
  }
  const up = () => {
    window.clearTimeout(timer.current)
    timer.current = 0
    setHeld(false)
  }
  const isKey = (e: KeyboardEvent) => e.key === ' ' || e.key === 'Enter'
  return (
    <motion.button
      type="button"
      className="btn main hold"
      disabled={disabled}
      animate={{ scale: held ? 0.97 : 1 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        byKey.current = false
        down()
      }}
      onPointerUp={up}
      onPointerLeave={up}
      onKeyDown={(e) => {
        if (!isKey(e)) return
        e.preventDefault()
        if (e.repeat) return
        byKey.current = true
        down()
      }}
      onKeyUp={(e) => isKey(e) && up()}
      onBlur={() => byKey.current && up()}
    >
      <motion.span className="hold-fill" initial={false} animate={{ scaleX: held ? 1 : 0 }} transition={held ? { duration: HOLD / 1000, ease: 'linear' } : { duration: 0.2 }} />
      <span className="hold-text">{children}</span>
    </motion.button>
  )
}
