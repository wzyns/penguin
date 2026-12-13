import { useMemo } from 'react'
import type { Note } from '../db/db'
import { highlightTerms, isEmptyQuery, matchNote, parseQuery } from '../lib/search'
import { inSection, sortNotes } from '../lib/sections'
import { useData } from './data'
import { useSettings } from './settings'
import { useUI } from './ui'

/** 현재 사이드바 항목과 검색어에 맞는 노트 목록(정렬 포함)입니다. */
export function useVisibleNotes(): { notes: Note[]; terms: string[]; searching: boolean } {
  const { notes, backlinked } = useData()
  const section = useUI((s) => s.section)
  const search = useUI((s) => s.search)
  const sortBy = useSettings((s) => s.sortBy)
  const sortDir = useSettings((s) => s.sortDir)
  const pinnedOnTop = useSettings((s) => s.pinnedOnTop)

  return useMemo(() => {
    const now = Date.now()
    const q = parseQuery(search, now)
    const searching = !isEmptyQuery(q)
    const filtered = notes.filter((n) => inSection(n, section, now) && (!searching || matchNote(n, q, { backlinked })))
    return { notes: sortNotes(filtered, sortBy, sortDir, pinnedOnTop, section), terms: highlightTerms(q), searching }
  }, [notes, backlinked, section, search, sortBy, sortDir, pinnedOnTop])
}
