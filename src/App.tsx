import { useEffect, useRef } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { closeNote, duplicate, newNote, openNote, openTag, pin, trash } from './actions'
import { EditorPane } from './components/EditorPane'
import { isMac, useMediaQuery, usePreventStraySelection } from './components/hooks'
import { InfoPanel } from './components/InfoPanel'
import { exportNoteAs } from './components/noteMenu'
import { NoteList } from './components/NoteList'
import { OverlayRoot, openLightbox, toast } from './components/overlay'
import { SettingsDialog } from './components/Settings'
import { Sidebar } from './components/Sidebar'
import { db } from './db/db'
import { addAttachment, attachmentMarkdown, attachmentUrl } from './db/repo'
import { bridge } from './editor/bridge'
import { saveFile } from './lib/files'
import { resolveWikiTarget, useData } from './store/data'
import { fontStack, loadFont } from './lib/fonts'
import { useSettings } from './store/settings'
import { useUI, type Layout } from './store/ui'
import { themeById } from './styles/themes'
import { seedWelcomeNotes } from './welcome'

function useTheme() {
  const s = useSettings()
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  const dark = s.themeMode === 'dark' || (s.themeMode === 'system' && prefersDark)
  const theme = themeById(dark ? s.darkTheme : s.lightTheme)

  useEffect(() => {
    const root = document.documentElement
    for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v)
    root.style.colorScheme = theme.dark ? 'dark' : 'light'
    root.dataset.theme = theme.id
    root.dataset.dark = String(theme.dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.vars['--list-bg'])
  }, [theme])

  useEffect(() => {
    void loadFont(s.font)
  }, [s.font])

  useEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--editor-font', fontStack(s.font))
    root.setProperty('--editor-size', `${s.fontSize}px`)
    root.setProperty('--editor-lh', String(s.lineHeight))
    root.setProperty('--editor-width', s.lineWidth >= 80 ? 'none' : `${s.lineWidth}em`)
    root.setProperty('--para-space', `${s.paragraphSpacing}em`)
    root.setProperty('--sidebar-w', `${s.sidebarWidth}px`)
    root.setProperty('--list-w', `${s.listWidth}px`)
  }, [s.font, s.fontSize, s.lineHeight, s.lineWidth, s.paragraphSpacing, s.sidebarWidth, s.listWidth])
}

/** iOS에서 키보드가 올라오면 보이는 영역만큼 앱 높이를 줄입니다. */
function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      if (Math.abs(vv.scale - 1) > 0.01) return
      document.documentElement.style.setProperty('--app-height', `${Math.round(vv.height)}px`)
      if (vv.offsetTop > 0) window.scrollTo(0, 0)
    }
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    update()
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
}

function useBridge() {
  const data = useData()
  const dataRef = useRef(data)
  dataRef.current = data

  useEffect(() => {
    bridge.openTag = (path) => openTag(path)
    bridge.openWikiLink = async (target) => {
      const hit = resolveWikiTarget(dataRef.current, target)
      if (hit) {
        openNote(hit.note.id, hit.heading ? { heading: hit.heading } : undefined)
        return
      }
      await newNote({ text: `# ${target}\n` })
      toast(`'${target}' 노트를 만들었습니다.`)
    }
    bridge.openImage = (src) => openLightbox(src)
    bridge.openAttachment = async (id) => {
      const att = await db.attachments.get(id)
      if (!att) return toast('첨부 파일을 찾을 수 없습니다.')
      if (/^(image|application\/pdf|text|video|audio)/.test(att.type)) {
        const url = await attachmentUrl(id)
        if (url) window.open(url, '_blank', 'noopener')
      } else {
        await saveFile(att.blob, att.name)
      }
    }
    bridge.saveFiles = async (files) => {
      const noteId = useUI.getState().selectedId
      if (!noteId) return []
      const out: string[] = []
      for (const f of files) out.push(attachmentMarkdown(await addAttachment(noteId, f)))
      return out
    }
  }, [])
}

function useRouting() {
  const { loaded, byId } = useData()
  const handled = useRef(false)
  useEffect(() => {
    if (!loaded) return
    const apply = () => {
      const m = /^#\/note\/([\w-]+)/.exec(location.hash)
      if (m && byId.has(m[1]) && useUI.getState().selectedId !== m[1]) openNote(m[1])
    }
    if (!handled.current) {
      handled.current = true
      apply()
    }
    window.addEventListener('hashchange', apply)
    return () => window.removeEventListener('hashchange', apply)
  }, [loaded, byId])
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey
      const ui = useUI.getState()
      const key = e.key.toLowerCase()
      // ⌃1·⌃2·⌃3 (Mac) / Ctrl+Alt+1~3: 레이아웃
      const layoutMod = isMac ? e.ctrlKey && !e.metaKey && !e.altKey : e.ctrlKey && e.altKey
      if (layoutMod && /^Digit[123]$/.test(e.code)) {
        e.preventDefault()
        ui.setLayout(Number(e.code.slice(5)) as Layout)
        return
      }
      if (!mod) {
        if (e.key === 'Escape' && ui.infoOpen && !document.querySelector('.overlay-backdrop')) ui.toggleInfo(false)
        return
      }
      if (key === 'n' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        void newNote()
      } else if (key === 'f' && (e.altKey || e.shiftKey) || e.code === 'KeyF' && e.altKey) {
        e.preventDefault()
        if (ui.layout === 1) ui.setLayout(2)
        ui.setMobilePane('list')
        ui.focusSearch()
      } else if (key === 'p' && !e.shiftKey && !e.altKey) {
        // ⌘P: 앱 화면 대신 노트만 문서로 인쇄합니다.
        e.preventDefault()
        const note = ui.selectedId ? useDataSnapshot.byId?.get(ui.selectedId) : undefined
        if (note) void exportNoteAs(note, 'pdf')
      } else if (key === ',') {
        e.preventDefault()
        ui.openSettings()
      } else if (e.shiftKey && e.code === 'KeyI') {
        e.preventDefault()
        ui.toggleInfo()
      } else if (e.shiftKey && e.code === 'KeyP' && ui.selectedId) {
        e.preventDefault()
        const note = useDataSnapshot.byId?.get(ui.selectedId)
        if (note) void pin([note.id], !note.pinned)
      } else if (e.shiftKey && e.code === 'KeyD' && ui.selectedId) {
        e.preventDefault()
        void duplicate(ui.selectedId)
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && ui.selectedId && !isEditing()) {
        e.preventDefault()
        void trash(ui.multiSelect.length ? ui.multiSelect : [ui.selectedId])
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

const isEditing = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
}

/** 단축키 처리기에서 최신 노트 데이터를 읽기 위한 스냅숏입니다. */
const useDataSnapshot: { byId?: Map<string, import('./db/db').Note> } = {}

/** 스와이프 뒤로 가기를 시작하지 않을 영역입니다. (가로 스크롤, 입력 칸, 메뉴·시트 등) */
const SWIPE_IGNORE =
  '.kb-toolbar, .swipe-actions, .swipe-content.open, input, textarea, select, .cm-panels, .cm-tooltip, .menu, .dialog, .settings, .info-panel'

function useSwipeBack() {
  useEffect(() => {
    /**
     * iOS 내비게이션처럼 화면 어디서든 오른쪽으로 밀면 손가락을 따라 이전 화면으로 돌아갑니다.
     * 끌고 있는 동안에는 CSS 전환을 끄고 직접 위치를 정하며, 손을 떼면 속도와 거리로 완료 여부를 정합니다.
     * 길게 누른 뒤 끄는 동작(글자 선택)과 왼쪽 스와이프(목록 행 동작)는 건드리지 않습니다.
     */
    type Drag = {
      startX: number
      startY: number
      startT: number
      lastX: number
      lastT: number
      v: number
      active: boolean
      pane: 'editor' | 'list'
      top: HTMLElement
      under: HTMLElement
      width: number
    }
    let drag: Drag | null = null
    const app = () => document.querySelector<HTMLElement>('.app')

    const onStart = (e: TouchEvent) => {
      drag = null
      if (e.touches.length !== 1 || !matchMedia('(max-width: 700px)').matches) return
      const t = e.touches[0]
      if ((e.target as Element | null)?.closest?.(SWIPE_IGNORE)) return
      const pane = useUI.getState().mobilePane
      if (pane === 'sidebar' || document.querySelector('.overlay-backdrop, .info-sheet-backdrop')) return
      const root = app()
      const top = root?.querySelector<HTMLElement>(pane === 'editor' ? '.editor-pane' : '.note-list')
      const under = root?.querySelector<HTMLElement>(pane === 'editor' ? '.note-list' : '.sidebar')
      if (!root || !top || !under) return
      drag = {
        startX: t.clientX,
        startY: t.clientY,
        startT: e.timeStamp,
        lastX: t.clientX,
        lastT: e.timeStamp,
        v: 0,
        active: false,
        pane,
        top,
        under,
        width: root.clientWidth,
      }
    }

    const onMove = (e: TouchEvent) => {
      const d = drag
      if (!d) return
      const t = e.touches[0]
      const dx = t.clientX - d.startX
      const dy = t.clientY - d.startY
      if (!d.active) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        // 가로로 확실히 오른쪽이고, 누르자마자 민 경우에만 뒤로 가기로 봅니다.
        const horizontal = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.3
        const quick = e.timeStamp - d.startT < 350
        const selecting = !(window.getSelection()?.isCollapsed ?? true) && d.pane === 'editor'
        if (!horizontal || !quick || selecting) {
          drag = null
          return
        }
        d.active = true
        app()?.classList.add('swiping')
        if (d.pane === 'editor') (document.activeElement as HTMLElement | null)?.blur()
      }
      e.preventDefault()
      const x = Math.max(0, dx)
      const p = Math.min(1, x / d.width)
      d.top.style.transform = `translateX(${x}px)`
      d.under.style.transform = `translateX(${-28 * (1 - p)}%)`
      d.under.style.setProperty('--dim', String(0.12 * (1 - p)))
      d.v = (t.clientX - d.lastX) / Math.max(1, e.timeStamp - d.lastT)
      d.lastX = t.clientX
      d.lastT = e.timeStamp
    }

    const onEnd = () => {
      const d = drag
      drag = null
      if (!d?.active) return
      const root = app()
      root?.classList.remove('swiping')
      const x = d.lastX - d.startX
      const complete = x > d.width * 0.4 || (d.v > 0.35 && x > 20)
      if (complete) {
        // 클래스를 먼저 바꾼 뒤 인라인 위치를 지우면, 지금 위치에서 새 위치로 전환 애니메이션이 이어집니다.
        const next = d.pane === 'editor' ? 'pane-list' : 'pane-sidebar'
        root?.classList.remove('pane-editor', 'pane-list', 'pane-sidebar')
        root?.classList.add(next)
      }
      d.top.style.transform = ''
      d.under.style.transform = ''
      d.under.style.removeProperty('--dim')
      if (!complete) return
      if (d.pane === 'editor') {
        closeNote()
        useUI.getState().setMobilePane('list')
      } else {
        useUI.getState().setMobilePane('sidebar')
      }
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd, { passive: true })
    window.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [])
}

function Resizer({ which }: { which: 'sidebar' | 'list' }) {
  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      onPointerDown={(e) => {
        e.preventDefault()
        const startX = e.clientX
        const s = useSettings.getState()
        const startW = which === 'sidebar' ? s.sidebarWidth : s.listWidth
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const move = (ev: PointerEvent) => {
          const w = Math.round(Math.max(160, Math.min(which === 'sidebar' ? 360 : 520, startW + ev.clientX - startX)))
          useSettings.getState().set(which === 'sidebar' ? { sidebarWidth: w } : { listWidth: w })
        }
        const up = () => {
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerup', up)
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', up)
      }}
    />
  )
}

function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => void reg.update(), 60 * 60 * 1000)
    },
  })
  useEffect(() => {
    if (needRefresh) toast('새 버전이 있습니다.', { label: '업데이트', onAction: () => void updateServiceWorker(true) })
  }, [needRefresh, updateServiceWorker])
  return null
}

export default function App() {
  const data = useData()
  useDataSnapshot.byId = data.byId
  const layout = useUI((s) => s.layout)
  const mobilePane = useUI((s) => s.mobilePane)
  const infoOpen = useUI((s) => s.infoOpen)
  const selectedId = useUI((s) => s.selectedId)

  useTheme()
  useVisualViewport()
  useBridge()
  useRouting()
  useShortcuts()
  useSwipeBack()
  usePreventStraySelection()

  useEffect(() => {
    if (data.loaded) void seedWelcomeNotes()
  }, [data.loaded])

  useEffect(() => {
    void navigator.storage?.persist?.()
  }, [])

  return (
    <div className={`app layout-${layout} pane-${mobilePane}${infoOpen && selectedId ? ' with-info' : ''}`}>
      <Sidebar />
      <Resizer which="sidebar" />
      <NoteList />
      <Resizer which="list" />
      <EditorPane />
      {infoOpen && selectedId && <InfoPanel />}
      <SettingsDialog />
      <OverlayRoot />
      <UpdatePrompt />
    </div>
  )
}
