import { useEffect, useMemo } from 'react'
import { deleteTagAction, emptyTrashAction, lockNow, openTag, renameTagAction } from '../actions'
import { setTagPinned } from '../db/repo'
import { inSection, sectionKey, SECTION_LABELS, type Section, type SystemSection } from '../lib/sections'
import { tagKey } from '../lib/syntax'
import { useData, type TagNode } from '../store/data'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { useLongPress } from './hooks'
import { Icon } from './Icon'
import { showMenu, type MenuItem } from './overlay'

const TOP_SECTIONS: SystemSection[] = ['notes', 'untagged', 'todo', 'today', 'locked']
const BOTTOM_SECTIONS: SystemSection[] = ['archive', 'trash']
const SECTION_ICONS: Record<SystemSection, string> = {
  notes: 'notes',
  untagged: 'untagged',
  todo: 'todo',
  today: 'today',
  locked: 'locked',
  archive: 'archive',
  trash: 'trash',
}

function tagMenu(node: TagNode): MenuItem[] {
  return [
    { label: node.pinned ? '태그 고정 해제' : '태그 고정', icon: 'pin', onSelect: () => void setTagPinned(node.path, !node.pinned) },
    { label: '이름 바꾸기…', icon: 'compose', onSelect: () => void renameTagAction(node.path) },
    { separator: true },
    { label: '태그 삭제…', icon: 'trash', danger: true, onSelect: () => void deleteTagAction(node.path) },
  ]
}

function SectionRow({
  section,
  icon,
  label,
  count,
  depth = 0,
  expander,
  menu,
}: {
  section: Section
  icon: string
  label: string
  count?: number
  depth?: number
  expander?: { expanded: boolean; toggle: () => void }
  menu?: () => MenuItem[]
}) {
  const active = useUI((s) => sectionKey(s.section) === sectionKey(section))
  const showCounts = useSettings((s) => s.showTagCounts)
  const longPress = useLongPress((pos) => menu && showMenu(pos, menu()))
  return (
    <div
      className={`side-row${active ? ' active' : ''}`}
      style={{ paddingLeft: 12 + depth * 16 }}
      role="treeitem"
      aria-selected={active}
      tabIndex={0}
      onClick={() => {
        if (longPress.consumeClick()) return
        if (section.kind === 'tag') openTag(section.path)
        else useUI.getState().selectSection(section)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.currentTarget as HTMLElement).click()
      }}
      onContextMenu={(e) => {
        if (!menu) return
        e.preventDefault()
        showMenu({ x: e.clientX, y: e.clientY }, menu())
      }}
      {...longPress.handlers}
    >
      <span
        className={`side-expander${expander ? '' : ' empty'}`}
        onClick={(e) => {
          if (!expander) return
          e.stopPropagation()
          expander.toggle()
        }}
      >
        {expander && <Icon name={expander.expanded ? 'chevronDown' : 'chevronRight'} size={12} />}
      </span>
      <Icon name={icon} size={17} className="side-icon" />
      <span className="side-label">{label}</span>
      {showCounts && count !== undefined && count > 0 && <span className="side-count">{count}</span>}
    </div>
  )
}

function TagTree({ nodes, depth }: { nodes: TagNode[]; depth: number }) {
  const expanded = useSettings((s) => s.expandedTags)
  return (
    <>
      {nodes.map((node) => {
        const isOpen = expanded.includes(node.key)
        return (
          <div key={node.key} role="group">
            <SectionRow
              section={{ kind: 'tag', path: node.path }}
              icon="hash"
              label={node.name}
              count={node.count}
              depth={depth}
              menu={() => tagMenu(node)}
              expander={
                node.children.length
                  ? {
                      expanded: isOpen,
                      toggle: () => {
                        const s = useSettings.getState()
                        s.set({
                          expandedTags: isOpen ? s.expandedTags.filter((k) => k !== node.key) : [...s.expandedTags, node.key],
                        })
                      },
                    }
                  : undefined
              }
            />
            {isOpen && node.children.length > 0 && <TagTree nodes={node.children} depth={depth + 1} />}
          </div>
        )
      })}
    </>
  )
}

export function Sidebar() {
  const { notes, tagTree, pinnedTags } = useData()
  const lockKey = useUI((s) => s.lockKey)
  const currentTag = useUI((s) => (s.section.kind === 'tag' ? s.section.path : null))

  const counts = useMemo(() => {
    const now = Date.now()
    const out = {} as Record<SystemSection, number>
    for (const s of [...TOP_SECTIONS, ...BOTTOM_SECTIONS]) out[s] = notes.filter((n) => inSection(n, { kind: s }, now)).length
    return out
  }, [notes])

  // 선택한 하위 태그가 보이도록 상위 태그를 펼칩니다.
  useEffect(() => {
    if (!currentTag || !currentTag.includes('/')) return
    const parts = currentTag.split('/')
    const keys = parts.slice(0, -1).map((_, i) => tagKey(parts.slice(0, i + 1).join('/')))
    const s = useSettings.getState()
    const missing = keys.filter((k) => !s.expandedTags.includes(k))
    if (missing.length) s.set({ expandedTags: [...s.expandedTags, ...missing] })
  }, [currentTag])

  const systemMenu = (kind: SystemSection): (() => MenuItem[]) | undefined => {
    if (kind === 'trash') return () => [{ label: '휴지통 비우기…', icon: 'trash', danger: true, onSelect: () => void emptyTrashAction() }]
    if (kind === 'locked' && lockKey) return () => [{ label: '지금 잠그기', icon: 'locked', onSelect: lockNow }]
    return undefined
  }

  return (
    <aside className="sidebar" aria-label="사이드바">
      <div className="pane-header sidebar-header">
        <span className="app-title">Penguin</span>
        <button className="icon-btn" title="설정 (⌘,)" onClick={() => useUI.getState().openSettings()}>
          <Icon name="settings" />
        </button>
      </div>
      <nav className="sidebar-scroll" role="tree">
        {TOP_SECTIONS.filter((s) => s !== 'locked' || counts.locked > 0).map((s) => (
          <SectionRow
            key={s}
            section={{ kind: s }}
            icon={s === 'locked' && lockKey ? 'unlocked' : SECTION_ICONS[s]}
            label={SECTION_LABELS[s]}
            count={counts[s]}
            menu={systemMenu(s)}
          />
        ))}

        {pinnedTags.length > 0 && (
          <>
            <div className="side-heading">고정됨</div>
            {pinnedTags.map((node) => (
              <SectionRow
                key={'pin:' + node.key}
                section={{ kind: 'tag', path: node.path }}
                icon="pin"
                label={node.path}
                count={node.count}
                menu={() => tagMenu(node)}
              />
            ))}
          </>
        )}

        {tagTree.length > 0 && <div className="side-heading">태그</div>}
        <TagTree nodes={tagTree} depth={0} />

        <div className="side-spacer" />
        {BOTTOM_SECTIONS.map((s) => (
          <SectionRow
            key={s}
            section={{ kind: s }}
            icon={SECTION_ICONS[s]}
            label={SECTION_LABELS[s]}
            count={counts[s]}
            menu={systemMenu(s)}
          />
        ))}
      </nav>
    </aside>
  )
}
