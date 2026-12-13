import { analyzeNote, ATTACHMENT_SCHEME, removeTagFromText, renameTagInText } from '../lib/analyze'
import { encryptText, decryptText, type LockConfig } from '../lib/crypto'
import { tagKey } from '../lib/syntax'
import { db, uid, type Attachment, type Note } from './db'

function derivedFields(text: string) {
  const d = analyzeNote(text)
  return {
    title: d.title,
    preview: d.preview,
    tags: d.tags,
    tagKeys: d.tagKeys,
    links: d.links,
    todoOpen: d.todoOpen,
    todoDone: d.todoDone,
    hasCode: d.hasCode,
    hasWikilinks: d.hasWikilinks,
    images: d.images,
    files: d.files,
  }
}

export function buildNote(text: string, overrides: Partial<Note> = {}): Note {
  const now = Date.now()
  return {
    id: uid(),
    text,
    ...derivedFields(text),
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

export async function createNote(text = '', overrides: Partial<Note> = {}): Promise<Note> {
  const note = buildNote(text, overrides)
  await db.notes.add(note)
  return note
}

/** 본문을 저장합니다. 잠긴 노트는 `key`로 암호화해서 저장합니다. */
export async function saveNoteText(id: string, text: string, key?: CryptoKey | null): Promise<void> {
  const note = await db.notes.get(id)
  if (!note) return
  if (note.locked) {
    if (!key) throw new Error('잠긴 노트를 저장하려면 잠금 해제가 필요합니다.')
    const d = derivedFields(text)
    await db.notes.update(id, { ...d, preview: '', text: '', cipher: await encryptText(key, text), updatedAt: Date.now() })
    return
  }
  if (note.text === text) return
  await db.notes.update(id, { text, ...derivedFields(text), updatedAt: Date.now() })
}

export async function readNoteText(note: Note, key?: CryptoKey | null): Promise<string> {
  if (!note.locked) return note.text
  if (!key || !note.cipher) throw new Error('locked')
  return decryptText(key, note.cipher)
}

export async function setPinned(ids: string[], pinned: boolean) {
  await db.notes.where('id').anyOf(ids).modify({ pinned })
}

export async function setArchived(ids: string[], archived: boolean) {
  await db.notes.where('id').anyOf(ids).modify({ archived, pinned: false })
}

export async function trashNotes(ids: string[]) {
  await db.notes.where('id').anyOf(ids).modify({ trashed: true, trashedAt: Date.now() })
}

export async function restoreNotes(ids: string[]) {
  await db.notes.where('id').anyOf(ids).modify((n) => {
    n.trashed = false
    delete n.trashedAt
  })
}

export async function deleteNotesForever(ids: string[]) {
  await db.transaction('rw', db.notes, db.attachments, async () => {
    await db.notes.bulkDelete(ids)
    await db.attachments.where('noteId').anyOf(ids).delete()
  })
  for (const id of ids) revokeAttachmentUrlsForNote(id)
}

export async function emptyTrash() {
  const ids = (await db.notes.filter((n) => n.trashed).primaryKeys()) as string[]
  await deleteNotesForever(ids)
  return ids.length
}

export async function duplicateNote(id: string, key?: CryptoKey | null): Promise<Note | null> {
  const note = await db.notes.get(id)
  if (!note) return null
  const text = await readNoteText(note, key)
  const copy = buildNote(text)
  // 첨부 파일도 새 노트로 복사합니다.
  const atts = await db.attachments.where('noteId').equals(id).toArray()
  let newText = text
  for (const att of atts) {
    const newId = uid()
    await db.attachments.add({ ...att, id: newId, noteId: copy.id })
    newText = newText.split(`${ATTACHMENT_SCHEME}${att.id}`).join(`${ATTACHMENT_SCHEME}${newId}`)
  }
  const final = buildNote(newText, { id: copy.id })
  await db.notes.add(final)
  return final
}

/** 태그 이름 바꾸기. 하위 태그까지 모든 노트 본문에서 바꿉니다. 잠긴 노트는 건너뜁니다. */
export async function renameTag(oldPath: string, newPath: string): Promise<number> {
  const key = tagKey(oldPath)
  const notes = await db.notes.where('tagKeys').equals(key).toArray()
  let count = 0
  await db.transaction('rw', db.notes, db.tagMeta, async () => {
    for (const n of notes) {
      if (n.locked) continue
      const text = renameTagInText(n.text, oldPath, newPath)
      if (text !== n.text) {
        await db.notes.update(n.id, { text, ...derivedFields(text) })
        count++
      }
    }
    const metas = await db.tagMeta.toArray()
    for (const m of metas) {
      if (m.key === key || m.key.startsWith(key + '/')) {
        await db.tagMeta.delete(m.key)
        await db.tagMeta.put({ ...m, key: tagKey(newPath) + m.key.slice(key.length) })
      }
    }
  })
  return count
}

/** 태그 삭제. 노트는 남기고 본문에서 태그만 지웁니다. */
export async function deleteTag(path: string): Promise<number> {
  const key = tagKey(path)
  const notes = await db.notes.where('tagKeys').equals(key).toArray()
  let count = 0
  await db.transaction('rw', db.notes, db.tagMeta, async () => {
    for (const n of notes) {
      if (n.locked) continue
      const text = removeTagFromText(n.text, path)
      if (text !== n.text) {
        await db.notes.update(n.id, { text, ...derivedFields(text) })
        count++
      }
    }
    await db.tagMeta.filter((m) => m.key === key || m.key.startsWith(key + '/')).delete()
  })
  return count
}

export async function setTagPinned(path: string, pinned: boolean) {
  const key = tagKey(path)
  const meta = (await db.tagMeta.get(key)) ?? { key }
  await db.tagMeta.put({ ...meta, pinned })
}

// ---------- 잠금 ----------

export async function getLockConfig(): Promise<LockConfig | null> {
  return ((await db.kv.get('lock'))?.value as LockConfig | undefined) ?? null
}

export async function setLockConfig(config: LockConfig) {
  await db.kv.put({ key: 'lock', value: config })
}

export async function lockNote(id: string, key: CryptoKey) {
  const note = await db.notes.get(id)
  if (!note || note.locked) return
  const cipher = await encryptText(key, note.text)
  await db.notes.update(id, { locked: true, cipher, text: '', preview: '' })
}

export async function removeLock(id: string, key: CryptoKey) {
  const note = await db.notes.get(id)
  if (!note || !note.locked || !note.cipher) return
  const text = await decryptText(key, note.cipher)
  await db.notes.update(id, { locked: false, cipher: undefined, text, ...derivedFields(text) })
}

// ---------- 첨부 파일 ----------

export async function addAttachment(noteId: string, file: Blob & { name?: string }): Promise<Attachment> {
  const att: Attachment = {
    id: uid(),
    noteId,
    name: file.name || (file.type.startsWith('image/') ? `image.${file.type.split('/')[1] || 'png'}` : 'file'),
    type: file.type || 'application/octet-stream',
    size: file.size,
    blob: file,
    createdAt: Date.now(),
  }
  await db.attachments.add(att)
  return att
}

const urlCache = new Map<string, { url: string; noteId: string }>()

export async function attachmentUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id)
  if (cached) return cached.url
  const att = await db.attachments.get(id)
  if (!att) return null
  const url = URL.createObjectURL(att.blob)
  urlCache.set(id, { url, noteId: att.noteId })
  return url
}

export function attachmentUrlSync(id: string): string | null {
  return urlCache.get(id)?.url ?? null
}

function revokeAttachmentUrlsForNote(noteId: string) {
  for (const [id, v] of urlCache) {
    if (v.noteId === noteId) {
      URL.revokeObjectURL(v.url)
      urlCache.delete(id)
    }
  }
}

export function attachmentMarkdown(att: Attachment): string {
  const name = att.name.replace(/[[\]]/g, '')
  const isImage = att.type.startsWith('image/')
  return `${isImage ? '!' : ''}[${name}](${ATTACHMENT_SCHEME}${att.id})`
}

export async function eraseAllData() {
  await db.transaction('rw', [db.notes, db.attachments, db.tagMeta, db.kv], async () => {
    await Promise.all([db.notes.clear(), db.attachments.clear(), db.tagMeta.clear(), db.kv.clear()])
  })
}
