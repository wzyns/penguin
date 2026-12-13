import type { Note } from '../db/db'
import { DAY, startOfDay } from './dates'
import { matchHashtag, normalizeTag, tagKey } from './syntax'

/**
 * Bear 검색 문법을 해석합니다.
 *
 * - 단어 여러 개: 모두 포함(AND), `"정확한 구절"`, `-제외어`
 * - `#태그`, `-#태그`
 * - `@todo` `@done` `@task` `@tagged` `@untagged` `@pinned` `@images` `@files` `@attachments`
 *   `@code` `@locked` `@title` `@untitled` `@wikilinks` `@backlinks` `@empty`
 * - 수정일: `@today` `@yesterday` `@last7days` `@date(2026-12-01)` `@date(>2026-11)` `@date(<2026)`
 * - 생성일: `@ctoday` `@cyesterday` `@clast7days` `@cdate(...)`
 */

export const SEARCH_FILTERS = [
  'todo',
  'done',
  'task',
  'tagged',
  'untagged',
  'pinned',
  'images',
  'files',
  'attachments',
  'code',
  'locked',
  'title',
  'untitled',
  'wikilinks',
  'backlinks',
  'empty',
] as const

export type SearchFilter = (typeof SEARCH_FILTERS)[number]

export interface DateRange {
  field: 'updatedAt' | 'createdAt'
  from: number
  to: number
}

export interface ParsedQuery {
  terms: string[]
  phrases: string[]
  excludes: string[]
  tags: string[]
  excludeTags: string[]
  filters: Set<SearchFilter>
  dates: DateRange[]
}

export const isEmptyQuery = (q: ParsedQuery) =>
  !q.terms.length && !q.phrases.length && !q.excludes.length && !q.tags.length && !q.excludeTags.length && !q.filters.size && !q.dates.length

function tokenize(input: string): string[] {
  const tokens: string[] = []
  let i = 0
  while (i < input.length) {
    if (/\s/.test(input[i])) {
      i++
      continue
    }
    const start = i
    const j = input[i] === '-' && i + 1 < input.length && !/\s/.test(input[i + 1]) ? i + 1 : i
    if (input[j] === '"') {
      const close = input.indexOf('"', j + 1)
      i = close < 0 ? input.length : close + 1
      tokens.push(input.slice(start, i))
      continue
    }
    if (input[j] === '#') {
      const m = matchHashtag(input.slice(j + 1))
      if (m?.multiword) {
        i = j + 1 + m.length
        tokens.push(input.slice(start, i))
        continue
      }
    }
    let k = j
    while (k < input.length && !/\s/.test(input[k])) k++
    tokens.push(input.slice(start, k))
    i = k
  }
  return tokens
}

function parseDateSpec(spec: string, now: number): { from: number; to: number } | null {
  const s = spec.trim().toLowerCase()
  const today = startOfDay(now)
  if (s === 'today') return { from: today, to: today + DAY }
  if (s === 'yesterday') return { from: today - DAY, to: today }
  let op: '<' | '>' | '' = ''
  let rest = s
  if (s.startsWith('<') || s.startsWith('>')) {
    op = s[0] as '<' | '>'
    rest = s.slice(1).trim()
  }
  const m = /^(\d{4})(?:[-./](\d{1,2}))?(?:[-./](\d{1,2}))?$/.exec(rest)
  if (!m) return null
  const y = Number(m[1])
  const mo = m[2] ? Number(m[2]) - 1 : null
  const d = m[3] ? Number(m[3]) : null
  const start = new Date(y, mo ?? 0, d ?? 1).getTime()
  const end =
    d !== null ? new Date(y, mo!, d + 1).getTime() : mo !== null ? new Date(y, mo + 1, 1).getTime() : new Date(y + 1, 0, 1).getTime()
  if (op === '<') return { from: -Infinity, to: start }
  if (op === '>') return { from: end, to: Infinity }
  return { from: start, to: end }
}

export function parseQuery(input: string, now = Date.now()): ParsedQuery {
  const q: ParsedQuery = { terms: [], phrases: [], excludes: [], tags: [], excludeTags: [], filters: new Set(), dates: [] }
  for (const token of tokenize(input)) {
    const neg = token.startsWith('-') && token.length > 1
    const body = neg ? token.slice(1) : token
    if (body.startsWith('"')) {
      const phrase = body.replace(/^"|"$/g, '').toLocaleLowerCase()
      if (!phrase) continue
      ;(neg ? q.excludes : q.phrases).push(phrase)
      continue
    }
    if (body.startsWith('#') && body.length > 1) {
      const key = tagKey(normalizeTag(body))
      if (key) (neg ? q.excludeTags : q.tags).push(key)
      continue
    }
    if (body.startsWith('@')) {
      const name = body.slice(1).toLowerCase()
      const created = /^c(today|yesterday|last\d+days|date\()/.test(name)
      const field = created ? 'createdAt' : 'updatedAt'
      const n = created ? name.slice(1) : name
      if (n === 'today' || n === 'yesterday') {
        q.dates.push({ field, ...parseDateSpec(n, now)! })
        continue
      }
      const last = /^last(\d+)days$/.exec(n)
      if (last) {
        q.dates.push({ field, from: startOfDay(now) - (Number(last[1]) - 1) * DAY, to: Infinity })
        continue
      }
      const date = /^date\((.*)\)$/.exec(n)
      if (date) {
        const range = parseDateSpec(date[1], now)
        if (range) q.dates.push({ field, ...range })
        continue
      }
      if ((SEARCH_FILTERS as readonly string[]).includes(n)) {
        q.filters.add(n as SearchFilter)
        continue
      }
    }
    const term = body.toLocaleLowerCase()
    ;(neg ? q.excludes : q.terms).push(term)
  }
  return q
}

export interface SearchContext {
  /** 다른 노트가 위키 링크로 가리키는 노트 id 집합 (@backlinks) */
  backlinked: Set<string>
}

export function matchNote(note: Note, q: ParsedQuery, ctx: SearchContext): boolean {
  for (const f of q.filters) {
    switch (f) {
      case 'todo':
        if (!note.todoOpen) return false
        break
      case 'done':
        if (!note.todoDone) return false
        break
      case 'task':
        if (!note.todoOpen && !note.todoDone) return false
        break
      case 'tagged':
        if (!note.tags.length) return false
        break
      case 'untagged':
        if (note.tags.length) return false
        break
      case 'pinned':
        if (!note.pinned) return false
        break
      case 'images':
        if (!note.images.length) return false
        break
      case 'files':
        if (!note.files.length) return false
        break
      case 'attachments':
        if (!note.images.length && !note.files.length) return false
        break
      case 'code':
        if (!note.hasCode) return false
        break
      case 'locked':
        if (!note.locked) return false
        break
      case 'untitled':
        if (note.title) return false
        break
      case 'wikilinks':
        if (!note.hasWikilinks) return false
        break
      case 'backlinks':
        if (!ctx.backlinked.has(note.id)) return false
        break
      case 'empty':
        if (note.text.trim() || note.locked) return false
        break
      case 'title':
        break
    }
  }
  for (const d of q.dates) {
    const v = note[d.field]
    if (v < d.from || v >= d.to) return false
  }
  for (const t of q.tags) if (!note.tagKeys.includes(t)) return false
  for (const t of q.excludeTags) if (note.tagKeys.includes(t)) return false

  if (!q.terms.length && !q.phrases.length && !q.excludes.length) return true
  const hay = (q.filters.has('title') ? note.title : `${note.title}\n${note.text}`).toLocaleLowerCase()
  for (const t of q.terms) if (!hay.includes(t)) return false
  for (const p of q.phrases) if (!hay.includes(p)) return false
  for (const e of q.excludes) if (hay.includes(e)) return false
  return true
}

/** 목록·편집기에서 강조할 검색어입니다. */
export function highlightTerms(q: ParsedQuery): string[] {
  return [...q.terms, ...q.phrases].filter((t) => t.length > 0)
}
