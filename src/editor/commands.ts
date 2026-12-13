import { startCompletion } from '@codemirror/autocomplete'
import { indentLess, indentMore, insertTab } from '@codemirror/commands'
import { EditorSelection, type ChangeSpec, type Line } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'

/** 선택 영역을 서식 기호로 감싸거나 이미 감싸져 있으면 벗깁니다. (⌘B, ⌘I 등) */
export function toggleInline(mark: string): Command {
  return (view) => {
    const { state } = view
    const len = mark.length
    const tr = state.changeByRange((range) => {
      const before = state.sliceDoc(range.from - len, range.from)
      const after = state.sliceDoc(range.to, range.to + len)
      if (before === mark && after === mark) {
        return {
          changes: [
            { from: range.from - len, to: range.from },
            { from: range.to, to: range.to + len },
          ],
          range: EditorSelection.range(range.from - len, range.to - len),
        }
      }
      const text = state.sliceDoc(range.from, range.to)
      if (!range.empty && text.length >= len * 2 && text.startsWith(mark) && text.endsWith(mark)) {
        return {
          changes: { from: range.from, to: range.to, insert: text.slice(len, -len) },
          range: EditorSelection.range(range.from, range.to - len * 2),
        }
      }
      return {
        changes: [
          { from: range.from, insert: mark },
          { from: range.to, insert: mark },
        ],
        range: EditorSelection.range(range.from + len, range.to + len),
      }
    })
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }))
    return true
  }
}

function selectedLines(view: EditorView): Line[] {
  const { state } = view
  const seen = new Set<number>()
  const lines: Line[] = []
  for (const r of state.selection.ranges) {
    for (let pos = r.from; pos <= r.to; ) {
      const line = state.doc.lineAt(pos)
      if (!seen.has(line.number)) {
        seen.add(line.number)
        lines.push(line)
      }
      pos = line.to + 1
    }
  }
  return lines
}

const HEADING_RE = /^(#{1,6})\s+/

/** 제목 단계를 정합니다. 같은 단계를 다시 고르면 제목을 해제합니다. (⌘1~⌘6) */
export function setHeading(level: number): Command {
  return (view) => {
    const changes: ChangeSpec[] = []
    for (const line of selectedLines(view)) {
      const m = HEADING_RE.exec(line.text)
      const current = m ? m[1].length : 0
      const prefix = current === level || level === 0 ? '' : '#'.repeat(level) + ' '
      changes.push({ from: line.from, to: line.from + (m ? m[0].length : 0), insert: prefix })
    }
    view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true })
    return true
  }
}

/** 모바일 툴바의 제목 버튼: 본문 → H1 → H2 → H3 → 본문 순서로 바꿉니다. */
export const cycleHeading: Command = (view) => {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const m = HEADING_RE.exec(line.text)
  const current = m ? m[1].length : 0
  return setHeading(current >= 3 ? 0 : current + 1)(view)
}

type LineKind = 'bullet' | 'ordered' | 'todo' | 'quote'
const LINE_PREFIX_RE = /^(\s*)(>\s?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/

function kindOf(prefix: string): LineKind | null {
  if (!prefix) return null
  if (prefix.startsWith('>')) return 'quote'
  if (/\[[ xX]\]/.test(prefix)) return 'todo'
  if (/^\d/.test(prefix)) return 'ordered'
  return 'bullet'
}

/** 목록·할 일·인용 서식을 켜고 끕니다. */
export function toggleLineKind(kind: LineKind): Command {
  return (view) => {
    const lines = selectedLines(view)
    const allSame = lines.every((l) => kindOf(LINE_PREFIX_RE.exec(l.text)?.[2] ?? '') === kind)
    const changes: ChangeSpec[] = []
    let n = 1
    for (const line of lines) {
      const m = LINE_PREFIX_RE.exec(line.text)!
      const indent = m[1]
      const prefix = m[2] ?? ''
      let insert = ''
      if (!allSame) {
        insert = kind === 'bullet' ? '- ' : kind === 'todo' ? '- [ ] ' : kind === 'quote' ? '> ' : `${n++}. `
      }
      changes.push({ from: line.from + indent.length, to: line.from + indent.length + prefix.length, insert })
    }
    view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true })
    return true
  }
}

/** ⌘Enter: 할 일이면 완료 상태를 바꾸고, 아니면 할 일 항목으로 만듭니다. */
export const toggleTodo: Command = (view) => {
  const lines = selectedLines(view)
  const changes: ChangeSpec[] = []
  for (const line of lines) {
    const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(line.text)
    if (m) {
      const at = line.from + m[1].length
      changes.push({ from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' })
    }
  }
  if (!changes.length) return toggleLineKind('todo')(view)
  view.dispatch({ changes, userEvent: 'input.format' })
  return true
}

/** ⌘K: 링크를 넣습니다. 선택한 글자가 있으면 링크 글자로 씁니다. */
export const insertLink: Command = (view) => {
  const { state } = view
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    if (/^https?:\/\/\S+$/.test(text)) {
      return {
        changes: { from: range.from, to: range.to, insert: `[](${text})` },
        range: EditorSelection.cursor(range.from + 1),
      }
    }
    const insert = `[${text}]()`
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.cursor(range.from + insert.length - 1),
    }
  })
  view.dispatch(state.update(tr, { userEvent: 'input.format', scrollIntoView: true }))
  return true
}

export const insertWikiLink: Command = (view) => {
  const { state } = view
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    return {
      changes: { from: range.from, to: range.to, insert: `[[${text}]]` },
      range: EditorSelection.cursor(range.from + 2 + text.length),
    }
  })
  view.dispatch(state.update(tr, { userEvent: 'input.format', scrollIntoView: true }))
  startCompletion(view)
  return true
}

export const insertTag: Command = (view) => {
  const { state } = view
  const pos = state.selection.main.head
  const before = state.sliceDoc(pos - 1, pos)
  const insert = before && !/\s/.test(before) ? ' #' : '#'
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
    userEvent: 'input.format',
    scrollIntoView: true,
  })
  startCompletion(view)
  return true
}

export const insertCodeBlock: Command = (view) => {
  const { state } = view
  const r = state.selection.main
  const from = state.doc.lineAt(r.from)
  const to = state.doc.lineAt(r.to)
  const body = state.sliceDoc(from.from, to.to)
  const insert = '```\n' + body + '\n```'
  view.dispatch({
    changes: { from: from.from, to: to.to, insert },
    selection: { anchor: from.from + 3 },
    userEvent: 'input.format',
    scrollIntoView: true,
  })
  return true
}

export const insertSeparator: Command = (view) => {
  const { state } = view
  const line = state.doc.lineAt(state.selection.main.head)
  const insert = (line.text.trim() ? '\n' : '') + '---\n'
  const at = line.text.trim() ? line.to : line.from
  view.dispatch({
    changes: { from: at, to: line.text.trim() ? at : line.to, insert },
    selection: { anchor: at + insert.length },
    userEvent: 'input.format',
    scrollIntoView: true,
  })
  return true
}

const isListLine = (text: string) => /^\s*(?:[-*+]|\d+[.)])\s/.test(text)

/** Tab: 목록에서는 들여쓰기, 그 밖에서는 탭 문자를 넣습니다. */
export const smartTab: Command = (view) => {
  const lines = selectedLines(view)
  if (lines.some((l) => isListLine(l.text)) || !view.state.selection.main.empty) return indentMore(view)
  return insertTab(view)
}

export const smartShiftTab: Command = (view) => indentLess(view)
