import { describe, expect, it } from 'vitest'
import type { Note } from '../db/db'
import { buildNote } from '../db/repo'
import { matchNote, parseQuery } from './search'
import { inSection, sortNotes } from './sections'

const NOW = new Date(2026, 11, 13, 15, 0).getTime()
const DAY = 86_400_000

function note(text: string, extra: Partial<Note> = {}): Note {
  return buildNote(text, { createdAt: NOW, updatedAt: NOW, ...extra })
}

const ctx = { backlinked: new Set<string>() }

describe('검색어 해석', () => {
  it('단어, 구절, 제외어, 태그, 필터', () => {
    const q = parseQuery('사과 "빨간 사과" -바나나 #과일 -#채소 @todo @last7days @date(2026-12)', NOW)
    expect(q.terms).toEqual(['사과'])
    expect(q.phrases).toEqual(['빨간 사과'])
    expect(q.excludes).toEqual(['바나나'])
    expect(q.tags).toEqual(['과일'])
    expect(q.excludeTags).toEqual(['채소'])
    expect([...q.filters]).toEqual(['todo'])
    expect(q.dates).toHaveLength(2)
  })

  it('여러 단어 태그를 하나로 읽습니다', () => {
    expect(parseQuery('#여러 단어#', NOW).tags).toEqual(['여러 단어'])
  })
})

describe('노트 찾기', () => {
  const a = note('# 사과 노트\n빨간 사과는 맛있다 #과일\n- [ ] 사기')
  const b = note('# 바나나\n노란 바나나 #과일 #채소', { updatedAt: NOW - 10 * DAY, pinned: true })
  const c = note('# 메모\n![](attachment:x)\n`code`', { createdAt: NOW - 400 * DAY, updatedAt: NOW - 400 * DAY })
  const all = [a, b, c]
  const find = (q: string) => all.filter((n) => matchNote(n, parseQuery(q, NOW), ctx)).map((n) => n.title)

  it('단어·구절·제외어', () => {
    expect(find('사과')).toEqual(['사과 노트'])
    expect(find('"노란 바나나"')).toEqual(['바나나'])
    expect(find('-사과')).toEqual(['바나나', '메모'])
  })

  it('태그와 필터', () => {
    expect(find('#과일 -#채소')).toEqual(['사과 노트'])
    expect(find('@todo')).toEqual(['사과 노트'])
    expect(find('@images @code')).toEqual(['메모'])
    expect(find('@pinned')).toEqual(['바나나'])
    expect(find('@untagged')).toEqual(['메모'])
    expect(find('바나나 @title')).toEqual(['바나나'])
  })

  it('날짜', () => {
    expect(find('@today')).toEqual(['사과 노트'])
    expect(find('@last14days')).toEqual(['사과 노트', '바나나'])
    expect(find('@date(<2026)')).toEqual(['메모'])
    expect(find('@cdate(2025)')).toEqual(['메모'])
  })
})

describe('사이드바 구역과 정렬', () => {
  it('보관·휴지통 노트는 일반 목록에서 빠집니다', () => {
    const n = note('# x #t')
    expect(inSection(n, { kind: 'notes' }, NOW)).toBe(true)
    expect(inSection({ ...n, archived: true }, { kind: 'notes' }, NOW)).toBe(false)
    expect(inSection({ ...n, archived: true }, { kind: 'archive' }, NOW)).toBe(true)
    expect(inSection({ ...n, trashed: true }, { kind: 'tag', path: 't' }, NOW)).toBe(false)
    expect(inSection(n, { kind: 'tag', path: 'T' }, NOW)).toBe(true)
  })

  it('고정한 노트를 먼저, 그다음 수정일 순으로 정렬합니다', () => {
    const x = note('# x', { updatedAt: 3 })
    const y = note('# y', { updatedAt: 2, pinned: true })
    const z = note('# z', { updatedAt: 1 })
    expect(sortNotes([z, x, y], 'updatedAt', 'desc', true).map((n) => n.title)).toEqual(['y', 'x', 'z'])
    expect(sortNotes([z, x, y], 'title', 'asc', false).map((n) => n.title)).toEqual(['x', 'y', 'z'])
  })
})
