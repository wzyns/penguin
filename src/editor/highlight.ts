import { HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { bearTags } from '../lib/syntax'

/** 문법 노드를 CSS 클래스로 바꿉니다. 색과 크기는 테마 CSS 변수로 정합니다. */
export const bearHighlightStyle = HighlightStyle.define([
  { tag: t.heading1, class: 'tok-heading tok-h1' },
  { tag: t.heading2, class: 'tok-heading tok-h2' },
  { tag: t.heading3, class: 'tok-heading tok-h3' },
  { tag: t.heading4, class: 'tok-heading tok-h4' },
  { tag: t.heading5, class: 'tok-heading tok-h5' },
  { tag: t.heading6, class: 'tok-heading tok-h6' },
  { tag: t.strong, class: 'tok-strong' },
  { tag: t.emphasis, class: 'tok-em' },
  { tag: t.strikethrough, class: 'tok-strike' },
  { tag: bearTags.underline, class: 'tok-underline' },
  { tag: bearTags.highlight, class: 'tok-highlight' },
  { tag: bearTags.hashtag, class: 'tok-hashtag' },
  { tag: bearTags.wikilink, class: 'tok-wikilink' },
  { tag: t.monospace, class: 'tok-code' },
  { tag: t.link, class: 'tok-link' },
  { tag: t.url, class: 'tok-url' },
  { tag: t.processingInstruction, class: 'tok-mark' },
  { tag: t.quote, class: 'tok-quote' },
  { tag: t.contentSeparator, class: 'tok-hr' },
  { tag: t.labelName, class: 'tok-label' },
  { tag: t.escape, class: 'tok-mark' },
  // 코드 블록 안의 문법 강조
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], class: 'tok-kw' },
  { tag: [t.string, t.special(t.string), t.regexp], class: 'tok-str' },
  { tag: [t.number, t.bool, t.null, t.atom], class: 'tok-num' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: 'tok-comment' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], class: 'tok-fn' },
  { tag: [t.typeName, t.className, t.namespace], class: 'tok-type' },
  { tag: [t.propertyName, t.attributeName], class: 'tok-prop' },
  { tag: [t.tagName, t.angleBracket], class: 'tok-tagname' },
  { tag: [t.operator, t.punctuation, t.bracket], class: 'tok-punct' },
  { tag: [t.definition(t.variableName), t.variableName], class: 'tok-var' },
  { tag: t.meta, class: 'tok-meta' },
])
