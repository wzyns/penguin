import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { db, type Note, type TagMeta } from '../db/db'
import { bridge } from '../editor/bridge'
import { tagAncestors, tagKey, wikiTargetCandidates } from '../lib/syntax'

export interface TagNode {
  key: string
  path: string
  name: string
  count: number
  pinned: boolean
  children: TagNode[]
}

interface Data {
  loaded: boolean
  notes: Note[]
  byId: Map<string, Note>
  tagTree: TagNode[]
  pinnedTags: TagNode[]
  tagPaths: string[]
  /** 소문자 제목 → 노트 (휴지통 제외, 최근 수정 우선) */
  byTitle: Map<string, Note>
  /** 다른 노트가 위키 링크로 가리키는 노트 id */
  backlinked: Set<string>
}

const DataContext = createContext<Data | null>(null)

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })

function buildTagTree(notes: Note[], metas: TagMeta[]): { tree: TagNode[]; pinned: TagNode[]; paths: string[] } {
  const metaByKey = new Map(metas.map((m) => [m.key, m]))
  const nodes = new Map<string, TagNode>()
  const roots: TagNode[] = []
  const counts = new Map<string, number>()

  for (const n of notes) {
    if (n.trashed || n.archived) continue
    for (const k of n.tagKeys) counts.set(k, (counts.get(k) ?? 0) + 1)
    for (const tag of n.tags) {
      for (const path of tagAncestors(tag)) {
        const key = tagKey(path)
        if (nodes.has(key)) continue
        const node: TagNode = {
          key,
          path,
          name: path.split('/').pop() ?? path,
          count: 0,
          pinned: !!metaByKey.get(key)?.pinned,
          children: [],
        }
        nodes.set(key, node)
        const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
        if (parentPath) nodes.get(tagKey(parentPath))?.children.push(node)
        else roots.push(node)
      }
    }
  }
  for (const node of nodes.values()) node.count = counts.get(node.key) ?? 0
  const sort = (list: TagNode[]) => {
    list.sort((a, b) => collator.compare(a.name, b.name))
    list.forEach((n) => sort(n.children))
  }
  sort(roots)
  const pinned = [...nodes.values()].filter((n) => n.pinned).sort((a, b) => collator.compare(a.path, b.path))
  return { tree: roots, pinned, paths: [...nodes.values()].map((n) => n.path).sort(collator.compare) }
}

export function DataProvider({ children }: { children: ReactNode }) {
  const notes = useLiveQuery(() => db.notes.toArray(), [])
  const metas = useLiveQuery(() => db.tagMeta.toArray(), [])

  const value = useMemo<Data>(() => {
    const list = notes ?? []
    const { tree, pinned, paths } = buildTagTree(list, metas ?? [])
    const byTitle = new Map<string, Note>()
    for (const n of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (n.trashed || !n.title) continue
      const k = n.title.toLocaleLowerCase()
      if (!byTitle.has(k)) byTitle.set(k, n)
    }
    const backlinked = new Set<string>()
    for (const n of list) {
      if (n.trashed) continue
      for (const l of n.links) {
        const target = byTitle.get(l)
        if (target && target.id !== n.id) backlinked.add(target.id)
      }
    }
    return {
      loaded: notes !== undefined,
      notes: list,
      byId: new Map(list.map((n) => [n.id, n])),
      tagTree: tree,
      pinnedTags: pinned,
      tagPaths: paths,
      byTitle,
      backlinked,
    }
  }, [notes, metas])

  useEffect(() => {
    bridge.getTags = () => value.tagPaths
    bridge.getTitles = () =>
      value.notes
        .filter((n) => !n.trashed && n.title)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((n) => n.title)
        .filter((t, i, arr) => arr.indexOf(t) === i)
  }, [value])

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): Data {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('DataProvider가 없습니다.')
  return ctx
}

/** 위키 링크 대상을 노트와 소제목으로 풀어냅니다. */
export function resolveWikiTarget(data: Data, target: string): { note: Note; heading?: string } | null {
  for (const c of wikiTargetCandidates(target)) {
    const note = data.byTitle.get(c.title.toLocaleLowerCase())
    if (note) return { note, heading: c.heading }
  }
  return null
}

/** 이 노트를 위키 링크로 가리키는 노트 목록 */
export function backlinksOf(data: Data, note: Note): Note[] {
  const title = note.title.toLocaleLowerCase()
  if (!title) return []
  return data.notes.filter(
    (n) =>
      n.id !== note.id &&
      !n.trashed &&
      n.links.some((l) => l === title || l.startsWith(title + '/') || l.startsWith(title + '#')),
  )
}
