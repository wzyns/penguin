import type { Note } from '../db/db'
import { isToday } from './dates'
import { tagKey } from './syntax'

export type SystemSection = 'notes' | 'untagged' | 'todo' | 'today' | 'locked' | 'archive' | 'trash'
export type Section = { kind: SystemSection } | { kind: 'tag'; path: string }

export const SECTION_LABELS: Record<SystemSection, string> = {
  notes: '노트',
  untagged: '태그 없음',
  todo: '할 일',
  today: '오늘',
  locked: '잠김',
  archive: '보관함',
  trash: '휴지통',
}

export const sectionKey = (s: Section) => (s.kind === 'tag' ? `tag:${tagKey(s.path)}` : s.kind)

export function sectionLabel(s: Section): string {
  if (s.kind === 'tag') return s.path.split('/').pop() ?? s.path
  return SECTION_LABELS[s.kind]
}

export function inSection(note: Note, s: Section, now = Date.now()): boolean {
  const active = !note.trashed && !note.archived
  switch (s.kind) {
    case 'notes':
      return active
    case 'untagged':
      return active && note.tags.length === 0
    case 'todo':
      return active && note.todoOpen > 0
    case 'today':
      return active && (isToday(note.updatedAt, now) || isToday(note.createdAt, now))
    case 'locked':
      return active && note.locked
    case 'archive':
      return note.archived && !note.trashed
    case 'trash':
      return note.trashed
    case 'tag':
      return active && note.tagKeys.includes(tagKey(s.path))
  }
}

export type SortBy = 'updatedAt' | 'createdAt' | 'title'
export type SortDir = 'desc' | 'asc'

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })

export function sortNotes(notes: Note[], by: SortBy, dir: SortDir, pinnedOnTop: boolean, section?: Section): Note[] {
  const sign = dir === 'asc' ? 1 : -1
  const pinFirst = pinnedOnTop && section?.kind !== 'trash'
  return [...notes].sort((a, b) => {
    if (pinFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1
    if (section?.kind === 'trash') return (b.trashedAt ?? 0) - (a.trashedAt ?? 0)
    if (by === 'title') return sign * collator.compare(a.title || '￿', b.title || '￿')
    return sign * (a[by] - b[by])
  })
}
