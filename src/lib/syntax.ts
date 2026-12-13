import {
  Autolink,
  InlineContext,
  parser as commonmarkParser,
  Strikethrough,
  Table,
  TaskList,
  type MarkdownConfig,
} from '@lezer/markdown'
import { Tag, tags as t } from '@lezer/highlight'

/**
 * Bear 2 마크업 문법 확장입니다.
 *
 * - `==하이라이트==`, `~밑줄~`, `~~취소선~~`
 * - `#태그`, `#중첩/태그`, `#여러 단어 태그#`
 * - `[[위키 링크]]`, `[[노트 제목|별칭]]`
 *
 * 편집기(CodeMirror)와 데이터 계층(제목·태그·링크 추출)이 같은 파서를 쓰므로
 * 화면에 보이는 태그와 저장되는 태그가 항상 일치합니다.
 */

export const bearTags = {
  highlight: Tag.define(),
  underline: Tag.define(),
  hashtag: Tag.define(),
  wikilink: Tag.define(),
}

const Punctuation = /[\p{S}\p{P}]/u
const isSpaceChar = (s: string) => /\s|^$/.test(s)

function flanking(cx: InlineContext, from: number, to: number) {
  const before = cx.slice(from - 1, from)
  const after = cx.slice(to, to + 1)
  const sBefore = isSpaceChar(before)
  const sAfter = isSpaceChar(after)
  const pBefore = Punctuation.test(before)
  const pAfter = Punctuation.test(after)
  return {
    open: !sAfter && (!pAfter || sBefore || pBefore),
    close: !sBefore && (!pBefore || sAfter || pAfter),
  }
}

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }
const UnderlineDelim = { resolve: 'Underline', mark: 'UnderlineMark' }

const EQ = 61
const TILDE = 126
const HASH = 35
const BRACKET_OPEN = 91

export const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight', style: { 'Highlight/...': bearTags.highlight } },
    { name: 'HighlightMark', style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== EQ || cx.char(pos + 1) !== EQ || cx.char(pos + 2) === EQ) return -1
        const { open, close } = flanking(cx, pos, pos + 2)
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, open, close)
      },
      after: 'Emphasis',
    },
  ],
}

export const Underline: MarkdownConfig = {
  defineNodes: [
    { name: 'Underline', style: { 'Underline/...': bearTags.underline } },
    { name: 'UnderlineMark', style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Underline',
      parse(cx, next, pos) {
        if (next !== TILDE || cx.char(pos + 1) === TILDE) return -1
        if (pos > cx.offset && cx.char(pos - 1) === TILDE) return -1
        const { open, close } = flanking(cx, pos, pos + 1)
        return cx.addDelimiter(UnderlineDelim, pos, pos + 1, open, close)
      },
      after: 'Emphasis',
    },
  ],
}

const TAG_TRAILING_PUNCT = /[.,;:!?'"’”)\]}…/]+$/u

/**
 * `#` 위치에서 시작하는 태그의 끝 위치(문서 기준)를 돌려줍니다. 태그가 아니면 -1입니다.
 * `line`은 `#` 바로 다음부터 줄 끝까지의 문자열입니다.
 */
export function matchHashtag(line: string): { length: number; multiword: boolean } | null {
  if (!line || /[\s#]/.test(line[0])) return null
  // 여러 단어 태그: `#여러 단어 태그#` (닫는 # 앞은 공백이 아니고, 뒤는 공백이나 줄 끝)
  const closeIdx = line.indexOf('#', 1)
  if (closeIdx > 0) {
    const inner = line.slice(0, closeIdx)
    const after = line[closeIdx + 1]
    if (/\s/.test(inner) && !/\s/.test(line[closeIdx - 1]) && (after === undefined || /\s/.test(after))) {
      return { length: closeIdx + 1, multiword: true }
    }
  }
  const simple = /^[^\s#]+/.exec(line)
  if (!simple) return null
  const text = simple[0].replace(TAG_TRAILING_PUNCT, '')
  if (!text || /^\d+$/.test(text)) return null
  return { length: text.length, multiword: false }
}

export const Hashtag: MarkdownConfig = {
  defineNodes: [
    { name: 'Hashtag', style: bearTags.hashtag },
    { name: 'HashtagMark', style: bearTags.hashtag },
  ],
  parseInline: [
    {
      name: 'Hashtag',
      parse(cx, next, pos) {
        if (next !== HASH) return -1
        if (pos > cx.offset) {
          const prev = cx.slice(pos - 1, pos)
          if (!/[\s(]/.test(prev)) return -1
        }
        const rest = cx.slice(pos + 1, cx.end)
        const nl = rest.indexOf('\n')
        const line = nl < 0 ? rest : rest.slice(0, nl)
        const m = matchHashtag(line)
        if (!m) return -1
        const end = pos + 1 + m.length
        const children = [cx.elt('HashtagMark', pos, pos + 1)]
        if (m.multiword) children.push(cx.elt('HashtagMark', end - 1, end))
        return cx.addElement(cx.elt('Hashtag', pos, end, children))
      },
      before: 'Emphasis',
    },
  ],
}

export const WikiLink: MarkdownConfig = {
  defineNodes: [
    { name: 'WikiLink', style: bearTags.wikilink },
    { name: 'WikiLinkMark', style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: 'WikiLink',
      parse(cx, next, pos) {
        if (next !== BRACKET_OPEN || cx.char(pos + 1) !== BRACKET_OPEN) return -1
        const m = /^([^[\]\n]+)\]\]/.exec(cx.slice(pos + 2, cx.end))
        if (!m) return -1
        const end = pos + 2 + m[0].length
        return cx.addElement(
          cx.elt('WikiLink', pos, end, [cx.elt('WikiLinkMark', pos, pos + 2), cx.elt('WikiLinkMark', end - 2, end)]),
        )
      },
      before: 'Link',
    },
  ],
}

/** Bear에 없는 CommonMark 문법을 끕니다. (세텍스트 제목, 들여쓰기 코드, HTML) */
export const BearBlocks: MarkdownConfig = {
  remove: ['SetextHeading', 'IndentedCode', 'HTMLBlock', 'HTMLTag'],
}

export const bearExtensions = [BearBlocks, Table, TaskList, Strikethrough, Autolink, Highlight, Underline, Hashtag, WikiLink]

export const bearParser = commonmarkParser.configure(bearExtensions)

/**
 * `[[제목|별칭]]` 형식의 위키 링크 안쪽 문자열을 대상과 별칭으로 나눕니다.
 * 소제목 링크(`[[제목/소제목]]`, `[[제목#소제목]]`)는 노트 제목을 알아야 정확히 나눌 수 있으므로
 * {@link wikiTargetCandidates}로 후보를 만든 뒤 데이터 계층에서 고릅니다.
 */
export function parseWikiTarget(inner: string): { target: string; alias?: string } {
  const bar = inner.indexOf('|')
  if (bar < 0) return { target: inner.trim() }
  return { target: inner.slice(0, bar).trim(), alias: inner.slice(bar + 1).trim() || undefined }
}

/** 위키 링크 대상에서 가능한 (노트 제목, 소제목) 조합을 우선순위 순서로 돌려줍니다. */
export function wikiTargetCandidates(target: string): { title: string; heading?: string }[] {
  const out: { title: string; heading?: string }[] = [{ title: target }]
  for (const sep of ['#', '/']) {
    const idx = target.lastIndexOf(sep)
    if (idx > 0 && idx < target.length - 1) {
      out.push({ title: target.slice(0, idx).trim(), heading: target.slice(idx + 1).trim() })
    }
  }
  return out
}

/** 태그 노드 문자열(`#a/b`, `#여러 단어#`)을 태그 경로로 바꿉니다. 대소문자는 유지합니다. */
export function normalizeTag(raw: string): string {
  let s = raw.startsWith('#') ? raw.slice(1) : raw
  if (s.endsWith('#')) s = s.slice(0, -1)
  return s
    .split('/')
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('/')
}

/** 태그 비교용 키입니다. Bear처럼 태그는 대소문자를 구분하지 않습니다. */
export const tagKey = (path: string) => path.toLocaleLowerCase()

/** `a/b/c` → `['a', 'a/b', 'a/b/c']` */
export function tagAncestors(path: string): string[] {
  const parts = path.split('/')
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}
