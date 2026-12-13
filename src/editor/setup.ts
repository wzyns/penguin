import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { commonmarkLanguage, markdown } from '@codemirror/lang-markdown'
import { indentUnit, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec, StateEffect, StateField, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, dropCursor, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { bearExtensions } from '../lib/syntax'
import { bridge } from './bridge'
import {
  insertCodeBlock,
  insertLink,
  insertSeparator,
  setHeading,
  smartShiftTab,
  smartTab,
  toggleInline,
  toggleLineKind,
  toggleTodo,
} from './commands'
import { tagCompletion, wikiLinkCompletion } from './complete'
import { bearHighlightStyle } from './highlight'
import { hideMarkdownFacet, livePreview, previewClickHandlers } from './livePreview'

export interface EditorConfig {
  hideMarkdown: boolean
  spellcheck: boolean
  autoCloseMarkup: boolean
  readOnly: boolean
}

const compartments = {
  hide: new Compartment(),
  spell: new Compartment(),
  close: new Compartment(),
  readOnly: new Compartment(),
}

function configExtensions(cfg: EditorConfig) {
  return {
    hide: hideMarkdownFacet.of(cfg.hideMarkdown),
    spell: EditorView.contentAttributes.of({
      spellcheck: String(cfg.spellcheck),
      autocorrect: cfg.spellcheck ? 'on' : 'off',
      autocapitalize: 'sentences',
    }),
    close: cfg.autoCloseMarkup ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
    readOnly: [EditorState.readOnly.of(cfg.readOnly), EditorView.editable.of(!cfg.readOnly)],
  }
}

export function reconfigureEditor(view: EditorView, cfg: EditorConfig) {
  const ext = configExtensions(cfg)
  view.dispatch({
    effects: [
      compartments.hide.reconfigure(ext.hide),
      compartments.spell.reconfigure(ext.spell),
      compartments.close.reconfigure(ext.close),
      compartments.readOnly.reconfigure(ext.readOnly),
    ],
  })
}

// ---------- 검색어 강조 ----------

export const setSearchTerms = StateEffect.define<string[]>()

const searchTermsField = StateField.define<string[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSearchTerms)) return e.value
    return value
  },
})

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const searchTermHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet = Decoration.none
    constructor(view: EditorView) {
      this.decorations = this.build(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.startState.field(searchTermsField) !== u.state.field(searchTermsField)) {
        this.decorations = this.build(u.view)
      }
    }
    build(view: EditorView): DecorationSet {
      const terms = view.state.field(searchTermsField)
      if (!terms.length) return Decoration.none
      const re = new RegExp(terms.map(escapeRe).join('|'), 'gi')
      const out: Range<Decoration>[] = []
      const mark = Decoration.mark({ class: 'cm-search-term' })
      for (const { from, to } of view.visibleRanges) {
        const text = view.state.sliceDoc(from, to)
        let m: RegExpExecArray | null
        while ((m = re.exec(text))) {
          if (!m[0].length) break
          out.push(mark.range(from + m.index, from + m.index + m[0].length))
        }
      }
      return Decoration.set(out, true)
    }
  },
  { decorations: (v) => v.decorations },
)

// ---------- 붙여넣기·끌어 놓기 ----------

function insertFiles(view: EditorView, files: File[], pos?: number) {
  bridge.saveFiles(files).then((snippets) => {
    if (!snippets.length) return
    const at = pos ?? view.state.selection.main.head
    const line = view.state.doc.lineAt(Math.min(at, view.state.doc.length))
    const lead = line.text.slice(0, at - line.from).trim() ? '\n' : ''
    const insert = lead + snippets.join('\n') + '\n'
    view.dispatch({
      changes: { from: at, to: pos === undefined ? view.state.selection.main.to : at, insert },
      selection: { anchor: at + insert.length },
      userEvent: 'input.paste',
      scrollIntoView: true,
    })
  })
}

const fileHandlers = EditorView.domEventHandlers({
  paste(e, view) {
    const files = [...(e.clipboardData?.files ?? [])]
    if (!files.length) return false
    e.preventDefault()
    insertFiles(view, files)
    return true
  },
  drop(e, view) {
    const files = [...(e.dataTransfer?.files ?? [])]
    if (!files.length) return false
    e.preventDefault()
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined
    insertFiles(view, files, pos)
    return true
  },
})

// ---------- 단축키 ----------

const bearKeymap = keymap.of([
  { key: 'Mod-b', run: toggleInline('**') },
  { key: 'Mod-i', run: toggleInline('*') },
  { key: 'Mod-u', run: toggleInline('~') },
  { key: 'Mod-Shift-e', run: toggleInline('~~') },
  { key: 'Mod-Shift-h', run: toggleInline('==') },
  { key: 'Mod-Shift-m', run: toggleInline('==') },
  { key: 'Mod-Shift-c', run: toggleInline('`') },
  { key: 'Mod-k', run: insertLink },
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [
    { key: `Mod-${n}`, run: setHeading(n) },
    { key: `Mod-Alt-${n}`, run: setHeading(n) },
  ]),
  { key: 'Mod-0', run: setHeading(0) },
  { key: 'Mod-l', run: toggleLineKind('bullet') },
  { key: 'Mod-Shift-l', run: toggleLineKind('ordered') },
  { key: 'Mod-Alt-l', run: toggleLineKind('ordered') },
  { key: "Mod-'", run: toggleLineKind('quote') },
  { key: 'Mod-t', run: toggleLineKind('todo') },
  { key: 'Mod-Shift-t', run: toggleLineKind('todo') },
  { key: 'Mod-Enter', run: toggleTodo },
  { key: 'Mod-Alt-c', run: insertCodeBlock },
  { key: 'Mod-Shift-Enter', run: insertSeparator },
  { key: 'Tab', run: smartTab, shift: smartShiftTab },
])

const koreanPhrases = EditorState.phrases.of({
  Find: '찾기',
  Replace: '바꾸기',
  next: '다음',
  previous: '이전',
  all: '모두',
  'match case': '대소문자 구분',
  regexp: '정규식',
  'by word': '단어 단위',
  replace: '바꾸기',
  'replace all': '모두 바꾸기',
  close: '닫기',
  'current match': '현재 항목',
  'on line': '줄',
  'Go to line': '줄로 이동',
  go: '이동',
})

const baseExtensions: Extension[] = [
  history(),
  dropCursor(),
  EditorView.lineWrapping,
  indentUnit.of('\t'),
  EditorState.tabSize.of(4),
  markdown({
    base: commonmarkLanguage,
    extensions: bearExtensions,
    codeLanguages: languages,
    addKeymap: true,
    pasteURLAsLink: true,
  }),
  syntaxHighlighting(bearHighlightStyle),
  livePreview,
  previewClickHandlers,
  fileHandlers,
  searchTermsField,
  searchTermHighlighter,
  search({ top: true }),
  highlightSelectionMatches({ minSelectionLength: 2 }),
  autocompletion({
    override: [tagCompletion, wikiLinkCompletion],
    icons: false,
    activateOnTyping: true,
    closeOnBlur: true,
  }),
  koreanPhrases,
  Prec.high(bearKeymap),
  Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '`'] } }])),
  keymap.of([...completionKeymap, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
]

export function createEditorState(doc: string, cfg: EditorConfig): EditorState {
  const ext = configExtensions(cfg)
  return EditorState.create({
    doc,
    extensions: [
      baseExtensions,
      compartments.hide.of(ext.hide),
      compartments.spell.of(ext.spell),
      compartments.close.of(ext.close),
      compartments.readOnly.of(ext.readOnly),
    ],
  })
}
