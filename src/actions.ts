import { confirmDialog, promptDialog, toast } from './components/overlay'
import { db, type Note } from './db/db'
import {
  createNote,
  deleteNotesForever,
  duplicateNote,
  emptyTrash,
  getLockConfig,
  lockNote,
  removeLock,
  restoreNotes,
  setArchived,
  setLockConfig,
  setPinned,
  trashNotes,
  deleteTag,
  renameTag,
} from './db/repo'
import { formatTag } from './lib/analyze'
import { createLockConfig, decryptText, encryptText, unlockWithPassword } from './lib/crypto'
import { normalizeTag } from './lib/syntax'
import { useSettings } from './store/settings'
import { useUI, type PendingJump } from './store/ui'

/** 새로 만든 뒤 아직 손대지 않은 노트입니다. 다른 노트로 옮겨 가면 지웁니다. */
const freshNotes = new Map<string, string>()

export function noteRoute(id: string | null) {
  const hash = id ? `#/note/${id}` : '#/'
  if (location.hash !== hash) history.replaceState(null, '', hash)
}

export function openNote(id: string, jump?: Omit<PendingJump, 'noteId'>) {
  const ui = useUI.getState()
  const prev = ui.selectedId
  if (prev && prev !== id) void discardIfUntouched(prev)
  ui.selectNote(id)
  if (jump) ui.setJump({ noteId: id, ...jump })
  noteRoute(id)
}

export function closeNote() {
  const ui = useUI.getState()
  if (ui.selectedId) void discardIfUntouched(ui.selectedId)
  ui.selectNote(null, { pane: false })
  noteRoute(null)
}

async function discardIfUntouched(id: string) {
  const initial = freshNotes.get(id)
  if (initial === undefined) return
  freshNotes.delete(id)
  const note = await db.notes.get(id)
  if (note && !note.locked && note.text === initial) await db.notes.delete(id)
}

export async function newNote(opts: { title?: string; text?: string } = {}): Promise<Note> {
  const ui = useUI.getState()
  const settings = useSettings.getState()
  let section = ui.section
  if (section.kind === 'archive' || section.kind === 'trash' || section.kind === 'locked') {
    section = { kind: 'notes' }
    ui.selectSection(section)
  }
  let text = opts.text ?? (opts.title ? `# ${opts.title}` : settings.newNoteHeading ? '# ' : '')
  const titleEnd = text.indexOf('\n') < 0 ? text.length : text.indexOf('\n')
  if (section.kind === 'tag' && !opts.text) {
    const tag = formatTag(section.path)
    text = settings.tagPosition === 'top' ? `${text}\n${tag}\n` : `${text}\n\n${tag}`
  }
  const note = await createNote(text)
  if (!opts.text && !opts.title) freshNotes.set(note.id, text)
  ui.setSearch('')
  openNote(note.id, { pos: titleEnd })
  ui.focusEditor()
  return note
}

export function openTag(path: string) {
  const ui = useUI.getState()
  ui.selectSection({ kind: 'tag', path: normalizeTag(path) })
  ui.setSearch('')
}

export async function trash(ids: string[]) {
  if (!ids.length) return
  await trashNotes(ids)
  const ui = useUI.getState()
  if (ui.selectedId && ids.includes(ui.selectedId)) closeNote()
  toast(ids.length > 1 ? `노트 ${ids.length}개를 휴지통으로 옮겼습니다.` : '휴지통으로 옮겼습니다.', {
    label: '실행 취소',
    onAction: () => void restoreNotes(ids),
  })
}

export async function archive(ids: string[], value = true) {
  if (!ids.length) return
  await setArchived(ids, value)
  const ui = useUI.getState()
  if (value && ui.selectedId && ids.includes(ui.selectedId) && ui.section.kind !== 'archive') closeNote()
  toast(value ? '보관함으로 옮겼습니다.' : '보관함에서 꺼냈습니다.', {
    label: '실행 취소',
    onAction: () => void setArchived(ids, !value),
  })
}

export async function pin(ids: string[], value: boolean) {
  await setPinned(ids, value)
}

export async function restore(ids: string[]) {
  await restoreNotes(ids)
  toast('노트를 복원했습니다.')
}

export async function deleteForever(ids: string[]) {
  const ok = await confirmDialog({
    title: ids.length > 1 ? `노트 ${ids.length}개를 영구 삭제할까요?` : '노트를 영구 삭제할까요?',
    message: '이 작업은 되돌릴 수 없습니다.',
    confirmLabel: '삭제',
    danger: true,
  })
  if (!ok) return
  if (useUI.getState().selectedId && ids.includes(useUI.getState().selectedId!)) closeNote()
  await deleteNotesForever(ids)
}

export async function emptyTrashAction() {
  const ok = await confirmDialog({
    title: '휴지통을 비울까요?',
    message: '휴지통의 모든 노트가 영구 삭제되며 되돌릴 수 없습니다.',
    confirmLabel: '휴지통 비우기',
    danger: true,
  })
  if (!ok) return
  closeNote()
  const n = await emptyTrash()
  toast(`노트 ${n}개를 삭제했습니다.`)
}

export async function duplicate(id: string) {
  const copy = await duplicateNote(id, useUI.getState().lockKey)
  if (copy) openNote(copy.id)
}

export async function renameTagAction(path: string) {
  const next = await promptDialog({
    title: '태그 이름 바꾸기',
    message: '하위 태그와 이 태그를 쓰는 모든 노트에 적용됩니다.',
    defaultValue: path,
    confirmLabel: '이름 바꾸기',
  })
  if (next === null) return
  const normalized = normalizeTag(next)
  if (!normalized || normalized === path) return
  const n = await renameTag(path, normalized)
  const ui = useUI.getState()
  if (ui.section.kind === 'tag' && ui.section.path.toLowerCase().startsWith(path.toLowerCase())) {
    ui.selectSection({ kind: 'tag', path: normalized + ui.section.path.slice(path.length) })
  }
  toast(`노트 ${n}개의 태그를 바꿨습니다.`)
}

export async function deleteTagAction(path: string) {
  const ok = await confirmDialog({
    title: `#${path} 태그를 삭제할까요?`,
    message: '노트는 그대로 두고 본문에서 이 태그와 하위 태그만 지웁니다.',
    confirmLabel: '태그 삭제',
    danger: true,
  })
  if (!ok) return
  const n = await deleteTag(path)
  const ui = useUI.getState()
  if (ui.section.kind === 'tag' && ui.section.path.toLowerCase().startsWith(path.toLowerCase())) {
    ui.selectSection({ kind: 'notes' })
  }
  toast(`노트 ${n}개에서 태그를 지웠습니다.`)
}

// ---------- 잠금 ----------

/** 잠금 해제 키를 얻습니다. 비밀번호가 없으면 새로 정하고, 있으면 입력받습니다. */
export async function ensureLockKey(reason?: string): Promise<CryptoKey | null> {
  const ui = useUI.getState()
  if (ui.lockKey) return ui.lockKey
  const config = await getLockConfig()
  if (!config) {
    const pw = await promptDialog({
      title: '잠금 비밀번호 만들기',
      message: '잠긴 노트는 이 비밀번호로 암호화됩니다. 비밀번호를 잊으면 노트를 복구할 수 없습니다.',
      password: true,
      confirmLabel: '다음',
    })
    if (!pw) return null
    const again = await promptDialog({ title: '비밀번호 확인', message: '같은 비밀번호를 한 번 더 입력하세요.', password: true })
    if (again === null) return null
    if (again !== pw) {
      toast('비밀번호가 일치하지 않습니다.')
      return null
    }
    const { config: next, key } = await createLockConfig(pw)
    await setLockConfig(next)
    ui.setLockKey(key)
    return key
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const pw = await promptDialog({
      title: attempt ? '비밀번호가 틀렸습니다' : '잠금 해제',
      message: reason ?? '잠긴 노트를 보려면 비밀번호를 입력하세요.',
      password: true,
      confirmLabel: '잠금 해제',
    })
    if (pw === null) return null
    const key = await unlockWithPassword(config, pw)
    if (key) {
      ui.setLockKey(key)
      return key
    }
  }
  return null
}

export async function lockNoteAction(id: string) {
  const key = await ensureLockKey('노트를 잠그려면 비밀번호를 입력하세요.')
  if (!key) return
  await lockNote(id, key)
  toast('노트를 잠갔습니다.')
}

export async function removeLockAction(id: string) {
  const key = await ensureLockKey('잠금을 풀려면 비밀번호를 입력하세요.')
  if (!key) return
  await removeLock(id, key)
  toast('노트 잠금을 해제했습니다.')
}

export function lockNow() {
  useUI.getState().setLockKey(null)
  toast('잠긴 노트를 다시 잠갔습니다.')
}

export async function changeLockPassword() {
  const config = await getLockConfig()
  if (!config) {
    await ensureLockKey()
    return
  }
  const current = await promptDialog({ title: '현재 비밀번호', password: true })
  if (current === null) return
  const oldKey = await unlockWithPassword(config, current)
  if (!oldKey) {
    toast('비밀번호가 틀렸습니다.')
    return
  }
  const pw = await promptDialog({ title: '새 비밀번호', password: true })
  if (!pw) return
  const again = await promptDialog({ title: '새 비밀번호 확인', password: true })
  if (again !== pw) {
    toast('비밀번호가 일치하지 않습니다.')
    return
  }
  const { config: next, key } = await createLockConfig(pw)
  const locked = await db.notes.filter((n) => n.locked && !!n.cipher).toArray()
  for (const n of locked) {
    const text = await decryptText(oldKey, n.cipher!)
    await db.notes.update(n.id, { cipher: await encryptText(key, text) })
  }
  await setLockConfig(next)
  useUI.getState().setLockKey(key)
  toast('비밀번호를 바꿨습니다.')
}
