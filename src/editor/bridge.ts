/**
 * 편집기와 앱 사이의 연결점입니다. 편집기 확장은 React 바깥에서 동작하므로
 * 앱이 시작할 때 이 객체의 함수를 채워 넣습니다.
 */
export interface EditorBridge {
  getTags: () => string[]
  getTitles: () => string[]
  openTag: (path: string) => void
  openWikiLink: (target: string) => void
  openUrl: (url: string) => void
  openImage: (src: string) => void
  openAttachment: (id: string) => void
  /** 붙여넣거나 끌어 놓은 파일을 첨부로 저장하고 본문에 넣을 마크다운을 돌려줍니다. */
  saveFiles: (files: File[]) => Promise<string[]>
}

export const bridge: EditorBridge = {
  getTags: () => [],
  getTitles: () => [],
  openTag: () => {},
  openWikiLink: () => {},
  openUrl: (url) => window.open(url, '_blank', 'noopener'),
  openImage: () => {},
  openAttachment: () => {},
  saveFiles: async () => [],
}
