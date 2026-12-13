import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { archive, deleteForever, emptyTrashAction, newNote, openNote, pin, restore, trash } from '../actions'
import type { Note } from '../db/db'
import { attachmentUrl } from '../db/repo'
import { ATTACHMENT_SCHEME } from '../lib/analyze'
import { formatListDate } from '../lib/dates'
import { sectionLabel } from '../lib/sections'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { useVisibleNotes } from '../store/visible'
import { modKey, useLongPress } from './hooks'
import { Icon } from './Icon'
import { showNoteMenu } from './noteMenu'
import { showMenu, type MenuItem } from './overlay'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length || !text) return <>{text}</>
  const re = new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi')
  const parts = text.split(re)
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p))}
    </>
  )
}

function Thumbnail({ src }: { src: string }) {
  const [url, setUrl] = useState<string | null>(src.startsWith(ATTACHMENT_SCHEME) ? null : src)
  useEffect(() => {
    if (!src.startsWith(ATTACHMENT_SCHEME)) return
    let alive = true
    attachmentUrl(src.slice(ATTACHMENT_SCHEME.length)).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [src])
  if (!url) return null
  return <img className="note-thumb" src={url} alt="" loading="lazy" />
}

const SWIPE_BUTTON_WIDTH = 72

/**
 * 목록 행을 왼쪽으로 밀면 고정·보관·휴지통 버튼이 나오고, 끝까지 밀면 바로 휴지통으로 옮깁니다.
 * 오른쪽으로 미는 동작은 화면 뒤로 가기에 양보합니다. (열린 행은 오른쪽으로 밀어 닫습니다.)
 */
function SwipeRow({ note, children }: { note: Note; children: ReactNode }) {
  const [dx, setDx] = useState(0)
  const [animating, setAnimating] = useState(false)
  const start = useRef<{ x: number; y: number; base: number; locked: 'h' | 'v' | 'back' | null } | null>(null)
  const width = useRef(320)

  const close = () => {
    setAnimating(true)
    setDx(0)
  }
  const buttons: { key: string; cls: string; icon: string; label: string; run: () => void }[] = note.trashed
    ? [
        { key: 'restore', cls: 'archive', icon: 'restore', label: '복원', run: () => void restore([note.id]) },
        { key: 'delete', cls: 'trash', icon: 'trash', label: '삭제', run: () => void deleteForever([note.id]) },
      ]
    : [
        { key: 'pin', cls: 'pin', icon: 'pin', label: note.pinned ? '고정 해제' : '고정', run: () => void pin([note.id], !note.pinned) },
        {
          key: 'archive',
          cls: 'archive',
          icon: 'archive',
          label: note.archived ? '꺼내기' : '보관',
          run: () => void archive([note.id], !note.archived),
        },
        { key: 'trash', cls: 'trash', icon: 'trash', label: '휴지통', run: () => void trash([note.id]) },
      ]
  const openWidth = buttons.length * SWIPE_BUTTON_WIDTH

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    start.current = { x: t.clientX, y: t.clientY, base: dx, locked: null }
    width.current = (e.currentTarget as HTMLElement).offsetWidth
    setAnimating(false)
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const s = start.current
    if (!s) return
    const t = e.touches[0]
    const mx = t.clientX - s.x
    const my = t.clientY - s.y
    if (!s.locked) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
      if (Math.abs(mx) <= Math.abs(my)) s.locked = 'v'
      else s.locked = mx > 0 && s.base === 0 ? 'back' : 'h'
    }
    if (s.locked !== 'h') return
    setDx(Math.max(-width.current, Math.min(0, s.base + mx)))
  }
  const onTouchEnd = () => {
    const s = start.current
    start.current = null
    if (!s || s.locked !== 'h') return
    setAnimating(true)
    const w = width.current
    if (!note.trashed && dx < -w * 0.6) {
      setDx(-w)
      setTimeout(() => void trash([note.id]), 160)
      return
    }
    setDx(dx < -openWidth / 2 ? -openWidth : 0)
  }

  return (
    <div className="swipe-wrap">
      <div className="swipe-actions right" style={{ opacity: dx < 0 ? 1 : 0 }} aria-hidden={dx >= 0}>
        {buttons.map((b) => (
          <button
            key={b.key}
            className={`swipe-btn ${b.cls}`}
            style={{ width: dx < -openWidth ? Math.round(-dx / buttons.length) : SWIPE_BUTTON_WIDTH }}
            onClick={() => {
              close()
              b.run()
            }}
          >
            <Icon name={b.icon} />
            {b.label}
          </button>
        ))}
      </div>
      <div
        className={`swipe-content${animating ? ' animating' : ''}${dx < 0 ? ' open' : ''}`}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onClickCapture={(e) => {
          if (dx !== 0) {
            e.stopPropagation()
            setAnimating(true)
            setDx(0)
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}

const NoteItem = memo(function NoteItem({
  note,
  selected,
  multi,
  terms,
  onClick,
}: {
  note: Note
  selected: boolean
  multi: boolean
  terms: string[]
  onClick: (e: React.MouseEvent, note: Note) => void
}) {
  const previewLines = useSettings((s) => s.previewLines)
  const showImages = useSettings((s) => s.showListImages)
  const dateField = useSettings((s) => s.listDate)
  const longPress = useLongPress((pos) => showNoteMenu(pos, note))
  const firstImage = showImages ? note.images[0] : undefined

  return (
    <SwipeRow note={note}>
      <div
        className={`note-item${selected ? ' selected' : ''}${multi ? ' multi' : ''}`}
        role="option"
        aria-selected={selected || multi}
        data-id={note.id}
        onClick={(e) => {
          if (longPress.consumeClick()) return
          onClick(e, note)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          showNoteMenu({ x: e.clientX, y: e.clientY }, note)
        }}
        {...longPress.handlers}
      >
        <div className="note-item-body">
          <div className="note-item-title">
            {note.pinned && <Icon name="pin" size={13} className="note-pin" />}
            {note.locked && <Icon name="locked" size={13} className="note-lock" />}
            <span className={note.title ? '' : 'untitled'}>
              <Highlighted text={note.title || '제목 없음'} terms={terms} />
            </span>
          </div>
          {previewLines > 0 && (
            <div className="note-item-preview" style={{ WebkitLineClamp: previewLines }}>
              {note.locked ? (
                <span className="muted">잠긴 노트</span>
              ) : (
                <Highlighted text={note.preview} terms={terms} />
              )}
            </div>
          )}
          <div className="note-item-meta">
            <span>{formatListDate(note[dateField])}</span>
            {note.todoOpen + note.todoDone > 0 && (
              <span className="note-todo-count">
                <Icon name="checkbox" size={12} /> {note.todoDone}/{note.todoOpen + note.todoDone}
              </span>
            )}
          </div>
        </div>
        {firstImage && !note.locked && <Thumbnail src={firstImage} />}
      </div>
    </SwipeRow>
  )
})

function sortMenu(): MenuItem[] {
  const s = useSettings.getState()
  return [
    { label: '수정한 날짜', checked: s.sortBy === 'updatedAt', onSelect: () => s.set({ sortBy: 'updatedAt' }) },
    { label: '만든 날짜', checked: s.sortBy === 'createdAt', onSelect: () => s.set({ sortBy: 'createdAt' }) },
    { label: '제목', checked: s.sortBy === 'title', onSelect: () => s.set({ sortBy: 'title' }) },
    { separator: true },
    { label: '내림차순', checked: s.sortDir === 'desc', onSelect: () => s.set({ sortDir: 'desc' }) },
    { label: '오름차순', checked: s.sortDir === 'asc', onSelect: () => s.set({ sortDir: 'asc' }) },
    { separator: true },
    { label: '고정한 노트를 위에', checked: s.pinnedOnTop, onSelect: () => s.set({ pinnedOnTop: !s.pinnedOnTop }) },
  ]
}

export function NoteList() {
  const { notes, terms, searching } = useVisibleNotes()
  const section = useUI((s) => s.section)
  const selectedId = useUI((s) => s.selectedId)
  const multiSelect = useUI((s) => s.multiSelect)
  const search = useUI((s) => s.search)
  const searchFocusToken = useUI((s) => s.searchFocusToken)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<string | null>(null)

  useEffect(() => {
    if (searchFocusToken) {
      searchRef.current?.focus()
      searchRef.current?.select()
    }
  }, [searchFocusToken])

  // 선택한 노트가 보이도록 스크롤합니다.
  useEffect(() => {
    if (!selectedId) return
    listRef.current?.querySelector(`[data-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  const onItemClick = (e: React.MouseEvent, note: Note) => {
    const ui = useUI.getState()
    if (e.metaKey || e.ctrlKey) {
      const base = ui.multiSelect.length ? ui.multiSelect : ui.selectedId ? [ui.selectedId] : []
      const next = base.includes(note.id) ? base.filter((id) => id !== note.id) : [...base, note.id]
      ui.setMultiSelect(next.length > 1 ? next : [])
      if (next.length === 1) openNote(next[0])
      anchorRef.current = note.id
      return
    }
    if (e.shiftKey && (anchorRef.current || ui.selectedId)) {
      const anchor = anchorRef.current ?? ui.selectedId!
      const a = notes.findIndex((n) => n.id === anchor)
      const b = notes.findIndex((n) => n.id === note.id)
      if (a >= 0 && b >= 0) {
        const ids = notes.slice(Math.min(a, b), Math.max(a, b) + 1).map((n) => n.id)
        ui.setMultiSelect(ids.length > 1 ? ids : [])
        return
      }
    }
    anchorRef.current = note.id
    openNote(note.id)
  }

  const onListKey = (e: React.KeyboardEvent) => {
    const idx = notes.findIndex((n) => n.id === selectedId)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = notes[Math.max(0, Math.min(notes.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (next) {
        useUI.getState().selectNote(next.id, { pane: false })
        openNote(next.id)
      }
    } else if (e.key === 'Enter' && selectedId) {
      e.preventDefault()
      useUI.getState().focusEditor()
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      const ids = multiSelect.length ? multiSelect : selectedId ? [selectedId] : []
      const nextNote = notes[idx + 1] ?? notes[idx - 1]
      void trash(ids).then(() => nextNote && !ids.includes(nextNote.id) && openNote(nextNote.id))
    }
  }

  const title = searching && search ? '검색 결과' : sectionLabel(section)
  const canCreate = section.kind !== 'trash'

  return (
    <section className="note-list" aria-label="노트 목록">
      <div className="pane-header list-header">
        <button
          className="icon-btn mobile-only"
          aria-label="사이드바"
          onClick={() => useUI.getState().setMobilePane('sidebar')}
        >
          <Icon name="back" />
        </button>
        <button
          className="icon-btn desktop-only"
          title="사이드바 보기 (⌃3)"
          onClick={() => {
            const ui = useUI.getState()
            ui.setLayout(ui.layout === 3 ? 2 : 3)
          }}
        >
          <Icon name="sidebar" />
        </button>
        <h1 className="list-title">
          {section.kind === 'tag' && !(searching && search) && <span className="list-title-hash">#</span>}
          {title}
        </h1>
        <button className="icon-btn" title="정렬" onClick={(e) => showMenu({ x: e.clientX, y: e.clientY + 10 }, sortMenu())}>
          <Icon name="sort" />
        </button>
        {canCreate && (
          <button className="icon-btn desktop-only" title={`새 노트 (${modKey}N)`} onClick={() => void newNote()}>
            <Icon name="compose" />
          </button>
        )}
      </div>
      <div className="search-box">
        <Icon name="search" size={15} />
        <input
          ref={searchRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          placeholder={section.kind === 'notes' ? '검색' : `${sectionLabel(section)}에서 검색`}
          value={search}
          onChange={(e) => useUI.getState().setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              useUI.getState().setSearch('')
              e.currentTarget.blur()
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
              e.preventDefault()
              const first = notes[0]
              if (first) openNote(first.id)
              listRef.current?.focus()
            }
          }}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {search && (
          <button className="search-clear" aria-label="검색어 지우기" onClick={() => useUI.getState().setSearch('')}>
            <Icon name="close" size={13} />
          </button>
        )}
      </div>
      <div className="note-list-scroll" ref={listRef} tabIndex={0} role="listbox" onKeyDown={onListKey}>
        {notes.map((n) => (
          <NoteItem
            key={n.id}
            note={n}
            selected={n.id === selectedId && !multiSelect.length}
            multi={multiSelect.includes(n.id)}
            terms={terms}
            onClick={onItemClick}
          />
        ))}
        {!notes.length && (
          <div className="empty-list">
            {searching ? '검색 결과가 없습니다.' : section.kind === 'trash' ? '휴지통이 비어 있습니다.' : '노트가 없습니다.'}
          </div>
        )}
        {section.kind === 'trash' && notes.length > 0 && (
          <button className="btn empty-trash-btn" onClick={() => void emptyTrashAction()}>
            휴지통 비우기
          </button>
        )}
      </div>
      {canCreate && (
        <button className="fab mobile-only" aria-label="새 노트" onClick={() => void newNote()}>
          <Icon name="compose" size={22} />
        </button>
      )}
    </section>
  )
}
