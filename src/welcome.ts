import { db } from './db/db'
import { buildNote } from './db/repo'

const WELCOME = `# Penguin에 오신 것을 환영합니다 🐧

Penguin은 마크다운으로 쓰는 노트 앱입니다. 서식 기호를 입력하면 바로 서식이 적용됩니다.

## 글자 서식
**굵게**, *기울임*, ~밑줄~, ~~취소선~~, ==하이라이트==, \`인라인 코드\`를 쓸 수 있습니다.

## 할 일
- [x] Penguin 열어 보기
- [ ] 첫 노트 만들기 (⌘N)
- [ ] 태그로 노트 정리하기

## 태그와 링크
노트 어디에든 #시작하기 처럼 태그를 쓰면 사이드바에 나타납니다. #시작하기/중첩 태그 처럼 \`/\`로 하위 태그를 만들고, #여러 단어 태그# 처럼 공백이 있는 태그도 쓸 수 있습니다.

다른 노트는 [[마크다운 살펴보기]]처럼 대괄호 두 개로 링크합니다.

> 설정(⌘,)에서 테마, 글꼴, 마크다운 숨기기를 바꿀 수 있습니다.
`

const MARKDOWN = `# 마크다운 살펴보기

## 목록
- 글머리 기호 목록
	- 하위 항목은 Tab으로 들여씁니다.
1. 번호 목록
2. 두 번째 항목

## 코드
\`\`\`js
function hello(name) {
  return \`안녕하세요, \${name}님\`
}
\`\`\`

## 표
| 기능 | 단축키 |
| --- | --- |
| 새 노트 | ⌘N |
| 노트 검색 | ⌥⌘F |

---

[Penguin 소스](https://example.com) 같은 링크는 ⌘를 누른 채 클릭하면 열립니다.

#시작하기
`

export async function seedWelcomeNotes() {
  if (await db.kv.get('welcomed')) return
  await db.kv.put({ key: 'welcomed', value: true })
  if ((await db.notes.count()) > 0) return
  const now = Date.now()
  await db.notes.bulkAdd([
    buildNote(MARKDOWN, { createdAt: now - 1000, updatedAt: now - 1000 }),
    buildNote(WELCOME, { createdAt: now, updatedAt: now, pinned: true }),
  ])
}
