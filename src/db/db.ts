import Dexie, { type EntityTable } from 'dexie'

export interface Note {
  id: string
  /** 본문(마크다운). 잠긴 노트는 빈 문자열이고 내용은 `cipher`에 있습니다. */
  text: string
  title: string
  preview: string
  tags: string[]
  /** 소문자 태그 키(상위 태그 포함). 태그별 필터에 씁니다. */
  tagKeys: string[]
  /** 이 노트가 위키 링크로 가리키는 노트 제목(소문자) */
  links: string[]
  todoOpen: number
  todoDone: number
  hasCode: boolean
  hasWikilinks: boolean
  images: string[]
  files: string[]
  pinned: boolean
  archived: boolean
  trashed: boolean
  trashedAt?: number
  locked: boolean
  cipher?: { iv: string; data: string }
  createdAt: number
  updatedAt: number
}

export interface Attachment {
  id: string
  noteId: string
  name: string
  type: string
  size: number
  blob: Blob
  createdAt: number
}

export interface TagMeta {
  key: string
  pinned?: boolean
  icon?: string
}

export interface KV {
  key: string
  value: unknown
}

export class PenguinDB extends Dexie {
  notes!: EntityTable<Note, 'id'>
  attachments!: EntityTable<Attachment, 'id'>
  tagMeta!: EntityTable<TagMeta, 'key'>
  kv!: EntityTable<KV, 'key'>

  constructor(name = 'penguin') {
    super(name)
    this.version(1).stores({
      notes: 'id, updatedAt, createdAt, *tagKeys',
      attachments: 'id, noteId',
      tagMeta: 'key',
      kv: 'key',
    })
  }
}

export const db = new PenguinDB()

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}
