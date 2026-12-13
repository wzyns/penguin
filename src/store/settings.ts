import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_FONT, FONTS } from '../lib/fonts'
import type { SortBy, SortDir } from '../lib/sections'

export type ThemeMode = 'system' | 'light' | 'dark'

export interface Settings {
  themeMode: ThemeMode
  lightTheme: string
  darkTheme: string
  font: string
  fontSize: number
  lineHeight: number
  lineWidth: number
  paragraphSpacing: number
  hideMarkdown: boolean
  spellcheck: boolean
  autoCloseMarkup: boolean
  newNoteHeading: boolean
  tagPosition: 'top' | 'bottom'
  sortBy: SortBy
  sortDir: SortDir
  pinnedOnTop: boolean
  previewLines: 0 | 1 | 2 | 3
  showListImages: boolean
  listDate: 'updatedAt' | 'createdAt'
  showTagCounts: boolean
  sidebarWidth: number
  listWidth: number
  expandedTags: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  themeMode: 'system',
  lightTheme: 'penguin',
  darkTheme: 'penguin-dark',
  font: DEFAULT_FONT,
  fontSize: 16,
  lineHeight: 1.6,
  lineWidth: 42,
  paragraphSpacing: 0.4,
  hideMarkdown: true,
  spellcheck: false,
  autoCloseMarkup: true,
  newNoteHeading: true,
  tagPosition: 'bottom',
  sortBy: 'updatedAt',
  sortDir: 'desc',
  pinnedOnTop: true,
  previewLines: 2,
  showListImages: true,
  listDate: 'updatedAt',
  showTagCounts: true,
  sidebarWidth: 220,
  listWidth: 300,
  expandedTags: [],
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void
  reset: () => void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'penguin-settings',
      version: 3,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<SettingsStore>
        // v2: '마크다운 숨기기'를 기본으로 켭니다. 이전에 저장된 설정에도 적용합니다.
        if (version < 2) state.hideMarkdown = true
        // v3: 편집기 기본 글꼴을 시스템 글꼴에서 Pretendard로 바꾸고, 없어진 글꼴은 가까운 글꼴로 옮깁니다.
        if (version < 3) {
          const moved: Record<string, string> = { serif: 'new-york', mono: 'jetbrains-mono', charter: 'noto-serif-kr', georgia: 'noto-serif-kr' }
          const font = state.font ?? 'system'
          state.font = moved[font] ?? (FONTS.some((f) => f.id === font) && font !== 'system' ? font : DEFAULT_FONT)
        }
        return state as SettingsStore
      },
    },
  ),
)

export { fontStack } from '../lib/fonts'
