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
    renderer: {
      // 비활성 input 대신 인쇄에서도 또렷한 체크 표시를 씁니다.
      checkbox({ checked }) {
        return `<span class="task-box${checked ? ' done' : ''}" aria-hidden="true"></span>`
      },
    },
  })
  return marked.parse(text, { async: false }) as string
}

const EXPORT_CSS = `
:root{--font:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",system-ui,sans-serif;--mono:ui-monospace,"SF Mono",Menlo,monospace}
html{-webkit-text-size-adjust:100%}
body{font-family:var(--font);font-size:16px;line-height:1.7;color:#1f2328;max-width:44em;margin:2.5em auto;padding:0 1.4em;word-break:keep-all;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.4em 0 .5em;font-weight:700;letter-spacing:-.01em}
h1{font-size:1.75em;margin-top:0}h2{font-size:1.4em}h3{font-size:1.18em}h4,h5,h6{font-size:1em}
p{margin:0 0 .8em}
ul,ol{margin:0 0 .8em;padding-left:1.4em}li{margin:.15em 0}li>ul,li>ol{margin:.15em 0 0}
mark{background:#fff1a8;color:inherit;padding:0 .12em;border-radius:2px}
code{font-family:var(--mono);font-size:.86em;background:#f2f4f7;color:#0e7490;padding:.12em .32em;border-radius:4px}
pre{background:#f6f8fa;padding:.9em 1.1em;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55;margin:0 0 1em}
pre code{background:none;color:inherit;padding:0;font-size:.85em}
blockquote{margin:0 0 1em;padding:.1em 0 .1em 1em;border-left:3px solid #2a7ae2;color:#57606a}
img{max-width:100%;height:auto;border-radius:4px}
table{border-collapse:collapse;margin:0 0 1em;font-size:.92em}th,td{border:1px solid #d0d7de;padding:.35em .7em;text-align:left}th{background:#f6f8fa}
a{color:#1d63c4;text-decoration:none}
.hashtag{color:#1d63c4;background:#e8f1fc;border-radius:4px;padding:0 .3em;font-size:.92em}
.wikilink{color:#1d63c4;text-decoration:underline;text-underline-offset:2px}
li:has(>.task-box),li:has(>p>.task-box){list-style:none;margin-left:-1.4em}
.task-box{display:inline-block;width:.9em;height:.9em;margin-right:.45em;vertical-align:-.1em;border:1.5px solid #8c959f;border-radius:3px;position:relative}
.task-box.done{background:#2a7ae2;border-color:#2a7ae2}
.task-box.done::after{content:"";position:absolute;left:.24em;top:.05em;width:.22em;height:.48em;border:solid #fff;border-width:0 .12em .12em 0;transform:rotate(45deg)}
li:has(>.task-box.done){color:#8c959f}
hr{border:none;border-top:1px solid #d0d7de;margin:1.6em 0}
`

/**
 * 인쇄(PDF)용 추가 규칙입니다.
 * 브라우저가 여백에 찍는 머리글(사이트 이름·날짜)과 바닥글(URL·쪽 번호)이 들어갈 자리가 없도록 페이지 여백을 0으로 두고,
 * 모든 쪽에 반복되는 표 머리·바닥(thead·tfoot)으로 위아래 여백을 대신 만듭니다.
 */
const PRINT_CSS = `
@page{size:auto;margin:0}
html,body{background:#fff}
body{max-width:none;margin:0;padding:0 18mm;font-size:10.5pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.print-frame{width:100%;border-collapse:collapse;margin:0;font-size:inherit}
.print-frame>thead>tr>td,.print-frame>tfoot>tr>td,.print-frame>tbody>tr>td{border:none;padding:0;background:none}
.page-space{height:16mm}
h1,h2,h3,h4,h5,h6{break-after:avoid;page-break-after:avoid}
pre,blockquote,img,table:not(.print-frame),li{break-inside:avoid;page-break-inside:avoid}
p{orphans:3;widows:3}
`

export interface HtmlDocumentOptions {
  /** 인쇄(PDF)용 문서로 만듭니다. */
  print?: boolean
  /** 본문 글꼴 스택 (편집기 글꼴) */
  fontStack?: string
  /** 함께 넣을 @font-face 규칙 */
  fontFaceCss?: string
  /** 글꼴 파일 같은 상대 경로를 풀 기준 주소 */
  baseHref?: string
}

export function htmlDocument(title: string, body: string, opts: HtmlDocumentOptions = {}): string {
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    opts.baseHref ? `<base href="${escapeHtml(opts.baseHref)}">` : '',
    `<title>${escapeHtml(title || '제목 없음')}</title>`,
    `<style>${opts.fontFaceCss ?? ''}${EXPORT_CSS}${opts.fontStack ? `:root{--font:${opts.fontStack}}` : ''}${opts.print ? PRINT_CSS : ''}</style>`,
  ].join('')
  const content = opts.print
    ? `<table class="print-frame"><thead><tr><td><div class="page-space"></div></td></tr></thead><tbody><tr><td><article>${body}</article></td></tr></tbody><tfoot><tr><td><div class="page-space"></div></td></tr></tfoot></table>`
    : `<article>${body}</article>`
  return `<!DOCTYPE html><html lang="ko"><head>${head}</head><body>${content}</body></html>`
}

/** 문서에 등록된 @font-face 중 글꼴 스택에 든 글꼴의 규칙을 모읍니다. */
function fontFaceCssFor(stack: string): string {
  const families = new Set(
    stack
      .split(',')
      .map((f) => f.trim().replace(/^["']|["']$/g, '').toLowerCase())
      .filter(Boolean),
  )
  const out: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSFontFaceRule) {
        const family = rule.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '').toLowerCase()
        if (families.has(family)) out.push(rule.cssText)
      }
    }
  }
  return out.join('\n')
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

async function noteBodyHtml(note: Note, text: string): Promise<string> {
  const atts = await db.attachments.where('noteId').equals(note.id).toArray()
  const urls = new Map<string, string>()
  for (const a of atts) urls.set(a.id, await blobToDataUrl(a.blob))
  return renderNoteHtml(text, (id) => urls.get(id))
}

export async function exportNote(note: Note, text: string, format: ExportFormat, fontStack?: string) {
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
  const body = await noteBodyHtml(note, text)
  if (format === 'html') {
    const html = htmlDocument(note.title, body, { fontStack })
    return saveFile(new Blob([html], { type: 'text/html;charset=utf-8' }), `${name}.html`)
  }
  await printHtml(
    htmlDocument(note.title, body, {
      print: true,
      fontStack,
      fontFaceCss: fontStack ? fontFaceCssFor(fontStack) : undefined,
      baseHref: `${location.origin}/`,
    }),
  )
}

/** PDF: 숨긴 iframe에 문서를 그리고 인쇄 대화상자를 엽니다. 대화상자에서 "PDF로 저장"을 고릅니다. */
export async function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  const imgs = Array.from(doc.images)
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))))
  // 글꼴이 늦게 오면 대체 글꼴로 찍히므로 기다립니다. (최대 3초)
  await Promise.race([doc.fonts?.ready, new Promise((r) => setTimeout(r, 3000))])
  iframe.contentWindow?.focus()
  iframe.contentWindow?.print()
  setTimeout(() => iframe.remove(), 60_000)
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
