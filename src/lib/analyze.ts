import type { SyntaxNode, Tree } from '@lezer/common'
import { bearParser, normalizeTag, parseWikiTarget, tagAncestors, tagKey } from './syntax'

export const ATTACHMENT_SCHEME = 'attachment:'

export interface NoteDerived {
  title: string
  preview: string
  tags: string[]
  tagKeys: string[]
  links: string[]
  todoOpen: number
  todoDone: number
  hasCode: boolean
  images: string[]
  files: string[]
  hasWikilinks: boolean
}

export interface Heading {
  level: number
  text: string
  from: number
}

export function parseTree(text: string): Tree {
  return bearParser.parse(text)
}

/** 마크업을 걷어 낸 한 줄 문자열을 만듭니다. 목록 미리보기와 제목에 씁니다. */
export function plainLine(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/^\s*>+\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|==|~~)(.+?)\1/g, '$2')
    .replace(/([*_~])(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!~=|])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

const isCodeFence = (line: string) => /^\s{0,3}(```|~~~)/.test(line)
const isRule = (line: string) => /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)

export function extractTitle(text: string): string {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    return plainLine(line).slice(0, 200)
  }
  return ''
}

export function extractPreview(text: string, maxLength = 280): string {
  const lines = text.split('\n')
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  i++ // 제목 줄 건너뛰기
  const parts: string[] = []
  let len = 0
  let inFence = false
  for (; i < lines.length && len < maxLength; i++) {
    const line = lines[i]
    if (isCodeFence(line)) {
      inFence = !inFence
      continue
    }
    if (isRule(line) || /^\s*\|?\s*:?-{3,}/.test(line)) continue
    const p = inFence ? line.trim() : plainLine(line.replace(/\|/g, ' '))
    if (!p) continue
    parts.push(p)
    len += p.length + 1
  }
  return parts.join(' ').slice(0, maxLength)
}

function urlOf(node: SyntaxNode, text: string): string | null {
  const url = node.getChild('URL')
  return url ? text.slice(url.from, url.to) : null
}

export function analyzeNote(text: string): NoteDerived {
  const tree = parseTree(text)
  const tagByKey = new Map<string, string>()
  const links = new Set<string>()
  const images: string[] = []
  const files: string[] = []
  let todoOpen = 0
  let todoDone = 0
  let hasCode = false
  let hasWikilinks = false

  tree.iterate({
    enter(ref) {
      switch (ref.name) {
        case 'Hashtag': {
          const path = normalizeTag(text.slice(ref.from, ref.to))
          if (path && !tagByKey.has(tagKey(path))) tagByKey.set(tagKey(path), path)
          return false
        }
        case 'WikiLink': {
          hasWikilinks = true
          const { target } = parseWikiTarget(text.slice(ref.from + 2, ref.to - 2))
          if (target) links.add(target.toLocaleLowerCase())
          return false
        }
        case 'TaskMarker': {
          const mark = text.slice(ref.from, ref.to)
          if (/x/i.test(mark)) todoDone++
          else todoOpen++
          return false
        }
        case 'FencedCode':
        case 'InlineCode':
          hasCode = true
          return false
        case 'Image': {
          const url = urlOf(ref.node, text)
          if (url) images.push(url.startsWith(ATTACHMENT_SCHEME) ? url : url)
          return false
        }
        case 'Link': {
          const url = urlOf(ref.node, text)
          if (url?.startsWith(ATTACHMENT_SCHEME)) files.push(url)
          return undefined
        }
      }
      return undefined
    },
  })

  const tags = [...tagByKey.values()].sort((a, b) => a.localeCompare(b))
  const keySet = new Set<string>()
  for (const tag of tags) for (const anc of tagAncestors(tag)) keySet.add(tagKey(anc))

  return {
    title: extractTitle(text),
    preview: extractPreview(text),
    tags,
    tagKeys: [...keySet],
    links: [...links],
    todoOpen,
    todoDone,
    hasCode,
    images,
    files,
    hasWikilinks,
  }
}

export function extractHeadings(text: string): Heading[] {
  const tree = parseTree(text)
  const out: Heading[] = []
  tree.iterate({
    enter(ref) {
      const m = /^ATXHeading(\d)$/.exec(ref.name)
      if (m) {
        out.push({ level: Number(m[1]), text: plainLine(text.slice(ref.from, ref.to)), from: ref.from })
        return false
      }
      if (ref.name === 'FencedCode') return false
      return undefined
    },
  })
  return out
}

export interface NoteStats {
  words: number
  characters: number
  charactersNoSpaces: number
  paragraphs: number
  readingMinutes: number
}

export function noteStats(text: string): NoteStats {
  const plain = text
    .split('\n')
    .map((l) => (isCodeFence(l) ? '' : plainLine(l)))
    .filter(Boolean)
  const joined = plain.join('\n')
  const words = joined.split(/\s+/).filter(Boolean).length
  return {
    words,
    characters: joined.replace(/\n/g, '').length,
    charactersNoSpaces: joined.replace(/\s/g, '').length,
    paragraphs: plain.length,
    readingMinutes: Math.max(1, Math.round(words / 200)),
  }
}

/** 노트 본문에서 태그 경로가 일치하는(하위 태그 포함) 태그 노드의 위치를 찾습니다. */
export function findTagRanges(text: string, path: string): { from: number; to: number; path: string }[] {
  const key = tagKey(path)
  const out: { from: number; to: number; path: string }[] = []
  parseTree(text).iterate({
    enter(ref) {
      if (ref.name !== 'Hashtag') return undefined
      const p = normalizeTag(text.slice(ref.from, ref.to))
      const k = tagKey(p)
      if (k === key || k.startsWith(key + '/')) out.push({ from: ref.from, to: ref.to, path: p })
      return false
    },
  })
  return out
}

/** 태그 경로를 본문에 쓸 문자열로 만듭니다. 공백이 있으면 `#여러 단어#` 형식을 씁니다. */
export function formatTag(path: string): string {
  return /\s/.test(path) ? `#${path}#` : `#${path}`
}

/** 태그 이름 바꾸기: `old`와 그 하위 태그를 `next`로 바꾼 본문을 돌려줍니다. */
export function renameTagInText(text: string, oldPath: string, newPath: string): string {
  const ranges = findTagRanges(text, oldPath)
  if (!ranges.length) return text
  let out = text
  for (const r of ranges.reverse()) {
    const rest = r.path.slice(oldPath.length)
    out = out.slice(0, r.from) + formatTag(newPath + rest) + out.slice(r.to)
  }
  return out
}

/** 태그 삭제: 본문에서 `path`와 그 하위 태그를 지웁니다. */
export function removeTagFromText(text: string, path: string): string {
  const ranges = findTagRanges(text, path)
  if (!ranges.length) return text
  let out = text
  for (const r of ranges.reverse()) {
    let from = r.from
    let to = r.to
    if (out[to] === ' ') to++
    else if (from > 0 && out[from - 1] === ' ') from--
    out = out.slice(0, from) + out.slice(to)
  }
  // 태그만 있던 줄이 비면 정리합니다.
  return out.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, text.endsWith('\n') ? '\n' : '')
}

/** 체크리스트 항목의 완료 상태를 바꾼 본문을 돌려줍니다. (`pos`는 `[ ]` 시작 위치) */
export function toggleTaskAt(text: string, pos: number): string {
  const mark = text.slice(pos, pos + 3)
  if (mark === '[ ]') return text.slice(0, pos) + '[x]' + text.slice(pos + 3)
  if (/^\[[xX]\]$/.test(mark)) return text.slice(0, pos) + '[ ]' + text.slice(pos + 3)
  return text
}
