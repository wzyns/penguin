import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { formatTag } from '../lib/analyze'
import { bridge } from './bridge'

function inCode(state: EditorState, pos: number): boolean {
  for (let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (n.name === 'InlineCode' || n.name === 'FencedCode' || n.name === 'CodeText') return true
  }
  return false
}

/** `#`을 입력하면 기존 태그를 제안합니다. */
export function tagCompletion(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/(?:^|[\s(])#[^\s#]*$/)
  if (!m) return null
  const hashPos = m.from + m.text.indexOf('#')
  const query = ctx.state.sliceDoc(hashPos + 1, ctx.pos)
  if (!query && !ctx.explicit) {
    // 줄 맨 앞의 `#`은 제목을 쓰려는 것일 수 있어 바로 제안하지 않습니다.
    const lineStart = ctx.state.doc.lineAt(hashPos).from
    if (hashPos === lineStart) return null
  }
  if (inCode(ctx.state, hashPos)) return null
  const options: Completion[] = bridge.getTags().map((tag) => ({
    label: tag,
    type: 'tag',
    apply: (view: EditorView, _c: Completion, from: number, to: number) => {
      const text = formatTag(tag).slice(1)
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.complete' })
    },
  }))
  if (!options.length) return null
  return { from: hashPos + 1, options, validFor: /^[^\s#]*$/ }
}

/** `[[`를 입력하면 노트 제목을 제안합니다. */
export function wikiLinkCompletion(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/\[\[[^\]\n]*$/)
  if (!m) return null
  if (inCode(ctx.state, m.from)) return null
  const from = m.from + 2
  const titles = bridge.getTitles()
  if (!titles.length) return null
  return {
    from,
    options: titles.map((title) => ({
      label: title,
      type: 'text',
      apply: (view: EditorView, _c: Completion, f: number, to: number) => {
        const closing = view.state.sliceDoc(to, to + 2) === ']]'
        const insert = title + ']]'
        view.dispatch({
          changes: { from: f, to: closing ? to + 2 : to, insert },
          selection: { anchor: f + insert.length },
          userEvent: 'input.complete',
        })
      },
    })),
    validFor: /^[^\]\n]*$/,
  }
}
