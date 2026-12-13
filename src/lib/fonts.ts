/**
 * 편집기 글꼴 목록입니다. 모두 OFL 라이선스의 한글 지원 글꼴이며 앱에 포함해 오프라인에서도 씁니다.
 * 글꼴 CSS는 고를 때 불러오고, 실제 글꼴 파일은 화면에 필요한 글자 범위(unicode-range)만 내려받습니다.
 */

export type FontGroup = 'sans' | 'serif' | 'mono' | 'system'

export interface FontOption {
  id: string
  label: string
  group: FontGroup
  stack: string
  load?: () => Promise<unknown>
}

const SANS_FALLBACK = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", system-ui, sans-serif'
const SERIF_FALLBACK = '"AppleMyungjo", ui-serif, Georgia, serif'
const MONO_FALLBACK = 'ui-monospace, "SF Mono", Menlo, monospace'

export const FONT_GROUP_LABELS: Record<FontGroup, string> = {
  sans: '고딕',
  serif: '명조',
  mono: '고정폭',
  system: '시스템',
}

export const DEFAULT_FONT = 'pretendard'

export const FONTS: FontOption[] = [
  {
    id: 'pretendard',
    label: 'Pretendard',
    group: 'sans',
    stack: `"Pretendard Variable", Pretendard, ${SANS_FALLBACK}`,
    load: () => import('pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'),
  },
  {
    id: 'wanted-sans',
    label: 'Wanted Sans',
    group: 'sans',
    stack: `"Wanted Sans Variable", "Wanted Sans", ${SANS_FALLBACK}`,
    load: () => import('wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.css'),
  },
  {
    id: 'plex-kr',
    label: 'IBM Plex Sans KR',
    group: 'sans',
    stack: `"IBM Plex Sans KR", ${SANS_FALLBACK}`,
    load: () => Promise.all([import('@fontsource/ibm-plex-sans-kr/400.css'), import('@fontsource/ibm-plex-sans-kr/700.css')]),
  },
  {
    id: 'noto-serif-kr',
    label: 'Noto Serif KR',
    group: 'serif',
    stack: `"Noto Serif KR Variable", "Noto Serif KR", ${SERIF_FALLBACK}`,
    load: () => import('@fontsource-variable/noto-serif-kr/index.css'),
  },
  {
    id: 'hahmlet',
    label: '함렛',
    group: 'serif',
    stack: `"Hahmlet Variable", Hahmlet, ${SERIF_FALLBACK}`,
    load: () => import('@fontsource-variable/hahmlet/index.css'),
  },
  {
    id: 'nanum-myeongjo',
    label: '나눔명조',
    group: 'serif',
    stack: `"Nanum Myeongjo", ${SERIF_FALLBACK}`,
    load: () => Promise.all([import('@fontsource/nanum-myeongjo/400.css'), import('@fontsource/nanum-myeongjo/700.css')]),
  },
  {
    id: 'gowun-batang',
    label: '고운바탕',
    group: 'serif',
    stack: `"Gowun Batang", ${SERIF_FALLBACK}`,
    load: () => Promise.all([import('@fontsource/gowun-batang/400.css'), import('@fontsource/gowun-batang/700.css')]),
  },
  {
    id: 'd2coding',
    label: 'D2Coding',
    group: 'mono',
    stack: `D2Coding, ${MONO_FALLBACK}`,
    load: () => Promise.all([import('@fontsource/d2coding/400.css'), import('@fontsource/d2coding/700.css')]),
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    group: 'mono',
    stack: `"JetBrains Mono Variable", D2Coding, ${MONO_FALLBACK}`,
    load: () => Promise.all([import('@fontsource-variable/jetbrains-mono/index.css'), import('@fontsource/d2coding/400.css')]),
  },
  { id: 'system', label: '시스템 (SF Pro)', group: 'system', stack: SANS_FALLBACK },
  { id: 'new-york', label: 'New York', group: 'system', stack: `ui-serif, "New York", ${SERIF_FALLBACK}` },
]

export const fontById = (id: string) => FONTS.find((f) => f.id === id) ?? FONTS[0]

export const fontStack = (id: string) => fontById(id).stack

const loaded = new Map<string, Promise<unknown>>()

/** 글꼴 CSS를 한 번만 불러옵니다. */
export function loadFont(id: string): Promise<unknown> {
  const font = fontById(id)
  if (!font.load) return Promise.resolve()
  let p = loaded.get(font.id)
  if (!p) {
    p = font.load().catch(() => loaded.delete(font.id))
    loaded.set(font.id, p)
  }
  return p
}

export function loadAllFonts() {
  return Promise.all(FONTS.map((f) => loadFont(f.id)))
}
