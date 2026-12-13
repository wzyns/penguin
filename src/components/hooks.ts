import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** 터치에서 길게 누르기를 오른쪽 클릭(컨텍스트 메뉴)처럼 다룹니다. */
export function useLongPress(onLongPress: (pos: { x: number; y: number }) => void, ms = 480) {
  const timer = useRef<number | null>(null)
  const fired = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }

  const handlers = {
    onPointerDown(e: ReactPointerEvent) {
      fired.current = false
      if (e.pointerType !== 'touch') return
      start.current = { x: e.clientX, y: e.clientY }
      clear()
      timer.current = window.setTimeout(() => {
        fired.current = true
        clearStraySelection()
        navigator.vibrate?.(10)
        onLongPress(start.current!)
      }, ms)
    },
    onPointerMove(e: ReactPointerEvent) {
      if (!start.current) return
      if (Math.abs(e.clientX - start.current.x) > 8 || Math.abs(e.clientY - start.current.y) > 8) clear()
    },
    onPointerUp: clear,
    onPointerCancel: clear,
  }
  return {
    handlers,
    /** 길게 누르기가 실행됐으면 이어지는 click을 무시해야 합니다. */
    consumeClick() {
      if (fired.current) {
        fired.current = false
        return true
      }
      return false
    },
  }
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    on()
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const modKey = isMac ? '⌘' : 'Ctrl+'

/**
 * iPhone의 시트처럼 손잡이를 아래로 끌어 닫습니다. 좁은 화면에서만 끌기와 닫힘 애니메이션을 씁니다.
 */
export function useSheetDrag(onClose: () => void) {
  const sheetRef = useRef<HTMLElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; lastY: number; lastT: number; v: number } | null>(null)
  const narrow = () => window.matchMedia('(max-width: 700px)').matches

  const setPos = (dy: number, animate: boolean) => {
    const el = sheetRef.current
    const bd = backdropRef.current
    if (!el) return
    el.style.transition = animate ? 'transform .24s cubic-bezier(.2,.8,.2,1)' : 'none'
    el.style.transform = dy ? `translateY(${dy}px)` : ''
    if (bd) {
      bd.style.transition = animate ? 'opacity .24s' : 'none'
      bd.style.opacity = dy ? String(Math.max(0, 1 - dy / el.offsetHeight)) : ''
    }
  }

  const close = () => {
    const el = sheetRef.current
    if (!el || !narrow()) return onClose()
    setPos(el.offsetHeight, true)
    window.setTimeout(onClose, 220)
  }

  const handlers = {
    onTouchStart(e: React.TouchEvent) {
      if (!narrow()) return
      const t = e.touches[0]
      drag.current = { y: t.clientY, lastY: t.clientY, lastT: e.timeStamp, v: 0 }
    },
    onTouchMove(e: React.TouchEvent) {
      const d = drag.current
      if (!d) return
      const t = e.touches[0]
      setPos(Math.max(0, t.clientY - d.y), false)
      d.v = (t.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastT)
      d.lastY = t.clientY
      d.lastT = e.timeStamp
    },
    onTouchEnd() {
      const d = drag.current
      drag.current = null
      if (!d) return
      const dy = d.lastY - d.y
      if (dy > 110 || (d.v > 0.5 && dy > 20)) close()
      else setPos(0, true)
    },
  }

  return { sheetRef, backdropRef, handlers, close }
}

/** 텍스트 선택을 허용하는 곳(편집기 본문, 입력 칸)인지 확인합니다. */
export function isSelectableTarget(target: EventTarget | Node | null): boolean {
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  return !!el?.closest('input, textarea, select, .cm-content')
}

/** 편집기·입력 칸 밖에 잡힌 선택 영역을 지웁니다. */
export function clearStraySelection() {
  const sel = window.getSelection()
  if (sel && sel.rangeCount && !isSelectableTarget(sel.anchorNode)) sel.removeAllRanges()
}

/**
 * 편집기와 입력 칸 밖에서는 텍스트 선택이 시작되지 않게 막습니다.
 * CSS(user-select)만으로는 iOS에서 길게 누를 때 선택이 생기는 경우가 있어 함께 씁니다.
 */
export function usePreventStraySelection() {
  useEffect(() => {
    const onSelectStart = (e: Event) => {
      if (!isSelectableTarget(e.target)) e.preventDefault()
    }
    document.addEventListener('selectstart', onSelectStart)
    return () => document.removeEventListener('selectstart', onSelectStart)
  }, [])
}
