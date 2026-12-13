const DAY = 24 * 60 * 60 * 1000

export function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b)
}

export function isToday(ts: number, now = Date.now()): boolean {
  return isSameDay(ts, now)
}

const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
const monthDayFmt = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' })
const fullDateFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })
const fullFmt = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

/** 노트 목록에 쓰는 짧은 날짜입니다. 오늘은 시각, 어제는 "어제", 올해는 월·일입니다. */
export function formatListDate(ts: number, now = Date.now()): string {
  const today = startOfDay(now)
  if (ts >= today) return timeFmt.format(ts)
  if (ts >= today - DAY) return '어제'
  if (new Date(ts).getFullYear() === new Date(now).getFullYear()) return monthDayFmt.format(ts)
  return fullDateFmt.format(ts)
}

export function formatFullDate(ts: number): string {
  return fullFmt.format(ts)
}

export { DAY }
