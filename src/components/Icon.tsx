import type { SVGProps } from 'react'

/** 직접 그린 선 아이콘 모음입니다. (24×24, stroke 기반) */
const PATHS: Record<string, string> = {
  notes: 'M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5M9 13h6M9 17h6',
  untagged: 'M4 4h7l9 9-7 7-9-9V4zM8 8h.01M3 21 21 3',
  todo: 'M4 6l2 2 3-3M4 13l2 2 3-3M4 20h.01M12 6h8M12 13h8M12 20h8',
  today: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4M9 15h2',
  locked: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  unlocked: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  tag: 'M4 4h7l9 9-7 7-9-9V4zM8 8h.01',
  hash: 'M5 9h14M4 15h14M10 3 8 21M16 3l-2 18',
  pin: 'M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6zM12 15v6',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM21 21l-5-5',
  compose: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 18l-6-6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  settings:
    'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  sidebar: 'M4 4h16v16H4zM9 4v16',
  format: 'M4 20 9.5 5h1L16 20M6.5 14h7M17 12.5c1-1 4-1 4 1.5V20m0-4c-2-.5-4.5 0-4.5 2 0 1.5 1.5 2 2.5 2s2-1 2-2',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M14 5h-4M14 19h-4M15 5l-6 14',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  strike: 'M5 12h14M16 6.5C15 5 13.5 4.5 12 4.5c-2.5 0-4 1.3-4 3 0 4 8 2.5 8 7.5 0 2-2 3.5-4.5 3.5-2 0-3.5-.7-4.5-2',
  highlight: 'M9 11l6 6M4 21h6l9.5-9.5a2.1 2.1 0 0 0-3-3L7 18v3',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  codeBlock: 'M4 4h16v16H4zM9 10l-2 2 2 2M15 10l2 2-2 2',
  quote: 'M6 17c-1.5 0-2.5-1-2.5-3 0-3.5 2-6 5-7M15 17c-1.5 0-2.5-1-2.5-3 0-3.5 2-6 5-7M4 14h4v3H4zM13 14h4v3h-4z',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  orderedList: 'M10 6h10M10 12h10M10 18h10M4 4h1v4M4 8h2M4 14h2l-2 3h2',
  checkbox: 'M4 4h16v16H4zM8 12l3 3 5-6',
  heading: 'M6 4v16M18 4v16M6 12h12',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  wikilink: 'M8 4H5v16h3M16 4h3v16h-3M10 12h4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  attach: 'M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3L15 6.5',
  separator: 'M4 12h16M4 6h16M4 18h16',
  indent: 'M4 6h16M10 12h10M10 18h10M4 10l3 2.5L4 15',
  outdent: 'M4 6h16M10 12h10M10 18h10M7 10l-3 2.5L7 15',
  keyboardHide: 'M3 5h18v10H3zM7 9h.01M11 9h.01M15 9h.01M8 12h8M9 19l3 2 3-2',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  duplicate: 'M8 8h12v12H8zM16 8V4H4v12h4',
  share: 'M12 3v12M8 7l4-4 4 4M5 13v7h14v-7',
  export: 'M12 15V3M8 11l4 4 4-4M5 17v3h14v-3',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  check: 'M5 12l5 5 9-10',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  sort: 'M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4',
  focus: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  toc: 'M4 6h16M7 12h13M10 18h10',
  backlink: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7M9 18H4v-5',
  import: 'M12 3v12M8 11l4 4 4-4M5 17v3h14v-3',
  help: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
}

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 18, ...rest }: { name: IconName | string; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={PATHS[name] ?? PATHS.hash} />
    </svg>
  )
}
