import { describe, expect, it } from 'vitest'
import {
  analyzeNote,
  extractHeadings,
  extractPreview,
  extractTitle,
  noteStats,
  removeTagFromText,
  renameTagInText,
  toggleTaskAt,
} from './analyze'
import { bearParser, matchHashtag, wikiTargetCandidates } from './syntax'

const nodeNames = (text: string) => {
  const names: string[] = []
  bearParser.parse(text).iterate({ enter: (n) => void names.push(n.name) })
  return names
}

describe('제목과 미리보기', () => {
  it('첫 줄을 제목으로 쓰고 마크업을 걷어 냅니다', () => {
    expect(extractTitle('# **안녕** ==세상==\n본문')).toBe('안녕 세상')
    expect(extractTitle('\n\n  첫 줄  \n둘째 줄')).toBe('첫 줄')
    expect(extractTitle('')).toBe('')
  })

  it('미리보기는 제목 다음 줄부터 만듭니다', () => {
    expect(extractPreview('# 제목\n- [ ] 할 일\n> 인용 [링크](http://a.b)\n\n---\n끝')).toBe('할 일 인용 링크 끝')
  })
})

describe('태그', () => {
  it('단순·중첩·여러 단어 태그를 찾습니다', () => {
    const d = analyzeNote('# 제목\n#work 그리고 #프로젝트/펭귄, #여러 단어 태그# 끝')
    expect(d.tags).toEqual(['work', '여러 단어 태그', '프로젝트/펭귄'])
    expect(d.tagKeys.sort()).toEqual(['work', '여러 단어 태그', '프로젝트', '프로젝트/펭귄'].sort())
  })

  it('대소문자가 다른 같은 태그는 하나로 봅니다', () => {
    expect(analyzeNote('#Work #work #WORK').tags).toEqual(['Work'])
  })

  it('제목·코드·URL·숫자는 태그가 아닙니다', () => {
    const d = analyzeNote('# 제목\n`#code` http://a.com/#anchor 이슈 #123 abc#def\n```\n#fenced\n```')
    expect(d.tags).toEqual([])
  })

  it('끝의 문장 부호는 태그에 넣지 않습니다', () => {
    expect(analyzeNote('끝에 #태그. 그리고 (#괄호)').tags).toEqual(['괄호', '태그'])
  })

  it('matchHashtag 규칙', () => {
    expect(matchHashtag('tag rest')).toEqual({ length: 3, multiword: false })
    expect(matchHashtag('a b# c')).toEqual({ length: 4, multiword: true })
    expect(matchHashtag(' nope')).toBeNull()
    expect(matchHashtag('#')).toBeNull()
  })

  it('태그 이름 바꾸기는 하위 태그까지 바꿉니다', () => {
    const text = '#a/b 와 #a 그리고 #ab 와 #A/c'
    expect(renameTagInText(text, 'a', 'x y')).toBe('#x y/b# 와 #x y# 그리고 #ab 와 #x y/c#')
    expect(renameTagInText(text, 'a/b', 'z')).toBe('#z 와 #a 그리고 #ab 와 #A/c')
  })

  it('태그 삭제는 본문에서 태그만 지웁니다', () => {
    expect(removeTagFromText('메모 #a/b 끝 #ab', 'a')).toBe('메모 끝 #ab')
  })
})

describe('문법', () => {
  it('세텍스트 제목 대신 구분선으로 읽습니다', () => {
    const names = nodeNames('문단\n---\n')
    expect(names).toContain('HorizontalRule')
    expect(names).not.toContain('SetextHeading2')
  })

  it('하이라이트·밑줄·취소선을 구분합니다', () => {
    const names = nodeNames('==a== ~b~ ~~c~~')
    expect(names).toContain('Highlight')
    expect(names).toContain('Underline')
    expect(names).toContain('Strikethrough')
  })

  it('들여쓴 줄은 코드 블록이 아닙니다', () => {
    expect(nodeNames('문단\n\n    들여쓰기')).not.toContain('CodeBlock')
  })

  it('위키 링크 대상 후보', () => {
    expect(wikiTargetCandidates('노트/소제목')).toEqual([{ title: '노트/소제목' }, { title: '노트', heading: '소제목' }])
  })
})

describe('노트 분석', () => {
  it('할 일, 링크, 코드, 첨부를 셉니다', () => {
    const d = analyzeNote(
      '# T\n- [ ] 하나\n- [x] 둘\n* [X] 셋\n[[다른 노트|별칭]] `x` ![](attachment:img1) [f](attachment:file1)',
    )
    expect(d.todoOpen).toBe(1)
    expect(d.todoDone).toBe(2)
    expect(d.links).toEqual(['다른 노트'])
    expect(d.hasCode).toBe(true)
    expect(d.images).toEqual(['attachment:img1'])
    expect(d.files).toEqual(['attachment:file1'])
  })

  it('할 일 상태를 바꿉니다', () => {
    const text = '- [ ] a'
    expect(toggleTaskAt(text, 2)).toBe('- [x] a')
    expect(toggleTaskAt('- [x] a', 2)).toBe('- [ ] a')
  })

  it('제목 목록과 통계', () => {
    expect(extractHeadings('# 하나\n본문\n## 둘\n```\n# 코드\n```').map((h) => [h.level, h.text])).toEqual([
      [1, '하나'],
      [2, '둘'],
    ])
    const s = noteStats('# 제목\n안녕 세상\n\n**굵은** 글')
    expect(s.words).toBe(5)
    expect(s.paragraphs).toBe(3)
  })
})
