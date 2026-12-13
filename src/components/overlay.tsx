import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Icon } from './Icon'

export interface MenuItem {
  label?: string
  icon?: string
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  separator?: boolean
  onSelect?: () => void
}

interface DialogSpec {
  kind: 'confirm' | 'prompt'
  title: string
  message?: string
  confirmLabel?: string
  danger?: boolean
  defaultValue?: string
  placeholder?: string
  password?: boolean
  resolve: (value: string | boolean | null) => void
}

interface ToastSpec {
  id: number
  message: string
  actionLabel?: string
  onAction?: () => void
}

interface OverlayState {
  menu: { x: number; y: number; items: MenuItem[]; sheet: boolean } | null
  dialog: DialogSpec | null
  toasts: ToastSpec[]
  lightbox: string | null
}

const useOverlay = create<OverlayState>()(() => ({ menu: null, dialog: null, toasts: [], lightbox: null }))

const isNarrow = () => window.matchMedia('(max-width: 700px)').matches

export function showMenu(pos: { x: number; y: number }, items: MenuItem[]) {
  useOverlay.setState({ menu: { ...pos, items, sheet: isNarrow() } })
}

export function closeMenu() {
  useOverlay.setState({ menu: null })
}

export function confirmDialog(opts: { title: string; message?: string; confirmLabel?: string; danger?: boolean }) {
  return new Promise<boolean>((resolve) =>
    useOverlay.setState({ dialog: { kind: 'confirm', ...opts, resolve: (v) => resolve(v === true) } }),
  )
}

export function promptDialog(opts: {
  title: string
  message?: string
  confirmLabel?: string
  defaultValue?: string
  placeholder?: string
  password?: boolean
}) {
  return new Promise<string | null>((resolve) =>
    useOverlay.setState({
      dialog: { kind: 'prompt', ...opts, resolve: (v) => resolve(typeof v === 'string' ? v : null) },
    }),
  )
}

let toastId = 0
export function toast(message: string, action?: { label: string; onAction: () => void }) {
  const id = ++toastId
  useOverlay.setState((s) => ({
    toasts: [...s.toasts, { id, message, actionLabel: action?.label, onAction: action?.onAction }],
  }))
  setTimeout(() => useOverlay.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), action ? 6000 : 2600)
}

export function openLightbox(src: string) {
  useOverlay.setState({ lightbox: src })
}

function ContextMenu() {
  const menu = useOverlay((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!menu || menu.sheet || !ref.current) return setPos(null)
    const r = ref.current.getBoundingClientRect()
    const left = Math.min(menu.x, window.innerWidth - r.width - 8)
    const top = menu.y + r.height > window.innerHeight - 8 ? Math.max(8, menu.y - r.height) : menu.y
    setPos({ left: Math.max(8, left), top })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu])

  if (!menu) return null
  const items = menu.items.filter((it, i, arr) => !(it.separator && (i === 0 || arr[i - 1]?.separator || i === arr.length - 1)))
  return (
    <div className="overlay-backdrop menu-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeMenu()} onContextMenu={(e) => { e.preventDefault(); closeMenu() }}>
      <div
        ref={ref}
        className={menu.sheet ? 'menu action-sheet' : 'menu'}
        style={menu.sheet ? undefined : { left: pos?.left ?? menu.x, top: pos?.top ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
        role="menu"
      >
        {items.map((it, i) =>
          it.separator ? (
            <div key={i} className="menu-sep" />
          ) : (
            <button
              key={i}
              role="menuitem"
              className={`menu-item${it.danger ? ' danger' : ''}`}
              disabled={it.disabled}
              onClick={() => {
                closeMenu()
                it.onSelect?.()
              }}
            >
              <span className="menu-icon">{it.checked ? <Icon name="check" size={15} /> : it.icon ? <Icon name={it.icon} size={15} /> : null}</span>
              <span className="menu-label">{it.label}</span>
              {it.shortcut && <span className="menu-shortcut">{it.shortcut}</span>}
            </button>
          ),
        )}
        {menu.sheet && (
          <button className="menu-item sheet-cancel" onClick={closeMenu}>
            취소
          </button>
        )}
      </div>
    </div>
  )
}

function Dialog() {
  const dialog = useOverlay((s) => s.dialog)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (dialog) {
      setValue(dialog.defaultValue ?? '')
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 30)
    }
  }, [dialog])

  if (!dialog) return null
  const close = (v: string | boolean | null) => {
    useOverlay.setState({ dialog: null })
    dialog.resolve(v)
  }
  const submit = () => close(dialog.kind === 'prompt' ? value : true)
  return (
    <div className="overlay-backdrop dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close(null)}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        onKeyDown={(e) => e.key === 'Escape' && close(null)}
      >
        <h2>{dialog.title}</h2>
        {dialog.message && <p>{dialog.message}</p>}
        {dialog.kind === 'prompt' && (
          <input
            ref={inputRef}
            type={dialog.password ? 'password' : 'text'}
            value={value}
            placeholder={dialog.placeholder}
            onChange={(e) => setValue(e.target.value)}
            autoComplete={dialog.password ? 'current-password' : 'off'}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => close(null)}>
            취소
          </button>
          <button type="submit" className={`btn primary${dialog.danger ? ' danger' : ''}`} autoFocus={dialog.kind === 'confirm'}>
            {dialog.confirmLabel ?? '확인'}
          </button>
        </div>
      </form>
    </div>
  )
}

function Toasts() {
  const toasts = useOverlay((s) => s.toasts)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.message}</span>
          {t.actionLabel && (
            <button
              onClick={() => {
                t.onAction?.()
                useOverlay.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }))
              }}
            >
              {t.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

function Lightbox() {
  const src = useOverlay((s) => s.lightbox)
  if (!src) return null
  return (
    <div className="overlay-backdrop lightbox" onClick={() => useOverlay.setState({ lightbox: null })}>
      <img src={src} alt="" />
    </div>
  )
}

export function OverlayRoot() {
  return (
    <>
      <ContextMenu />
      <Dialog />
      <Toasts />
      <Lightbox />
    </>
  )
}
