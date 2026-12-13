import { syntaxTree } from '@codemirror/language'
import { Facet, StateEffect, type EditorState, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { attachmentUrl, attachmentUrlSync } from '../db/repo'
import { ATTACHMENT_SCHEME } from '../lib/analyze'
import { normalizeTag, parseWikiTarget } from '../lib/syntax'
import { bridge } from './bridge'

/** Bear 2의 "마크다운 숨기기" 설정입니다. 켜면 커서가 없는 곳의 마크업 기호를 감춥니다. */
export const hideMarkdownFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
})

/** 첨부 이미지가 늦게 로드된 뒤 다시 그리도록 알립니다. */
export const refreshPreview = StateEffect.define<null>()

const hidden = Decoration.replace({})

// ---------- 위젯 ----------

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = 'cm-task-box'
    el.setAttribute('role', 'checkbox')
    el.setAttribute('aria-checked', String(this.checked))
    el.dataset.checked = String(this.checked)
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    el.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      toggleTaskAtDOM(view, el)
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

function toggleTaskAtDOM(view: EditorView, el: HTMLElement) {
  const pos = view.posAtDOM(el)
  const line = view.state.doc.lineAt(pos)
  const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(line.text)
  if (!m) return
  const at = line.from + m[1].length
  view.dispatch({
    changes: { from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' },
    userEvent: 'input.toggle-task',
  })
}

const BULLETS = ['•', '◦', '▪']

class BulletWidget extends WidgetType {
  constructor(readonly symbol: string) {
    super()
  }
  eq(other: BulletWidget) {
    return other.symbol === this.symbol
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-bullet'
    el.textContent = this.symbol
    return el
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly alt: string,
  ) {
    super()
  }
  eq(other: ImageWidget) {
    return other.url === this.url && other.alt === this.alt
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span')
    wrap.className = 'cm-image'
    const img = document.createElement('img')
    img.alt = this.alt
    img.draggable = false
    img.addEventListener('load', () => view.requestMeasure())
    const src = resolveImageUrl(this.url)
    if (src) img.src = src
    else if (this.url.startsWith(ATTACHMENT_SCHEME)) {
      attachmentUrl(this.url.slice(ATTACHMENT_SCHEME.length)).then((u) => {
        if (u) img.src = u
        else wrap.classList.add('cm-image-missing')
      })
    }
    img.addEventListener('click', (e) => {
      e.preventDefault()
      if (img.src) bridge.openImage(img.src)
    })
    wrap.appendChild(img)
    return wrap
  }
  get estimatedHeight() {
    return 200
  }
  ignoreEvent(e: Event) {
    return e.type !== 'mousedown'
  }
}

function resolveImageUrl(url: string): string | null {
  if (url.startsWith(ATTACHMENT_SCHEME)) return attachmentUrlSync(url.slice(ATTACHMENT_SCHEME.length))
  return url
}

class FileWidget extends WidgetType {
  constructor(
    readonly id: string,
    readonly name: string,
  ) {
    super()
  }
  eq(other: FileWidget) {
    return other.id === this.id && other.name === this.name
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-file'
    el.textContent = this.name || '첨부 파일'
    el.title = this.name
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      bridge.openAttachment(this.id)
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

// ---------- 장식 계산 ----------

interface Ctx {
  state: EditorState
  hide: boolean
  out: Range<Decoration>[]
  atomic: Range<Decoration>[]
  touches: (from: number, to: number) => boolean
  cursorOnLine: (pos: number) => boolean
  vpFrom: number
  vpTo: number
  lineDecos: Set<string>
}

function lineDeco(ctx: Ctx, pos: number, cls: string) {
  const line = ctx.state.doc.lineAt(pos)
  const key = `${line.from}:${cls}`
  if (ctx.lineDecos.has(key)) return
  ctx.lineDecos.add(key)
  ctx.out.push(Decoration.line({ class: cls }).range(line.from))
}

function eachLine(ctx: Ctx, from: number, to: number, fn: (lineFrom: number, index: number, last: boolean) => void) {
  const doc = ctx.state.doc
  const first = doc.lineAt(Math.max(from, 0))
  const lastLine = doc.lineAt(Math.min(to, doc.length))
  for (let n = first.number; n <= lastLine.number; n++) {
    const line = doc.line(n)
    if (line.to < ctx.vpFrom || line.from > ctx.vpTo) continue
    fn(line.from, n - first.number, n === lastLine.number)
  }
}

function hideMarks(ctx: Ctx, node: SyntaxNode, markName: string) {
  for (const m of node.getChildren(markName)) ctx.out.push(hidden.range(m.from, m.to))
}

function listDepth(node: SyntaxNode): number {
  let depth = 0
  for (let p = node.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') depth++
  return depth
}

function handleNode(ctx: Ctx, node: SyntaxNode): boolean | void {
  const { state, hide } = ctx
  const name = node.name

  if (name.startsWith('ATXHeading')) {
    const level = Number(name.slice(10)) || 1
    lineDeco(ctx, node.from, `cm-heading cm-h${level}`)
    if (hide && !ctx.cursorOnLine(node.from)) {
      for (const m of node.getChildren('HeaderMark')) {
        const end = state.sliceDoc(m.to, m.to + 1) === ' ' ? m.to + 1 : m.to
        const start = m.from > node.from && state.sliceDoc(m.from - 1, m.from) === ' ' ? m.from - 1 : m.from
        ctx.out.push(hidden.range(m.from === node.from ? m.from : start, m.from === node.from ? end : m.to))
      }
    } else {
      for (const m of node.getChildren('HeaderMark')) {
        if (m.from === node.from) ctx.out.push(Decoration.mark({ class: 'cm-header-mark' }).range(m.from, m.to))
      }
    }
    return
  }

  switch (name) {
    case 'Emphasis':
    case 'StrongEmphasis':
      if (hide && !ctx.touches(node.from, node.to)) hideMarks(ctx, node, 'EmphasisMark')
      return
    case 'Strikethrough':
      if (hide && !ctx.touches(node.from, node.to)) hideMarks(ctx, node, 'StrikethroughMark')
      return
    case 'Highlight':
      if (hide && !ctx.touches(node.from, node.to)) hideMarks(ctx, node, 'HighlightMark')
      return
    case 'Underline':
      if (hide && !ctx.touches(node.from, node.to)) hideMarks(ctx, node, 'UnderlineMark')
      return
    case 'InlineCode':
      if (hide && !ctx.touches(node.from, node.to)) hideMarks(ctx, node, 'CodeMark')
      return
    case 'Escape':
      if (hide && !ctx.touches(node.from, node.to)) ctx.out.push(hidden.range(node.from, node.from + 1))
      return false

    case 'Hashtag': {
      const path = normalizeTag(state.sliceDoc(node.from, node.to))
      ctx.out.push(Decoration.mark({ class: 'cm-hashtag', attributes: { 'data-tag': path } }).range(node.from, node.to))
      return false
    }

    case 'WikiLink': {
      const inner = state.sliceDoc(node.from + 2, node.to - 2)
      const { target, alias } = parseWikiTarget(inner)
      const reveal = !hide || ctx.touches(node.from, node.to)
      let textFrom = node.from + 2
      if (alias && !reveal) {
        textFrom = node.from + 2 + inner.indexOf('|') + 1
        ctx.out.push(hidden.range(node.from, textFrom))
      } else if (!reveal) {
        ctx.out.push(hidden.range(node.from, node.from + 2))
      }
      if (!reveal) ctx.out.push(hidden.range(node.to - 2, node.to))
      if (node.to - 2 > textFrom) {
        ctx.out.push(
          Decoration.mark({ class: 'cm-wikilink', attributes: { 'data-target': target } }).range(textFrom, node.to - 2),
        )
      }
      return false
    }

    case 'Image': {
      if (ctx.touches(node.from, node.to)) return false
      const url = node.getChild('URL')
      if (!url) return false
      const src = state.sliceDoc(url.from, url.to)
      const marks = node.getChildren('LinkMark')
      const alt = marks.length >= 2 ? state.sliceDoc(marks[0].to, marks[1].from) : ''
      ctx.out.push(Decoration.replace({ widget: new ImageWidget(src, alt) }).range(node.from, node.to))
      return false
    }

    case 'Link': {
      const url = node.getChild('URL')
      const marks = node.getChildren('LinkMark')
      if (!url || marks.length < 2) return
      const href = state.sliceDoc(url.from, url.to)
      const textFrom = marks[0].to
      const textTo = marks[1].from
      if (href.startsWith(ATTACHMENT_SCHEME)) {
        if (ctx.touches(node.from, node.to)) return false
        const id = href.slice(ATTACHMENT_SCHEME.length)
        ctx.out.push(
          Decoration.replace({ widget: new FileWidget(id, state.sliceDoc(textFrom, textTo)) }).range(node.from, node.to),
        )
        return false
      }
      if (textTo > textFrom) {
        ctx.out.push(Decoration.mark({ class: 'cm-link-text', attributes: { 'data-url': href } }).range(textFrom, textTo))
      }
      if (hide && !ctx.touches(node.from, node.to) && textTo > textFrom) {
        ctx.out.push(hidden.range(node.from, textFrom))
        ctx.out.push(hidden.range(textTo, node.to))
      }
      return false
    }

    case 'URL': {
      // 맨 URL(자동 링크)
      const parent = node.parent?.name
      if (parent === 'Link' || parent === 'Image') return
      const href = state.sliceDoc(node.from, node.to)
      ctx.out.push(
        Decoration.mark({ class: 'cm-link-text cm-autolink', attributes: { 'data-url': href } }).range(node.from, node.to),
      )
      return
    }

    case 'Task': {
      const item = node.parent
      const listMark = item?.getChild('ListMark')
      const marker = node.getChild('TaskMarker')
      if (!listMark || !marker) return
      const checked = /x/i.test(state.sliceDoc(marker.from, marker.to))
      const deco = Decoration.replace({ widget: new CheckboxWidget(checked) }).range(listMark.from, marker.to)
      ctx.out.push(deco)
      ctx.atomic.push(deco)
      lineDeco(ctx, listMark.from, checked ? 'cm-task cm-task-done' : 'cm-task')
      return
    }

    case 'ListMark': {
      const item = node.parent
      const list = item?.parent
      if (!item || !list) return
      if (item.getChild('Task')) return
      const depth = listDepth(node)
      lineDeco(ctx, node.from, 'cm-list-line')
      if (list.name === 'BulletList') {
        const deco = Decoration.replace({ widget: new BulletWidget(BULLETS[(depth - 1) % BULLETS.length]) }).range(
          node.from,
          node.to,
        )
        ctx.out.push(deco)
        ctx.atomic.push(deco)
      } else {
        ctx.out.push(Decoration.mark({ class: 'cm-ordered-mark' }).range(node.from, node.to))
      }
      return
    }

    case 'Blockquote': {
      eachLine(ctx, node.from, node.to, (from) => lineDeco(ctx, from, 'cm-quote'))
      return
    }
    case 'QuoteMark': {
      if (hide && !ctx.cursorOnLine(node.from)) {
        const end = state.sliceDoc(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to
        ctx.out.push(hidden.range(node.from, end))
      }
      return
    }

    case 'HorizontalRule': {
      if (!ctx.cursorOnLine(node.from)) lineDeco(ctx, node.from, 'cm-hr')
      return false
    }

    case 'FencedCode': {
      const reveal = !hide || ctx.touches(node.from, node.to)
      eachLine(ctx, node.from, node.to, (from, i, last) => {
        let cls = 'cm-codeblock'
        if (i === 0) cls += ' cm-codeblock-first'
        if (last) cls += ' cm-codeblock-last'
        if (!reveal && (i === 0 || last)) cls += ' cm-codeblock-fence-hidden'
        lineDeco(ctx, from, cls)
      })
      return
    }

    case 'Table': {
      eachLine(ctx, node.from, node.to, (from, i) => lineDeco(ctx, from, i === 0 ? 'cm-table cm-table-head' : 'cm-table'))
      return
    }
    case 'TableDelimiter':
      ctx.out.push(Decoration.mark({ class: 'cm-table-delim' }).range(node.from, node.to))
      return
  }
}

function buildDecorations(view: EditorView): { decorations: DecorationSet; atomic: DecorationSet } {
  const state = view.state
  const ranges = state.selection.ranges
  const hasFocus = view.hasFocus
  const cursorLines = new Set<number>()
  if (hasFocus) {
    for (const r of ranges) {
      const a = state.doc.lineAt(r.from).number
      const b = state.doc.lineAt(r.to).number
      for (let n = a; n <= b; n++) cursorLines.add(n)
    }
  }
  const ctx: Ctx = {
    state,
    hide: state.facet(hideMarkdownFacet),
    out: [],
    atomic: [],
    touches: (from, to) => hasFocus && ranges.some((r) => r.from <= to && r.to >= from),
    cursorOnLine: (pos) => cursorLines.has(state.doc.lineAt(pos).number),
    vpFrom: view.viewport.from,
    vpTo: view.viewport.to,
    lineDecos: new Set(),
  }
  syntaxTree(state).iterate({
    from: view.viewport.from,
    to: view.viewport.to,
    enter: (ref) => handleNode(ctx, ref.node),
  })
  return { decorations: Decoration.set(ctx.out, true), atomic: Decoration.set(ctx.atomic, true) }
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    atomic: DecorationSet
    constructor(view: EditorView) {
      const r = buildDecorations(view)
      this.decorations = r.decorations
      this.atomic = r.atomic
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.focusChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state) ||
        u.startState.facet(hideMarkdownFacet) !== u.state.facet(hideMarkdownFacet) ||
        u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshPreview)))
      ) {
        const r = buildDecorations(u.view)
        this.decorations = r.decorations
        this.atomic = r.atomic
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? Decoration.none),
  },
)

// ---------- 클릭 처리 ----------

const coarsePointer = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

export const previewClickHandlers = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || e.shiftKey) return false
    const target = e.target as HTMLElement
    const tag = target.closest<HTMLElement>('.cm-hashtag')
    if (tag?.dataset.tag && !e.altKey) {
      // 이미 그 태그 안에 커서가 있으면 편집으로 봅니다.
      const pos = view.posAtDOM(tag)
      const sel = view.state.selection.main
      if (view.hasFocus && sel.empty && sel.from >= pos && sel.from <= pos + (tag.textContent?.length ?? 0) + 1) return false
      e.preventDefault()
      bridge.openTag(tag.dataset.tag)
      return true
    }
    const wiki = target.closest<HTMLElement>('.cm-wikilink')
    if (wiki?.dataset.target && !e.altKey) {
      const pos = view.posAtDOM(wiki)
      const sel = view.state.selection.main
      if (view.hasFocus && sel.empty && sel.from >= pos && sel.from <= pos + (wiki.textContent?.length ?? 0)) return false
      e.preventDefault()
      bridge.openWikiLink(wiki.dataset.target)
      return true
    }
    const link = target.closest<HTMLElement>('.cm-link-text')
    if (link?.dataset.url && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      bridge.openUrl(link.dataset.url)
      return true
    }
    return false
  },
  click(e) {
    if (!coarsePointer()) return false
    const link = (e.target as HTMLElement).closest<HTMLElement>('.cm-link-text')
    if (link?.dataset.url) {
      e.preventDefault()
      bridge.openUrl(link.dataset.url)
      return true
    }
    return false
  },
})
