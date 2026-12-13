import { create } from 'zustand'
import { persist } from 'zustand/middleware'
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
  font: 'system',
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
      version: 2,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<SettingsStore>
        // v2: '마크다운 숨기기'를 기본으로 켭니다. 이전에 저장된 설정에도 적용합니다.
        if (version < 2) state.hideMarkdown = true
        return state as SettingsStore
      },
    },
  ),
)

export const FONTS: { id: string; label: string; stack: string }[] = [
  { id: 'system', label: '시스템', stack: '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", system-ui, sans-serif' },
  { id: 'rounded', label: '둥근 시스템', stack: 'ui-rounded, -apple-system, "Apple SD Gothic Neo", system-ui, sans-serif' },
  { id: 'avenir', label: 'Avenir Next', stack: '"Avenir Next", Avenir, "Apple SD Gothic Neo", system-ui, sans-serif' },
  { id: 'helvetica', label: 'Helvetica Neue', stack: '"Helvetica Neue", Helvetica, "Apple SD Gothic Neo", Arial, sans-serif' },
  { id: 'serif', label: 'New York', stack: 'ui-serif, "New York", "AppleMyungjo", Georgia, serif' },
  { id: 'charter', label: 'Charter', stack: 'Charter, "Bitstream Charter", "AppleMyungjo", Georgia, serif' },
  { id: 'georgia', label: 'Georgia', stack: 'Georgia, "AppleMyungjo", serif' },
  { id: 'mono', label: 'SF Mono', stack: 'ui-monospace, "SF Mono", Menlo, "Apple SD Gothic Neo", monospace' },
]

export const fontStack = (id: string) => (FONTS.find((f) => f.id === id) ?? FONTS[0]).stack
