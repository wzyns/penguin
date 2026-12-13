import JSZip from 'jszip'
import { Marked, type TokenizerAndRendererExtension } from 'marked'
import { db, type Attachment, type Note, type TagMeta } from '../db/db'
import { addAttachment, buildNote } from '../db/repo'
import { ATTACHMENT_SCHEME, plainLine } from './analyze'
import { fromBase64, toBase64 } from './crypto'
import { saveFile } from './files'

// ---------- HTML 렌더링 ----------

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const highlightExt: TokenizerAndRendererExtension = {
  name: 'highlight',
  level: 'inline',
  start: (src) => src.indexOf('=='),
  tokenizer(src) {
    const m = /^==(?=\S)([\s\S]*?\S)==(?!=)/.exec(src)
    if (m) return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) }
    return undefined
  },
  renderer(token) {
    return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`
  },
}

const underlineExt: TokenizerAndRendererExtension = {
  name: 'underline',
  level: 'inline',
  start: (src) => {
    const m = /(^|[^~])~(?!~)/.exec(src)
    return m ? m.index + m[1].length : undefined
  },
  tokenizer(src) {
    const m = /^~(?!~)(?=\S)([^~\n]*?\S)~(?!~)/.exec(src)
    if (m) return { type: 'underline', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) }
    return undefined
  },
  renderer(token) {
    return `<u>${this.parser.parseInline(token.tokens ?? [])}</u>`
  },
}

const wikiExt: TokenizerAndRendererExtension = {
  name: 'wikilink',
  level: 'inline',
  start: (src) => src.indexOf('[['),
  tokenizer(src) {
    const m = /^\[\[([^[\]\n]+)\]\]/.exec(src)
    if (m) return { type: 'wikilink', raw: m[0], text: m[1] }
    return undefined
  },
  renderer(token) {
    const inner = String(token.text)
    const bar = inner.indexOf('|')
    const label = bar >= 0 ? inner.slice(bar + 1) : inner
    return `<span class="wikilink">${escapeHtml(label)}</span>`
  },
}

const tagExt: TokenizerAndRendererExtension = {
  name: 'hashtag',
  level: 'inline',
  start: (src) => {
    const m = /(^|\s)#[^\s#]/.exec(src)
    return m ? m.index + m[1].length : undefined
  },
  tokenizer(src) {
    const m = /^#([^\s#][^#\n]*?[^\s#]#(?=\s|$)|[^\s#]+)/.exec(src)
    if (!m || /^\d+$/.test(m[1])) return undefined
    return { type: 'hashtag', raw: m[0], text: m[0] }
  },
  renderer(token) {
    return `<span class="hashtag">${escapeHtml(String(token.text))}</span>`
  },
}

export function renderNoteHtml(text: string, resolve: (id: string) => string | undefined): string {
  const marked = new Marked({ gfm: true, breaks: true })
  marked.use({
    extensions: [highlightExt, underlineExt, wikiExt, tagExt],
    walkTokens(token) {
      if ((token.type === 'image' || token.type === 'link') && token.href?.startsWith(ATTACHMENT_SCHEME)) {
        token.href = resolve(token.href.slice(ATTACHMENT_SCHEME.length)) ?? token.href
      }
    },
  })
  return marked.parse(text, { async: false }) as string
}

const EXPORT_CSS = `
body{font:16px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",system-ui,sans-serif;color:#222;max-width:44em;margin:2em auto;padding:0 1.2em}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.2em 0 .4em}
h1{font-size:1.9em}h2{font-size:1.5em}h3{font-size:1.25em}
mark{background:#fff3a3;padding:0 .1em;border-radius:2px}
code{font:.9em ui-monospace,Menlo,monospace;background:#f3f3f3;padding:.1em .3em;border-radius:4px}
pre{background:#f6f6f6;padding:.8em 1em;border-radius:6px;overflow:auto}pre code{background:none;padding:0}
blockquote{margin:0;padding-left:1em;border-left:3px solid #ddd;color:#666}
img{max-width:100%;border-radius:4px}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:.3em .6em}
.hashtag{color:#1d63c4;background:#e8f1fc;border-radius:4px;padding:0 .3em;font-size:.92em}
.wikilink{color:#2a7ae2;text-decoration:underline}
li:has(>input[type=checkbox]){list-style:none;margin-left:-1.3em}
hr{border:none;border-top:1px solid #ddd;margin:1.5em 0}
@media print{body{margin:0;max-width:none}}
`

export function htmlDocument(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(
    title || '제목 없음',
  )}</title><style>${EXPORT_CSS}</style></head><body>${body}</body></html>`
}

// ---------- 파일 저장 ----------

export function safeFileName(name: string, fallback = '제목 없음'): string {
  const s = name.replace(/[\\/:*?"<>|#\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80)
  return s || fallback
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let candidate = name
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base} ${i}${ext}`
  used.add(candidate.toLowerCase())
  return candidate
}

/** 첨부를 `assets/파일명` 경로로 바꾼 마크다운과 첨부 목록을 돌려줍니다. */
async function markdownWithAssets(text: string, noteId: string, used = new Set<string>()) {
  const atts = await db.attachments.where('noteId').equals(noteId).toArray()
  const files: { path: string; blob: Blob }[] = []
  let out = text
  for (const att of atts) {
    const ref = `${ATTACHMENT_SCHEME}${att.id}`
    if (!out.includes(ref)) continue
    const path = `assets/${uniqueName(safeFileName(att.name, 'file'), used)}`
    out = out.split(ref).join(encodeURI(path))
    files.push({ path, blob: att.blob })
  }
  return { text: out, files }
}

export type ExportFormat = 'md' | 'txt' | 'html' | 'pdf'

export function plainTextOf(text: string): string {
  let inFence = false
  return text
    .split('\n')
    .map((l) => {
      if (/^\s*(```|~~~)/.test(l)) {
        inFence = !inFence
        return null
      }
      return inFence ? l : plainLine(l.replace(/^(\s*)[-*+]\s+\[[xX]\]\s+/, '$1✓ ').replace(/^(\s*)[-*+]\s+\[ \]\s+/, '$1☐ '))
    })
    .filter((l): l is string => l !== null)
    .join('\n')
}

async function noteHtml(note: Note, text: string): Promise<string> {
  const atts = await db.attachments.where('noteId').equals(note.id).toArray()
  const urls = new Map<string, string>()
  for (const a of atts) urls.set(a.id, await blobToDataUrl(a.blob))
  return htmlDocument(note.title, renderNoteHtml(text, (id) => urls.get(id)))
}

export async function exportNote(note: Note, text: string, format: ExportFormat) {
  const name = safeFileName(note.title)
  if (format === 'md') {
    const { text: md, files } = await markdownWithAssets(text, note.id)
    if (!files.length) return saveFile(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${name}.md`)
    const zip = new JSZip()
    const folder = zip.folder(`${name}.textbundle`)!
    folder.file('text.md', md)
    folder.file('info.json', JSON.stringify({ version: 2, type: 'net.daringfireball.markdown', transient: false }))
    for (const f of files) folder.file(f.path, f.blob)
    return saveFile(await zip.generateAsync({ type: 'blob' }), `${name}.zip`)
  }
  if (format === 'txt') return saveFile(new Blob([plainTextOf(text)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`)
  const html = await noteHtml(note, text)
  if (format === 'html') return saveFile(new Blob([html], { type: 'text/html;charset=utf-8' }), `${name}.html`)
  printHtml(html)
}

/** PDF: 인쇄 대화상자에서 "PDF로 저장"을 고릅니다. */
export function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  const go = () => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
    setTimeout(() => iframe.remove(), 60_000)
  }
  const imgs = [...doc.images]
  if (!imgs.length) setTimeout(go, 50)
  else Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))).then(go)
}

export async function copyNoteAs(text: string, format: 'md' | 'txt' | 'html') {
  if (format === 'html' && 'ClipboardItem' in window) {
    const html = renderNoteHtml(text, () => undefined)
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainTextOf(text)], { type: 'text/plain' }),
      }),
    ])
    return
  }
  await navigator.clipboard.writeText(format === 'txt' ? plainTextOf(text) : text)
}

/** 모든 노트를 마크다운 파일 묶음(zip)으로 내보냅니다. 잠긴 노트는 제외합니다. */
export async function exportAllMarkdown(): Promise<number> {
  const notes = (await db.notes.toArray()).filter((n) => !n.trashed && !n.locked)
  const zip = new JSZip()
  const usedNames = new Set<string>()
  const usedAssets = new Set<string>()
  for (const n of notes) {
    const { text, files } = await markdownWithAssets(n.text, n.id, usedAssets)
    const name = uniqueName(`${safeFileName(n.title)}.md`, usedNames)
    zip.file(name, text, { date: new Date(n.updatedAt) })
    for (const f of files) zip.file(f.path, f.blob)
  }
  const stamp = new Date().toISOString().slice(0, 10)
  await saveFile(await zip.generateAsync({ type: 'blob' }), `Penguin 노트 ${stamp}.zip`)
  return notes.length
}

// ---------- 백업·복원 ----------

interface BackupFile {
  app: 'penguin'
  version: 1
  exportedAt: number
  notes: Note[]
  attachments: (Omit<Attachment, 'blob'> & { data: string })[]
  tagMeta: TagMeta[]
  lock?: unknown
}

export async function backupAll() {
  const notes = await db.notes.toArray()
  const atts = await db.attachments.toArray()
  const attachments = await Promise.all(
    atts.map(async ({ blob, ...rest }) => ({ ...rest, data: toBase64(new Uint8Array(await blob.arrayBuffer())) })),
  )
  const backup: BackupFile = {
    app: 'penguin',
    version: 1,
    exportedAt: Date.now(),
    notes,
    attachments,
    tagMeta: await db.tagMeta.toArray(),
    lock: (await db.kv.get('lock'))?.value,
  }
  const stamp = new Date().toISOString().slice(0, 10)
  await saveFile(new Blob([JSON.stringify(backup)], { type: 'application/json' }), `Penguin 백업 ${stamp}.penguin.json`)
}

export async function restoreBackup(file: File): Promise<number> {
  const data = JSON.parse(await file.text()) as BackupFile
  if (data.app !== 'penguin' || !Array.isArray(data.notes)) throw new Error('Penguin 백업 파일이 아닙니다.')
  await db.transaction('rw', [db.notes, db.attachments, db.tagMeta, db.kv], async () => {
    await db.notes.bulkPut(data.notes)
    await db.attachments.bulkPut(
      data.attachments.map(({ data: b64, ...rest }) => ({ ...rest, blob: new Blob([fromBase64(b64)], { type: rest.type }) })),
    )
    await db.tagMeta.bulkPut(data.tagMeta ?? [])
    if (data.lock && !(await db.kv.get('lock'))) await db.kv.put({ key: 'lock', value: data.lock })
  })
  return data.notes.length
}

// ---------- 가져오기 ----------

const TEXT_EXT = /\.(md|markdown|txt|text)$/i

function dirOf(path: string) {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i + 1)
}

function normalizePath(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

async function importMarkdown(
  text: string,
  meta: { created?: number; modified?: number },
  readAsset?: (relPath: string) => Promise<{ blob: Blob; name: string } | null>,
): Promise<void> {
  const note = buildNote('', { createdAt: meta.created ?? Date.now(), updatedAt: meta.modified ?? Date.now() })
  let body = text.replace(/\r\n?/g, '\n')
  if (readAsset) {
    const refs = [...body.matchAll(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g)]
    for (const m of refs) {
      const target = m[2]
      if (/^[a-z]+:/i.test(target)) continue
      const asset = await readAsset(decodeURI(target))
      if (!asset) continue
      const file = new File([asset.blob], asset.name, { type: guessType(asset.name) })
      const att = await addAttachment(note.id, file)
      body = body.split(`${m[1]}${target}${m[3]}`).join(`${m[1]}${ATTACHMENT_SCHEME}${att.id}${m[3]}`)
    }
  }
  const final = buildNote(body, { id: note.id, createdAt: note.createdAt, updatedAt: note.updatedAt })
  await db.notes.add(final)
}

function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    heic: 'image/heic',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
  }
  return map[ext] ?? 'application/octet-stream'
}

/** 마크다운·텍스트 파일, zip(TextBundle 포함), Penguin 백업을 가져옵니다. */
export async function importFiles(files: File[]): Promise<number> {
  let count = 0
  for (const file of files) {
    if (/\.penguin\.json$|\.json$/i.test(file.name)) {
      count += await restoreBackup(file)
      continue
    }
    if (TEXT_EXT.test(file.name)) {
      await importMarkdown(await file.text(), { modified: file.lastModified, created: file.lastModified })
      count++
      continue
    }
    if (/\.(zip|bearbk|textpack)$/i.test(file.name)) {
      const zip = await JSZip.loadAsync(file)
      const entries = Object.values(zip.files).filter((f) => !f.dir && TEXT_EXT.test(f.name) && !f.name.includes('__MACOSX'))
      for (const entry of entries) {
        const text = await entry.async('string')
        const base = dirOf(entry.name)
        await importMarkdown(text, { modified: entry.date?.getTime() }, async (rel) => {
          const asset = zip.file(normalizePath(base + rel))
          if (!asset) return null
          return { blob: await asset.async('blob'), name: rel.split('/').pop() ?? 'file' }
        })
        count++
      }
    }
  }
  return count
}
