import {
  archive,
  deleteForever,
  duplicate,
  ensureLockKey,
  lockNoteAction,
  pin,
  removeLockAction,
  restore,
  trash,
} from '../actions'
import type { Note } from '../db/db'
import { readNoteText } from '../db/repo'
import type { ExportFormat } from '../lib/exporter'
import { fontStack } from '../lib/fonts'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { modKey } from './hooks'
import { showMenu, toast, type MenuItem } from './overlay'

async function textOf(note: Note): Promise<string | null> {
  if (!note.locked) return note.text
  const key = await ensureLockKey()
  return key ? readNoteText(note, key) : null
}

export function noteLink(id: string) {
  return `${location.origin}${location.pathname}#/note/${id}`
}

/** 노트를 내보냅니다. HTML·PDF는 편집기에서 고른 글꼴로 만듭니다. */
export async function exportNoteAs(note: Note, format: ExportFormat) {
  const text = await textOf(note)
  if (text === null) return
  try {
    const { exportNote } = await import('../lib/exporter')
    await exportNote(note, text, format, fontStack(useSettings.getState().font))
  } catch (e) {
    toast(`내보내지 못했습니다: ${(e as Error).message}`)
  }
}

export function exportMenu(note: Note): MenuItem[] {
  return [
    { label: 'PDF로 저장·인쇄', icon: 'export', shortcut: `${modKey}P`, onSelect: () => void exportNoteAs(note, 'pdf') },
    { label: 'Markdown (.md)', icon: 'export', onSelect: () => void exportNoteAs(note, 'md') },
    { label: 'HTML (.html)', icon: 'export', onSelect: () => void exportNoteAs(note, 'html') },
    { label: '일반 텍스트 (.txt)', icon: 'export', onSelect: () => void exportNoteAs(note, 'txt') },
  ]
}

export function copyMenu(note: Note): MenuItem[] {
  const copy = (format: 'md' | 'txt' | 'html') => async () => {
    const text = await textOf(note)
    if (text === null) return
    const { copyNoteAs } = await import('../lib/exporter')
    await copyNoteAs(text, format)
    toast('복사했습니다.')
  }
  return [
    { label: 'Markdown으로 복사', icon: 'copy', onSelect: () => void copy('md')() },
    { label: '일반 텍스트로 복사', icon: 'copy', onSelect: () => void copy('txt')() },
    { label: '서식 있는 텍스트로 복사', icon: 'copy', onSelect: () => void copy('html')() },
  ]
}

export function noteMenuItems(note: Note): MenuItem[] {
  if (note.trashed) {
    return [
      { label: '복원', icon: 'restore', onSelect: () => void restore([note.id]) },
      { separator: true },
      { label: '영구 삭제…', icon: 'trash', danger: true, onSelect: () => void deleteForever([note.id]) },
    ]
  }
  return [
    {
      label: note.pinned ? '고정 해제' : '노트 고정',
      icon: 'pin',
      shortcut: `⇧${modKey}P`,
      onSelect: () => void pin([note.id], !note.pinned),
    },
    { label: '복제', icon: 'duplicate', shortcut: `⇧${modKey}D`, onSelect: () => void duplicate(note.id) },
    {
      label: '노트 링크 복사',
      icon: 'link',
      onSelect: async () => {
        await navigator.clipboard.writeText(noteLink(note.id))
        toast('노트 링크를 복사했습니다.')
      },
    },
    {
      label: '위키 링크 복사',
      icon: 'wikilink',
      disabled: !note.title,
      onSelect: async () => {
        await navigator.clipboard.writeText(`[[${note.title}]]`)
        toast('위키 링크를 복사했습니다.')
      },
    },
    { separator: true },
    {
      label: '내보내기…',
      icon: 'export',
      onSelect: () => setTimeout(() => showMenu(lastMenuPos, exportMenu(note)), 0),
    },
    {
      label: '복사하기…',
      icon: 'copy',
      onSelect: () => setTimeout(() => showMenu(lastMenuPos, copyMenu(note)), 0),
    },
    { separator: true },
    note.locked
      ? { label: '잠금 제거', icon: 'unlocked', onSelect: () => void removeLockAction(note.id) }
      : { label: '노트 잠그기', icon: 'locked', onSelect: () => void lockNoteAction(note.id) },
    note.archived
      ? { label: '보관함에서 꺼내기', icon: 'archive', onSelect: () => void archive([note.id], false) }
      : { label: '보관', icon: 'archive', onSelect: () => void archive([note.id], true) },
    { separator: true },
    { label: '휴지통으로 이동', icon: 'trash', danger: true, shortcut: `${modKey}⌫`, onSelect: () => void trash([note.id]) },
  ]
}

let lastMenuPos = { x: 0, y: 0 }

export function showNoteMenu(pos: { x: number; y: number }, note: Note) {
  lastMenuPos = pos
  showMenu(pos, noteMenuItems(note))
}

export function multiMenuItems(ids: string[], notes: Note[]): MenuItem[] {
  const allPinned = notes.every((n) => n.pinned)
  const inTrash = notes.every((n) => n.trashed)
  if (inTrash) {
    return [
      { label: `노트 ${ids.length}개 복원`, icon: 'restore', onSelect: () => void restore(ids) },
      { label: `노트 ${ids.length}개 영구 삭제…`, icon: 'trash', danger: true, onSelect: () => void deleteForever(ids) },
    ]
  }
  return [
    { label: allPinned ? '고정 해제' : '노트 고정', icon: 'pin', onSelect: () => void pin(ids, !allPinned) },
    { label: '보관', icon: 'archive', onSelect: () => void archive(ids, true) },
    { separator: true },
    {
      label: `노트 ${ids.length}개를 휴지통으로 이동`,
      icon: 'trash',
      danger: true,
      onSelect: () => {
        void trash(ids)
        useUI.getState().setMultiSelect([])
      },
    },
  ]
}
