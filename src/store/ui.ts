import { create } from 'zustand'
import type { Section } from '../lib/sections'

export type MobilePane = 'sidebar' | 'list' | 'editor'
/** Bear의 ⌃1·⌃2·⌃3 레이아웃: 1=편집기만, 2=목록+편집기, 3=사이드바+목록+편집기 */
export type Layout = 1 | 2 | 3

export interface PendingJump {
  noteId: string
  heading?: string
  pos?: number
}

interface UIState {
  section: Section
  selectedId: string | null
  /** ⌘·⇧ 클릭으로 여러 노트를 고른 경우 */
  multiSelect: string[]
  search: string
  mobilePane: MobilePane
  layout: Layout
  infoOpen: boolean
  settingsOpen: boolean
  settingsTab: string
  lockKey: CryptoKey | null
  jump: PendingJump | null
  editorFocusToken: number
  searchFocusToken: number

  selectSection: (section: Section) => void
  selectNote: (id: string | null, opts?: { pane?: boolean; additive?: boolean }) => void
  setMultiSelect: (ids: string[]) => void
  setSearch: (search: string) => void
  setMobilePane: (pane: MobilePane) => void
  setLayout: (layout: Layout) => void
  toggleInfo: (open?: boolean) => void
  openSettings: (tab?: string) => void
  closeSettings: () => void
  setLockKey: (key: CryptoKey | null) => void
  setJump: (jump: PendingJump | null) => void
  focusEditor: () => void
  focusSearch: () => void
}

export const useUI = create<UIState>()((set) => ({
  section: { kind: 'notes' },
  selectedId: null,
  multiSelect: [],
  search: '',
  mobilePane: 'list',
  layout: typeof window !== 'undefined' && window.innerWidth < 1000 ? 2 : 3,
  infoOpen: false,
  settingsOpen: false,
  settingsTab: 'general',
  lockKey: null,
  jump: null,
  editorFocusToken: 0,
  searchFocusToken: 0,

  selectSection: (section) => set({ section, multiSelect: [], mobilePane: 'list' }),
  selectNote: (id, opts) =>
    set((s) => ({
      selectedId: id,
      multiSelect: [],
      mobilePane: id && opts?.pane !== false ? 'editor' : s.mobilePane,
    })),
  setMultiSelect: (ids) => set({ multiSelect: ids }),
  setSearch: (search) => set({ search }),
  setMobilePane: (mobilePane) => set({ mobilePane }),
  setLayout: (layout) => set({ layout }),
  toggleInfo: (open) => set((s) => ({ infoOpen: open ?? !s.infoOpen })),
  openSettings: (tab) => set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
  closeSettings: () => set({ settingsOpen: false }),
  setLockKey: (lockKey) => set({ lockKey }),
  setJump: (jump) => set({ jump }),
  focusEditor: () => set((s) => ({ editorFocusToken: s.editorFocusToken + 1 })),
  focusSearch: () => set((s) => ({ searchFocusToken: s.searchFocusToken + 1 })),
}))
