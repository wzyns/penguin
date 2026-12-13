import { useEffect, useMemo, useState } from 'react'
import { openNote, openTag } from '../actions'
import type { Note } from '../db/db'
import { readNoteText } from '../db/repo'
import { extractHeadings, noteStats } from '../lib/analyze'
import { formatFullDate } from '../lib/dates'
import { backlinksOf, useData } from '../store/data'
import { useUI } from '../store/ui'
import { useSheetDrag } from './hooks'
import { Icon } from './Icon'

function useNoteText(note: Note | undefined): string {
  const lockKey = useUI((s) => s.lockKey)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!note) return setText('')
    if (!note.locked) return setText(note.text)
    if (!lockKey) return setText('')
    let alive = true
    readNoteText(note, lockKey).then((t) => alive && setText(t), () => alive && setText(''))
    return () => {
      alive = false
    }
  }, [note, lockKey])
  return text
}

export function InfoPanel() {
  const data = useData()
  const selectedId = useUI((s) => s.selectedId)
  const note = selectedId ? data.byId.get(selectedId) : undefined
  const text = useNoteText(note)
  const stats = useMemo(() => noteStats(text), [text])
  const headings = useMemo(() => extractHeadings(text), [text])
  const backlinks = useMemo(() => (note ? backlinksOf(data, note) : []), [data, note])
  const sheet = useSheetDrag(() => useUI.getState().toggleInfo(false))

  if (!note) return null
  return (
    <>
      <div className="info-sheet-backdrop" ref={sheet.backdropRef} onClick={sheet.close} />
      <aside className="info-panel" aria-label="노트 정보" ref={sheet.sheetRef}>
        <div className="sheet-grabber" {...sheet.handlers} />
        <div className="pane-header info-header" {...sheet.handlers}>
          <span className="info-title">노트 정보</span>
          <button className="icon-btn" aria-label="닫기" onClick={() => useUI.getState().toggleInfo(false)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="info-scroll">
          <div className="info-stats">
            <div>
              <strong>{stats.words.toLocaleString()}</strong>
              <span>단어</span>
            </div>
            <div>
              <strong>{stats.characters.toLocaleString()}</strong>
              <span>글자</span>
            </div>
            <div>
              <strong>{stats.paragraphs.toLocaleString()}</strong>
              <span>문단</span>
            </div>
            <div>
              <strong>{stats.readingMinutes}분</strong>
              <span>읽는 시간</span>
            </div>
          </div>
          <dl className="info-dates">
            <dt>수정</dt>
            <dd>{formatFullDate(note.updatedAt)}</dd>
            <dt>생성</dt>
            <dd>{formatFullDate(note.createdAt)}</dd>
            {note.todoOpen + note.todoDone > 0 && (
              <>
                <dt>할 일</dt>
                <dd>
                  {note.todoDone} / {note.todoOpen + note.todoDone} 완료
                </dd>
              </>
            )}
          </dl>

          {note.tags.length > 0 && (
            <section>
              <h3>태그</h3>
              <div className="info-tags">
                {note.tags.map((t) => (
                  <button key={t} className="tag-chip" onClick={() => openTag(t)}>
                    #{t}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section>
            <h3>목차</h3>
            {headings.length ? (
              <ul className="info-toc">
                {headings.map((h, i) => (
                  <li key={i} style={{ paddingLeft: (h.level - 1) * 12 }}>
                    <button onClick={() => openNote(note.id, { pos: h.from, heading: h.text })}>{h.text || '(빈 제목)'}</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">제목이 없습니다.</p>
            )}
          </section>

          <section>
            <h3>이 노트를 링크한 노트</h3>
            {backlinks.length ? (
              <ul className="info-backlinks">
                {backlinks.map((b) => (
                  <li key={b.id}>
                    <button onClick={() => openNote(b.id)}>
                      <Icon name="backlink" size={14} /> {b.title || '제목 없음'}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">아직 없습니다. 다른 노트에서 [[{note.title || '제목'}]]으로 링크할 수 있습니다.</p>
            )}
          </section>
        </div>
      </aside>
    </>
  )
}
