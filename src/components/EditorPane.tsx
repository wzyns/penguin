import { EditorSelection, type EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { undo, redo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeNote, ensureLockKey, newNote, restore, deleteForever } from '../actions'
import type { Note } from '../db/db'
import { readNoteText, saveNoteText } from '../db/repo'
import {
  cycleHeading,
  insertCodeBlock,
  insertLink,
  insertSeparator,
  insertTag,
  insertWikiLink,
  setHeading,
  smartShiftTab,
  smartTab,
  toggleInline,
  toggleLineKind,
} from '../editor/commands'
import { bridge } from '../editor/bridge'
import { refreshPreview } from '../editor/livePreview'
import { createEditorState, reconfigureEditor, setSearchTerms, type EditorConfig } from '../editor/setup'
import { extractHeadings } from '../lib/analyze'
import { useData } from '../store/data'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { useVisibleNotes } from '../store/visible'
import { modKey, useMediaQuery } from './hooks'
import { Icon } from './Icon'
import { multiMenuItems, showNoteMenu } from './noteMenu'
import { showMenu, toast, type MenuItem } from './overlay'

const SAVE_DELAY = 350

/** 노트별 편집 상태(실행 취소 기록 포함)를 세션 동안 보관합니다. */
const stateCache = new Map<string, EditorState>()

type Cmd = (view: EditorView) => boolean

function formatMenu(run: (cmd: Cmd) => void, attach: () => void): MenuItem[] {
  return [
    { label: '제목 1', icon: 'heading', shortcut: `${modKey}1`, onSelect: () => run(setHeading(1)) },
    { label: '제목 2', icon: 'heading', shortcut: `${modKey}2`, onSelect: () => run(setHeading(2)) },
    { label: '제목 3', icon: 'heading', shortcut: `${modKey}3`, onSelect: () => run(setHeading(3)) },
    { separator: true },
    { label: '굵게', icon: 'bold', shortcut: `${modKey}B`, onSelect: () => run(toggleInline('**')) },
    { label: '기울임', icon: 'italic', shortcut: `${modKey}I`, onSelect: () => run(toggleInline('*')) },
    { label: '밑줄', icon: 'underline', shortcut: `${modKey}U`, onSelect: () => run(toggleInline('~')) },
    { label: '취소선', icon: 'strike', shortcut: `⇧${modKey}E`, onSelect: () => run(toggleInline('~~')) },
    { label: '하이라이트', icon: 'highlight', shortcut: `⇧${modKey}H`, onSelect: () => run(toggleInline('==')) },
    { label: '인라인 코드', icon: 'code', shortcut: `⇧${modKey}C`, onSelect: () => run(toggleInline('`')) },
    { separator: true },
    { label: '글머리 기호 목록', icon: 'list', shortcut: `${modKey}L`, onSelect: () => run(toggleLineKind('bullet')) },
    { label: '번호 목록', icon: 'orderedList', shortcut: `⇧${modKey}L`, onSelect: () => run(toggleLineKind('ordered')) },
    { label: '할 일', icon: 'checkbox', shortcut: `${modKey}T`, onSelect: () => run(toggleLineKind('todo')) },
    { label: '인용', icon: 'quote', shortcut: `${modKey}'`, onSelect: () => run(toggleLineKind('quote')) },
    { label: '코드 블록', icon: 'codeBlock', shortcut: `⌥${modKey}C`, onSelect: () => run(insertCodeBlock) },
    { label: '구분선', icon: 'separator', shortcut: `⇧${modKey}↩`, onSelect: () => run(insertSeparator) },
    { separator: true },
    { label: '링크', icon: 'link', shortcut: `${modKey}K`, onSelect: () => run(insertLink) },
    { label: '노트 링크', icon: 'wikilink', onSelect: () => run(insertWikiLink) },
    { label: '태그', icon: 'hash', onSelect: () => run(insertTag) },
    { label: '이미지·파일 첨부…', icon: 'attach', onSelect: attach },
  ]
}

function KeyboardToolbar({ run, attach }: { run: (cmd: Cmd) => void; attach: () => void }) {
  const buttons: { icon: string; label: string; cmd?: Cmd; action?: () => void }[] = [
    { icon: 'heading', label: '제목', cmd: cycleHeading },
    { icon: 'checkbox', label: '할 일', cmd: toggleLineKind('todo') },
    { icon: 'list', label: '목록', cmd: toggleLineKind('bullet') },
    { icon: 'bold', label: '굵게', cmd: toggleInline('**') },
    { icon: 'italic', label: '기울임', cmd: toggleInline('*') },
    { icon: 'highlight', label: '하이라이트', cmd: toggleInline('==') },
    { icon: 'hash', label: '태그', cmd: insertTag },
    { icon: 'wikilink', label: '노트 링크', cmd: insertWikiLink },
    { icon: 'indent', label: '들여쓰기', cmd: smartTab },
    { icon: 'outdent', label: '내어쓰기', cmd: smartShiftTab },
    { icon: 'attach', label: '첨부', action: attach },
    { icon: 'undo', label: '실행 취소', cmd: undo },
    { icon: 'redo', label: '다시 실행', cmd: redo },
    {
      icon: 'format',
      label: '서식',
      action: () => {
        const r = document.querySelector('.kb-toolbar')?.getBoundingClientRect()
        showMenu({ x: 0, y: r?.top ?? 0 }, formatMenu(run, attach))
      },
    },
  ]
  return (
    <div className="kb-toolbar" role="toolbar" aria-label="서식 도구">
      <div className="kb-toolbar-scroll">
        {buttons.map((b) => (
          <button
            key={b.label}
            className="kb-btn"
            aria-label={b.label}
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (b.cmd ? run(b.cmd) : b.action?.())}
          >
            <Icon name={b.icon} size={20} />
          </button>
        ))}
      </div>
      <button
        className="kb-btn kb-done"
        aria-label="키보드 닫기"
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
      >
        <Icon name="keyboardHide" size={20} />
      </button>
    </div>
  )
}

function MultiSelectView({ ids }: { ids: string[] }) {
  const { byId } = useData()
  const notes = ids.map((id) => byId.get(id)).filter((n): n is Note => !!n)
  return (
    <div className="editor-placeholder">
      <div className="multi-count">노트 {notes.length}개 선택됨</div>
      <div className="multi-actions">
        {multiMenuItems(ids, notes)
          .filter((i) => !i.separator)
          .map((item) => (
            <button key={item.label} className={`btn${item.danger ? ' danger' : ''}`} onClick={item.onSelect}>
              {item.icon && <Icon name={item.icon} size={15} />} {item.label}
            </button>
          ))}
      </div>
      <button className="btn subtle" onClick={() => useUI.getState().setMultiSelect([])}>
        선택 해제
      </button>
    </div>
  )
}

export function EditorPane() {
  const { byId } = useData()
  const selectedId = useUI((s) => s.selectedId)
  const multiSelect = useUI((s) => s.multiSelect)
  const lockKey = useUI((s) => s.lockKey)
  const jump = useUI((s) => s.jump)
  const focusToken = useUI((s) => s.editorFocusToken)
  const infoOpen = useUI((s) => s.infoOpen)
  const { terms } = useVisibleNotes()
  const hideMarkdown = useSettings((s) => s.hideMarkdown)
  const spellcheck = useSettings((s) => s.spellcheck)
  const autoCloseMarkup = useSettings((s) => s.autoCloseMarkup)
  const coarse = useMediaQuery('(pointer: coarse)')

  const note = selectedId ? byId.get(selectedId) : undefined
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const currentId = useRef<string | null>(null)
  const lastSaved = useRef<string>('')
  const saveTimer = useRef<number | null>(null)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  const locked = !!note?.locked && !lockKey
  const readOnly = !!note?.trashed
  const cfg: EditorConfig = { hideMarkdown, spellcheck, autoCloseMarkup, readOnly }
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg

  const flush = () => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    const view = viewRef.current
    const id = currentId.current
    if (!view || !id) return
    const text = view.state.doc.toString()
    if (text === lastSaved.current) return
    lastSaved.current = text
    saveNoteText(id, text, useUI.getState().lockKey).catch((e) => toast(`저장하지 못했습니다: ${(e as Error).message}`))
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  // 편집기 생성
  useLayoutEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: createEditorState('', cfgRef.current),
      dispatchTransactions(trs, v) {
        v.update(trs)
        if (trs.some((tr) => tr.docChanged) && currentId.current) {
          if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
          saveTimer.current = window.setTimeout(() => flushRef.current(), SAVE_DELAY)
        }
      },
    })
    viewRef.current = view
    const onFocus = () => setFocused(true)
    const onBlur = () => setFocused(false)
    const onScroll = () => setScrolled(view.scrollDOM.scrollTop > 4)
    view.contentDOM.addEventListener('focus', onFocus)
    view.contentDOM.addEventListener('blur', onBlur)
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    const onHide = () => document.visibilityState === 'hidden' && flushRef.current()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', () => flushRef.current())
    // 글꼴 파일이 늦게 도착하면 줄 높이가 바뀌므로 다시 잽니다.
    const onFonts = () => view.requestMeasure()
    document.fonts?.addEventListener('loadingdone', onFonts)
    return () => {
      flushRef.current()
      document.removeEventListener('visibilitychange', onHide)
      document.fonts?.removeEventListener('loadingdone', onFonts)
      view.destroy()
      viewRef.current = null
    }
  }, [])

  // 노트 전환
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (currentId.current && currentId.current !== selectedId) {
      flush()
      stateCache.set(currentId.current, view.state)
    }
    if (!note || locked) {
      if (currentId.current) view.setState(createEditorState('', cfgRef.current))
      currentId.current = null
      setLoadedId(null)
      return
    }
    if (currentId.current === note.id && loadedId === note.id) return
    let alive = true
    readNoteText(note, lockKey)
      .then((text) => {
        if (!alive) return
        const cached = stateCache.get(note.id)
        const state = cached && cached.doc.toString() === text ? cached : createEditorState(text, cfgRef.current)
        view.setState(state)
        reconfigureEditor(view, cfgRef.current)
        view.dispatch({ effects: setSearchTerms.of(terms) })
        currentId.current = note.id
        lastSaved.current = text
        setLoadedId(note.id)
        setScrolled(false)
        if (!cached) {
          view.scrollDOM.scrollTop = 0
          scrollToFirstTerm(view, terms)
        }
      })
      .catch(() => toast('노트를 열지 못했습니다.'))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, locked, lockKey])

  // 다른 곳(태그 이름 바꾸기, 복원 등)에서 본문이 바뀐 경우 편집기에 반영합니다.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !note || note.locked || loadedId !== note.id || currentId.current !== note.id) return
    const doc = view.state.doc.toString()
    if (note.text === doc || note.text === lastSaved.current) return
    if (saveTimer.current !== null) return // 아직 저장하지 않은 입력이 있으면 그대로 둡니다.
    lastSaved.current = note.text
    const sel = view.state.selection.main
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: note.text },
      selection: EditorSelection.cursor(Math.min(sel.head, note.text.length)),
      userEvent: 'external',
    })
  }, [note?.text, note?.locked, loadedId, note])

  // 다시 잠그면 복호화된 편집 상태를 메모리에서 지웁니다.
  useEffect(() => {
    if (lockKey) return
    for (const id of [...stateCache.keys()]) if (byId.get(id)?.locked) stateCache.delete(id)
  }, [lockKey, byId])

  // 설정 반영
  useEffect(() => {
    if (viewRef.current) reconfigureEditor(viewRef.current, cfg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideMarkdown, spellcheck, autoCloseMarkup, readOnly])

  // 검색어 강조
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setSearchTerms.of(terms) })
  }, [terms])

  // 포커스 요청
  useEffect(() => {
    if (!focusToken) return
    const t = setTimeout(() => viewRef.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [focusToken, loadedId])

  // 소제목·위치로 이동
  useEffect(() => {
    const view = viewRef.current
    if (!view || !jump || jump.noteId !== loadedId) return
    let pos = jump.pos
    if (jump.heading) {
      const h = extractHeadings(view.state.doc.toString()).find(
        (x) => x.text.toLocaleLowerCase() === jump.heading!.toLocaleLowerCase(),
      )
      if (h) pos = h.from
    }
    if (pos !== undefined) {
      const at = Math.min(pos, view.state.doc.length)
      view.dispatch({
        selection: EditorSelection.cursor(at),
        effects: EditorView.scrollIntoView(at, { y: jump.heading ? 'start' : 'nearest', yMargin: 40 }),
      })
    }
    useUI.getState().setJump(null)
  }, [jump, loadedId])

  // 첨부 이미지가 로드된 뒤 다시 그립니다.
  useEffect(() => {
    viewRef.current?.dispatch({ effects: refreshPreview.of(null) })
  }, [note?.images.length])

  const run = (cmd: Cmd) => {
    const view = viewRef.current
    if (!view || readOnly) return
    cmd(view)
    view.focus()
  }

  const attach = () => fileRef.current?.click()
  const onFiles = async (files: FileList | null) => {
    const view = viewRef.current
    if (!files?.length || !view) return
    const snippets = await bridge.saveFiles([...files])
    const at = view.state.selection.main.head
    const insert = (view.state.doc.lineAt(at).text.trim() ? '\n' : '') + snippets.join('\n') + '\n'
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true })
    if (fileRef.current) fileRef.current.value = ''
  }

  const showEditor = !!note && !locked && multiSelect.length < 2

  return (
    <section className={`editor-pane${infoOpen ? ' info-open' : ''}`} aria-label="편집기">
      <div className={`pane-header editor-header${scrolled ? ' scrolled' : ''}`}>
        <button
          className="icon-btn mobile-only"
          aria-label="노트 목록"
          onClick={() => {
            flush()
            ;(document.activeElement as HTMLElement | null)?.blur()
            closeNote()
            useUI.getState().setMobilePane('list')
          }}
        >
          <Icon name="back" />
        </button>
        <button
          className="icon-btn desktop-only"
          title="노트 목록 보기 (⌃2)"
          onClick={() => {
            const ui = useUI.getState()
            ui.setLayout(ui.layout === 1 ? 2 : 1)
          }}
        >
          <Icon name="focus" />
        </button>
        <div className="editor-header-title">{scrolled && note ? note.title : ''}</div>
        {showEditor && !readOnly && (
          <button
            className="icon-btn"
            title="서식"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => showMenu({ x: e.clientX - 200, y: e.clientY + 12 }, formatMenu(run, attach))}
          >
            <Icon name="format" />
          </button>
        )}
        {showEditor && (
          <button className="icon-btn desktop-only" title={`찾기 (${modKey}F)`} onClick={() => viewRef.current && openSearchPanel(viewRef.current)}>
            <Icon name="search" />
          </button>
        )}
        {note && multiSelect.length < 2 && (
          <>
            <button
              className={`icon-btn${infoOpen ? ' active' : ''}`}
              title={`노트 정보 (⇧${modKey}I)`}
              onClick={() => useUI.getState().toggleInfo()}
            >
              <Icon name="info" />
            </button>
            <button className="icon-btn" title="더 보기" onClick={(e) => showNoteMenu({ x: e.clientX - 220, y: e.clientY + 12 }, note)}>
              <Icon name="more" />
            </button>
          </>
        )}
      </div>

      {note?.trashed && multiSelect.length < 2 && (
        <div className="editor-banner">
          휴지통에 있는 노트입니다.
          <button className="btn small" onClick={() => void restore([note.id])}>
            복원
          </button>
          <button className="btn small danger" onClick={() => void deleteForever([note.id])}>
            영구 삭제
          </button>
        </div>
      )}

      <div className="editor-host" ref={hostRef} style={{ display: showEditor ? undefined : 'none' }} />

      {multiSelect.length > 1 && <MultiSelectView ids={multiSelect} />}

      {!showEditor && multiSelect.length < 2 && (
        <div className="editor-placeholder">
          {locked ? (
            <>
              <Icon name="locked" size={40} />
              <div className="placeholder-title">잠긴 노트</div>
              <button className="btn primary" onClick={() => void ensureLockKey()}>
                잠금 해제
              </button>
            </>
          ) : (
            <>
              <div className="placeholder-title">선택한 노트가 없습니다</div>
              <button className="btn" onClick={() => void newNote()}>
                새 노트 ({modKey}N)
              </button>
            </>
          )}
        </div>
      )}

      {showEditor && !readOnly && coarse && focused && <KeyboardToolbar run={run} attach={attach} />}
      <input ref={fileRef} type="file" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
    </section>
  )
}

function scrollToFirstTerm(view: EditorView, terms: string[]) {
  if (!terms.length) return
  const text = view.state.doc.toString().toLocaleLowerCase()
  let best = -1
  for (const t of terms) {
    const i = text.indexOf(t)
    if (i >= 0 && (best < 0 || i < best)) best = i
  }
  if (best > 0) view.dispatch({ effects: EditorView.scrollIntoView(best, { y: 'center' }) })
}
