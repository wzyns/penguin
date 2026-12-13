import { useEffect, useRef, useState, type ReactNode } from 'react'
import { changeLockPassword, ensureLockKey, lockNow } from '../actions'
import { eraseAllData, getLockConfig } from '../db/repo'
import { FONT_GROUP_LABELS, FONTS, loadAllFonts, type FontGroup } from '../lib/fonts'
import { useSettings, type Settings as SettingsShape } from '../store/settings'
import { useUI } from '../store/ui'
import { THEMES, type Theme } from '../styles/themes'
import { modKey } from './hooks'
import { Icon } from './Icon'
import { confirmDialog, toast } from './overlay'

/** 내보내기·가져오기 모듈(marked, jszip)은 쓸 때 불러옵니다. */
const exporter = () => import('../lib/exporter')

const TABS: { id: string; label: string; icon: string }[] = [
  { id: 'general', label: '일반', icon: 'settings' },
  { id: 'themes', label: '테마', icon: 'highlight' },
  { id: 'typography', label: '글꼴', icon: 'format' },
  { id: 'editor', label: '편집기', icon: 'compose' },
  { id: 'security', label: '잠금', icon: 'locked' },
  { id: 'data', label: '데이터', icon: 'archive' },
  { id: 'help', label: '도움말', icon: 'help' },
]

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <div>{label}</div>
        {hint && <div className="set-hint">{hint}</div>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

function Toggle<K extends keyof SettingsShape>({ k }: { k: K }) {
  const value = useSettings((s) => s[k]) as boolean
  return (
    <button
      role="switch"
      aria-checked={value}
      className={`switch${value ? ' on' : ''}`}
      onClick={() => useSettings.getState().set({ [k]: !value } as Partial<SettingsShape>)}
    >
      <span />
    </button>
  )
}

function Select<K extends keyof SettingsShape>({ k, options }: { k: K; options: { value: string | number; label: string }[] }) {
  const value = useSettings((s) => s[k])
  return (
    <select
      value={String(value)}
      onChange={(e) => {
        const opt = options.find((o) => String(o.value) === e.target.value)
        if (opt) useSettings.getState().set({ [k]: opt.value } as Partial<SettingsShape>)
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function Slider<K extends keyof SettingsShape>({
  k,
  min,
  max,
  step,
  format,
}: {
  k: K
  min: number
  max: number
  step: number
  format: (v: number) => string
}) {
  const value = useSettings((s) => s[k]) as number
  return (
    <div className="slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => useSettings.getState().set({ [k]: Number(e.target.value) } as Partial<SettingsShape>)}
      />
      <span className="slider-value">{format(value)}</span>
    </div>
  )
}

function ThemeCard({ theme, selected, onSelect }: { theme: Theme; selected: boolean; onSelect: () => void }) {
  const v = theme.vars
  return (
    <button className={`theme-card${selected ? ' selected' : ''}`} onClick={onSelect} aria-pressed={selected}>
      <div className="theme-swatch" style={{ background: v['--editor-bg'] }}>
        <div style={{ background: v['--sidebar-bg'] }} className="sw-side" />
        <div style={{ background: v['--list-bg'] }} className="sw-list" />
        <div className="sw-editor">
          <div style={{ background: v['--fg'], width: '70%' }} />
          <div style={{ background: v['--muted'], width: '90%' }} />
          <div style={{ background: v['--accent'], width: '30%' }} />
        </div>
      </div>
      <span>{theme.name}</span>
    </button>
  )
}

/** 지금 화면에 다크 테마가 적용되어 있는지 돌려줍니다. 다른 쪽 테마를 고르면 그 모양으로 바꿉니다. */
const effectiveDark = (mode: SettingsShape['themeMode']) =>
  mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)

function ThemesTab() {
  const s = useSettings()
  return (
    <>
      <Row label="모양">
        <Select
          k="themeMode"
          options={[
            { value: 'system', label: '시스템 설정 따르기' },
            { value: 'light', label: '라이트' },
            { value: 'dark', label: '다크' },
          ]}
        />
      </Row>
      <h3 className="set-section">라이트 테마</h3>
      <div className="theme-grid">
        {THEMES.filter((t) => !t.dark).map((t) => (
          <ThemeCard
            key={t.id}
            theme={t}
            selected={s.lightTheme === t.id}
            onSelect={() => s.set({ lightTheme: t.id, ...(effectiveDark(s.themeMode) ? { themeMode: 'light' } : {}) })}
          />
        ))}
      </div>
      <h3 className="set-section">다크 테마</h3>
      <div className="theme-grid">
        {THEMES.filter((t) => t.dark).map((t) => (
          <ThemeCard
            key={t.id}
            theme={t}
            selected={s.darkTheme === t.id}
            onSelect={() => s.set({ darkTheme: t.id, ...(!effectiveDark(s.themeMode) ? { themeMode: 'dark' } : {}) })}
          />
        ))}
      </div>
    </>
  )
}

function FontPicker() {
  const current = useSettings((s) => s.font)
  // 미리보기를 위해 글꼴 CSS를 모두 불러옵니다. 실제 파일은 미리보기 글자만큼만 내려받습니다.
  useEffect(() => {
    void loadAllFonts()
  }, [])
  const groups = (Object.keys(FONT_GROUP_LABELS) as FontGroup[]).map((g) => ({ g, fonts: FONTS.filter((f) => f.group === g) }))
  return (
    <div className="font-picker">
      {groups.map(({ g, fonts }) => (
        <div key={g}>
          <h3 className="set-section">{FONT_GROUP_LABELS[g]}</h3>
          <div className="font-grid">
            {fonts.map((f) => (
              <button
                key={f.id}
                className={`font-card${f.id === current ? ' selected' : ''}`}
                aria-pressed={f.id === current}
                onClick={() => useSettings.getState().set({ font: f.id })}
              >
                <span className="font-sample" style={{ fontFamily: f.stack }}>
                  가나다 Aa
                </span>
                <span className="font-name">{f.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function TypographyTab() {
  return (
    <>
      <FontPicker />
      <h3 className="set-section">크기와 간격</h3>
      <Row label="글자 크기">
        <Slider k="fontSize" min={12} max={26} step={1} format={(v) => `${v}pt`} />
      </Row>
      <Row label="줄 간격">
        <Slider k="lineHeight" min={1.2} max={2.2} step={0.05} format={(v) => v.toFixed(2)} />
      </Row>
      <Row label="줄 너비" hint="편집기 본문의 최대 너비입니다.">
        <Slider k="lineWidth" min={28} max={80} step={1} format={(v) => (v >= 80 ? '전체' : `${v}em`)} />
      </Row>
      <Row label="문단 간격">
        <Slider k="paragraphSpacing" min={0} max={1.5} step={0.05} format={(v) => `${v.toFixed(2)}em`} />
      </Row>
      <div className="typo-preview" style={{ fontFamily: 'var(--editor-font)' }}>
        <div className="typo-h1">제목 미리보기</div>
        <p>
          Penguin은 <strong>마크다운</strong>으로 쓰는 노트입니다. <mark>하이라이트</mark>, <span className="tok-hashtag cm-hashtag">#태그</span>와
          [[노트 링크]]를 쓸 수 있습니다.
        </p>
      </div>
    </>
  )
}

function GeneralTab() {
  return (
    <>
      <h3 className="set-section">노트 목록</h3>
      <Row label="정렬 기준">
        <Select
          k="sortBy"
          options={[
            { value: 'updatedAt', label: '수정한 날짜' },
            { value: 'createdAt', label: '만든 날짜' },
            { value: 'title', label: '제목' },
          ]}
        />
      </Row>
      <Row label="정렬 순서">
        <Select
          k="sortDir"
          options={[
            { value: 'desc', label: '내림차순' },
            { value: 'asc', label: '오름차순' },
          ]}
        />
      </Row>
      <Row label="고정한 노트를 맨 위에">
        <Toggle k="pinnedOnTop" />
      </Row>
      <Row label="미리보기 줄 수">
        <Select
          k="previewLines"
          options={[
            { value: 0, label: '없음' },
            { value: 1, label: '1줄' },
            { value: 2, label: '2줄' },
            { value: 3, label: '3줄' },
          ]}
        />
      </Row>
      <Row label="목록에 이미지 표시">
        <Toggle k="showListImages" />
      </Row>
      <Row label="목록에 표시할 날짜">
        <Select
          k="listDate"
          options={[
            { value: 'updatedAt', label: '수정한 날짜' },
            { value: 'createdAt', label: '만든 날짜' },
          ]}
        />
      </Row>
      <Row label="사이드바에 노트 개수 표시">
        <Toggle k="showTagCounts" />
      </Row>
      <h3 className="set-section">새 노트</h3>
      <Row label="제목(H1)으로 시작" hint="새 노트의 첫 줄을 '# '로 시작합니다.">
        <Toggle k="newNoteHeading" />
      </Row>
      <Row label="태그에서 만든 노트의 태그 위치">
        <Select
          k="tagPosition"
          options={[
            { value: 'top', label: '제목 아래' },
            { value: 'bottom', label: '노트 끝' },
          ]}
        />
      </Row>
    </>
  )
}

function EditorTab() {
  return (
    <>
      <Row label="마크다운 숨기기" hint="커서가 없는 곳의 서식 기호(**, #, [[ ]] 등)를 감춥니다.">
        <Toggle k="hideMarkdown" />
      </Row>
      <Row label="맞춤법 검사와 자동 수정">
        <Toggle k="spellcheck" />
      </Row>
      <Row label="괄호·기호 자동 닫기" hint="( [ { ` 를 입력하면 닫는 기호를 함께 넣습니다.">
        <Toggle k="autoCloseMarkup" />
      </Row>
    </>
  )
}

function SecurityTab() {
  const lockKey = useUI((s) => s.lockKey)
  const [hasPassword, setHasPassword] = useState<boolean | null>(null)
  useEffect(() => {
    getLockConfig().then((c) => setHasPassword(!!c))
  }, [lockKey])
  return (
    <>
      <p className="set-desc">
        잠긴 노트는 비밀번호로 만든 키(AES-256)로 암호화해서 이 기기에만 저장합니다. 비밀번호는 저장하지 않으므로 잊으면 잠긴 노트를 복구할 수 없습니다.
      </p>
      <Row label="잠금 비밀번호" hint={hasPassword ? '설정됨' : '아직 설정하지 않았습니다.'}>
        <button className="btn" onClick={() => void (hasPassword ? changeLockPassword() : ensureLockKey())}>
          {hasPassword ? '비밀번호 변경…' : '비밀번호 설정…'}
        </button>
      </Row>
      <Row label="잠금 상태" hint={lockKey ? '잠긴 노트가 지금 열려 있습니다.' : '잠긴 노트가 잠겨 있습니다.'}>
        <button className="btn" disabled={!lockKey} onClick={lockNow}>
          지금 잠그기
        </button>
      </Row>
    </>
  )
}

function DataTab() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [usage, setUsage] = useState<string>('')
  const [persisted, setPersisted] = useState<boolean | null>(null)

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => {
      const mb = (n?: number) => `${((n ?? 0) / 1024 / 1024).toFixed(1)}MB`
      setUsage(`${mb(e.usage)} 사용 중`)
    })
    navigator.storage?.persisted?.().then(setPersisted)
  }, [])

  return (
    <>
      <h3 className="set-section">가져오기·내보내기</h3>
      <Row label="노트 가져오기" hint="Markdown·텍스트 파일, zip(TextBundle 포함), Penguin 백업을 가져옵니다.">
        <button className="btn" onClick={() => fileRef.current?.click()}>
          파일 선택…
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".md,.markdown,.txt,.text,.zip,.json,.textpack,.bearbk,text/markdown,text/plain,application/zip,application/json"
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (!files.length) return
            try {
              const n = await (await exporter()).importFiles(files)
              toast(`노트 ${n}개를 가져왔습니다.`)
            } catch (err) {
              toast(`가져오지 못했습니다: ${(err as Error).message}`)
            }
          }}
        />
      </Row>
      <Row label="모든 노트를 Markdown으로 내보내기" hint="잠긴 노트와 휴지통은 제외합니다.">
        <button
          className="btn"
          onClick={async () => {
            const n = await (await exporter()).exportAllMarkdown()
            toast(`노트 ${n}개를 내보냈습니다.`)
          }}
        >
          내보내기…
        </button>
      </Row>
      <Row label="백업" hint="첨부 파일과 잠긴 노트(암호화 상태)를 포함한 전체 백업 파일을 만듭니다.">
        <button className="btn" onClick={async () => (await exporter()).backupAll()}>
          백업 파일 만들기…
        </button>
      </Row>
      <h3 className="set-section">저장 공간</h3>
      <Row
        label="이 기기에 저장"
        hint={
          persisted
            ? `영구 저장소로 지정되어 있습니다. ${usage}`
            : `브라우저가 공간이 부족할 때 지울 수 있습니다. 홈 화면(Dock)에 추가하면 더 안전합니다. ${usage}`
        }
      >
        <button
          className="btn"
          disabled={!!persisted}
          onClick={async () => {
            const ok = await navigator.storage?.persist?.()
            setPersisted(!!ok)
            toast(ok ? '영구 저장소로 지정했습니다.' : '브라우저가 요청을 거절했습니다.')
          }}
        >
          {persisted ? '지정됨' : '영구 저장 요청'}
        </button>
      </Row>
      <Row label="모든 데이터 지우기" hint="이 기기의 노트, 첨부, 설정을 모두 지웁니다.">
        <button
          className="btn danger"
          onClick={async () => {
            const ok = await confirmDialog({
              title: '모든 데이터를 지울까요?',
              message: '노트와 첨부 파일이 모두 영구 삭제되며 되돌릴 수 없습니다. 먼저 백업을 만드세요.',
              confirmLabel: '모두 지우기',
              danger: true,
            })
            if (!ok) return
            await eraseAllData()
            useUI.getState().selectNote(null, { pane: false })
            useUI.getState().setLockKey(null)
            toast('모든 데이터를 지웠습니다.')
          }}
        >
          지우기…
        </button>
      </Row>
    </>
  )
}

const SHORTCUTS: [string, string][] = [
  ['새 노트', `${modKey}N`],
  ['노트 검색', `⌥${modKey}F`],
  ['노트 안에서 찾기', `${modKey}F`],
  ['편집기만 / 목록+편집기 / 전체 보기', '⌃1 / ⌃2 / ⌃3'],
  ['노트 정보', `⇧${modKey}I`],
  ['노트 고정', `⇧${modKey}P`],
  ['노트 인쇄·PDF로 저장', `${modKey}P`],
  ['노트 복제', `⇧${modKey}D`],
  ['휴지통으로 이동', `${modKey}⌫`],
  ['설정', `${modKey},`],
  ['제목 1~6', `${modKey}1 ~ ${modKey}6`],
  ['굵게 / 기울임 / 밑줄', `${modKey}B / ${modKey}I / ${modKey}U`],
  ['취소선 / 하이라이트 / 코드', `⇧${modKey}E / ⇧${modKey}H / ⇧${modKey}C`],
  ['링크', `${modKey}K`],
  ['글머리 기호 / 번호 목록', `${modKey}L / ⇧${modKey}L`],
  ['할 일 / 완료 표시', `${modKey}T / ${modKey}↩`],
  ['인용 / 코드 블록 / 구분선', `${modKey}' / ⌥${modKey}C / ⇧${modKey}↩`],
  ['들여쓰기 / 내어쓰기', 'Tab / ⇧Tab'],
]

const MARKUP: [string, string][] = [
  ['# 제목', '제목 1~6 (#~######)'],
  ['**굵게**', '굵게'],
  ['*기울임*', '기울임'],
  ['~밑줄~', '밑줄'],
  ['~~취소선~~', '취소선'],
  ['==하이라이트==', '하이라이트'],
  ['`코드`', '인라인 코드'],
  ['```', '코드 블록 (언어 이름 지정 가능)'],
  ['- 항목', '글머리 기호 목록'],
  ['1. 항목', '번호 목록'],
  ['- [ ] 할 일', '할 일 (완료: - [x])'],
  ['> 인용', '인용'],
  ['---', '구분선'],
  ['[글자](https://…)', '링크'],
  ['[[노트 제목]]', '노트 링크 ([[제목/소제목]], [[제목|별칭]])'],
  ['#태그 #상위/하위', '태그와 중첩 태그'],
  ['#여러 단어 태그#', '공백이 있는 태그'],
]

const SEARCH: [string, string][] = [
  ['단어 "정확한 구절" -제외', '모든 단어 포함, 구절 일치, 제외어'],
  ['#태그 -#태그', '태그 포함·제외'],
  ['@todo @done @task', '할 일이 남은 노트 / 완료 항목 / 할 일 항목이 있는 노트'],
  ['@tagged @untagged @pinned @locked', '태그 있음 / 없음 / 고정 / 잠김'],
  ['@images @files @attachments @code', '이미지 / 파일 / 첨부 / 코드 포함'],
  ['@title @untitled @empty', '제목에서만 검색 / 제목 없음 / 빈 노트'],
  ['@wikilinks @backlinks', '노트 링크 포함 / 다른 노트가 링크함'],
  ['@today @yesterday @last7days', '수정일 기준'],
  ['@date(2026-12-01) @date(>2026-11)', '수정일 지정 (<, > 가능)'],
  ['@ctoday @cdate(2026)', '생성일 기준'],
]

function HelpTab() {
  return (
    <>
      <h3 className="set-section">키보드 단축키</h3>
      <table className="help-table">
        <tbody>
          {SHORTCUTS.map(([a, b]) => (
            <tr key={a}>
              <td>{a}</td>
              <td>
                <kbd>{b}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="set-section">마크업</h3>
      <table className="help-table">
        <tbody>
          {MARKUP.map(([a, b]) => (
            <tr key={a}>
              <td>
                <code>{a}</code>
              </td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="set-section">검색</h3>
      <table className="help-table">
        <tbody>
          {SEARCH.map(([a, b]) => (
            <tr key={a}>
              <td>
                <code>{a}</code>
              </td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="set-desc">
        iPhone에서는 Safari의 공유 버튼 → "홈 화면에 추가", Mac에서는 Safari의 파일 메뉴 → "Dock에 추가"로 앱처럼 설치할 수 있습니다. 설치하면 오프라인에서도
        동작합니다.
      </p>
    </>
  )
}

export function SettingsDialog() {
  const open = useUI((s) => s.settingsOpen)
  const tab = useUI((s) => s.settingsTab)
  const [mobileTab, setMobileTab] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setMobileTab(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && useUI.getState().closeSettings()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null
  const select = (id: string) => {
    useUI.getState().openSettings(id)
    setMobileTab(id)
  }
  const current = TABS.find((t) => t.id === tab) ?? TABS[0]

  return (
    <div
      className="overlay-backdrop settings-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && useUI.getState().closeSettings()}
    >
      <div className={`settings${mobileTab ? ' mobile-detail' : ''}`} role="dialog" aria-modal="true" aria-label="설정">
        <nav className="settings-nav">
          <div className="settings-nav-title">설정</div>
          {TABS.map((t) => (
            <button key={t.id} className={`settings-tab${t.id === current.id ? ' active' : ''}`} onClick={() => select(t.id)}>
              <Icon name={t.icon} size={16} /> {t.label}
              <Icon name="chevronRight" size={14} className="mobile-only chevron" />
            </button>
          ))}
        </nav>
        <div className="settings-body">
          <div className="settings-header">
            <button className="icon-btn mobile-only" aria-label="뒤로" onClick={() => setMobileTab(null)}>
              <Icon name="back" />
            </button>
            <h2>{current.label}</h2>
            <button className="icon-btn" aria-label="닫기" onClick={() => useUI.getState().closeSettings()}>
              <Icon name="close" />
            </button>
          </div>
          <div className="settings-scroll">
            {current.id === 'general' && <GeneralTab />}
            {current.id === 'themes' && <ThemesTab />}
            {current.id === 'typography' && <TypographyTab />}
            {current.id === 'editor' && <EditorTab />}
            {current.id === 'security' && <SecurityTab />}
            {current.id === 'data' && <DataTab />}
            {current.id === 'help' && <HelpTab />}
          </div>
        </div>
        <button className="icon-btn settings-close-mobile mobile-only" aria-label="닫기" onClick={() => useUI.getState().closeSettings()}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  )
}
