# Herdr mods

Herdr 데스크톱 앱에 붙는 mod 모음입니다. 앱을 다시 빌드할 필요 없이 설치하면 바로 적용됩니다.

```powershell
.\install.ps1                # 전부
.\install.ps1 automations    # 하나만
```

`%USERPROFILE%\.config\herdr-app\mods\` 에 복사됩니다. 지우려면 그 폴더를 삭제하면 됩니다.
명령 팔레트(`Ctrl+Shift+P`)에서 엽니다. `sessions` 만 Files / Changes 옆의 버튼으로 엽니다.

| mod | 팔레트 | 하는 일 |
|---|---|---|
| `md-viewer` | Markdown viewer | Markdown 미리보기, 그 밖의 텍스트 파일은 색을 입혀 표시 |
| `html-viewer` | HTML viewer | HTML 파일을 실제 브라우저 엔진으로 그려서 표시 |
| `automations` | Automations | 에이전트나 명령을 주기적으로 실행 |
| `sessions` | (탭 줄의 Sessions 버튼) | 에이전트와 나눈 지난 대화를 찾아보고 이어서 하기 |

## md-viewer

- 현재 폴더의 `.md` 목록에서 고르거나 `Browse…` 로 엽니다. 파일이 바뀌면 자동으로 갱신됩니다.
- 목차(Outline), 원문 보기(Source), 문서 간 링크와 `#앵커` 이동, 한 줄을 차지하는 로컬 이미지(Windows).
- 터미널에 찍힌 `.md` 경로를 Ctrl+클릭하면 옆 창에 열립니다. 역슬래시(`\`) 경로와 파일 이름만 있는 텍스트는 Herdr가 링크로 인식하지 않습니다.
- Files 패널에서 누른 다른 텍스트 파일(JSON, YAML, 코드 등)도 같은 창에 구문 색과 함께 열립니다. 파일이 바뀌면 `Changed · Reload` 버튼이 나옵니다.
  색은 Herdr에 내장된 문법으로 입힙니다. TOML, INI, TypeScript, PowerShell 등은 가장 비슷한 문법을 씁니다(`language.js`).
  JSON과 YAML의 키를 값과 다른 색으로 구분하려면 이 저장소에서 빌드한 앱이 필요합니다.
- 그림(PNG, JPG, GIF, WebP, BMP, SVG)은 창에 맞춰 보여줍니다(Windows, 16 MB까지). 창보다 크면 `100%` 버튼으로 원래 크기로 봅니다.
  SVG는 `Source` 로 원문도 볼 수 있습니다. 그림이 바뀌면 파일을 다시 눌러야 반영됩니다.
- 텍스트는 1 MiB 이하 UTF-8 파일만 엽니다. 웹 이미지는 표시하지 않습니다(사내 빌드는 mod의 네트워크를 차단).

## html-viewer

Files 패널, 터미널의 Ctrl+클릭, Markdown 안의 링크로 연 HTML은 기본 브라우저에서 열립니다.
Herdr 안에서 보고 싶을 때만 팔레트에서 이 viewer를 여세요.

- 설치된 Edge(없으면 Chrome)를 임시 프로필로 화면 없이 실행해 페이지 전체를 그림으로 가져옵니다(`render.ps1`). JS로 그리는 차트도 보입니다.
- **그림이라서 페이지 안의 클릭이나 입력은 안 됩니다.** 그럴 때는 `Browser` 버튼으로 기본 브라우저에서 여세요.
- 보고서를 읽는 용도라 버튼은 목록(`←`)과 `Browser` 뿐이고, 창 너비에 맞춰 그립니다.
- 페이지는 네트워크에 접속하지 못합니다. CDN 스크립트나 웹 폰트가 필요한 페이지는 `Browser` 로 여세요.
- HTML이 바뀌면 다시 그립니다. 따로 있는 CSS나 JS만 바뀌었거나 HTML이 1 MiB를 넘으면 파일을 다시 열어야 반영됩니다.
- 높이 16,000px 이후는 잘립니다. Linux에서는 그림 대신 본문 텍스트만 보여줍니다.

## Files 패널 연결

설치하면 기본 Files 패널을 바탕으로 `files-viewer` 를 만들어 개인 레이아웃의 Files 자리에 넣습니다(Node.js 필요).
파일을 클릭하면 옆 창의 viewer로 열리고, `.html` 만 기본 브라우저로 열립니다.
Changes 패널도 같은 방식으로 `changes-space` 로 바꿉니다. 두 패널은 포커스된 터미널이 아니라 스페이스의 첫 번째 터미널이
있는 폴더(스페이스 이름과 같은 기준)를 보여주므로, 다른 탭이나 분할 창으로 옮겨도 바뀌지 않습니다.
Herdr가 업데이트되면 `install.ps1` 을 다시 실행해야 새 패널이 반영됩니다.
기본 레이아웃(`main`, `terminals`)은 Herdr가 시작할 때 되돌리므로 건드리지 않습니다.

## sessions

이 PC에 남아 있는 Claude Code, Codex, OpenCode, Pi의 대화 기록을 최신순으로 보여줍니다. 기록은 읽기만 합니다.

- `Space` 는 지금 스페이스의 첫 번째 터미널이 있는 폴더(git 저장소 안이면 저장소 전체)와 그 아래에서 연 대화, `All` 은 전부입니다. 제목, 첫 질문, 폴더, 에이전트 이름으로 검색합니다.
- 누르면 대화 내용이 나오고, `Resume` 을 누르면 그 폴더의 새 탭에서 이어집니다. 도구 실행 내역은 표시하지 않습니다.
- `claude -p`, `codex exec` 처럼 스크립트가 실행한 기록은 숨겨져 있습니다. `Scripted` 를 켜면 보입니다.
- OpenCode는 `opencode db` 명령으로 읽습니다. 이 명령이 없는 OpenCode 2.x는 지원하지 않습니다.
- WSL이나 다른 기기에 있는 기록은 나오지 않습니다.
- 기록 형식은 각 에이전트의 내부 형식이라 업데이트로 바뀔 수 있습니다. 읽는 부분은 `scan.ps1`(Linux는 `scan.sh`)과 `records.js` 입니다.

설치하면 기본 탭 줄을 바탕으로 `sheet-tabs-sessions` 를 만들어 개인 레이아웃에 넣습니다. Files 패널과 같은 방식이라
Node.js가 필요하고, Herdr가 업데이트되면 `install.ps1` 을 다시 실행해야 합니다.

## automations

에이전트에게 말로 시켜서 만들고 관리합니다. 두 가지 방법이 있습니다.

- 아무 폴더에서나 Claude Code나 Codex에게 "평일 9시마다 커밋 요약해줘", "아침 보고 잠깐 멈춰줘" 처럼 말합니다.
  Claude Code에서는 `/herdr-automations 평일 9시마다 커밋 요약`, Codex에서는 `$herdr-automations …` 으로 바로 부를 수 있습니다.
- `Automations` 창 위쪽 칸에 적고 `Ask` 를 누르면 새 탭에서 에이전트가 이어서 처리합니다.

`install.ps1` 이 `herdr-automations` 스킬을 `~/.claude/skills` 와 `~/.codex/skills` 에 설치합니다. 스킬은 `cli.cjs`(Node.js)로
열려 있는 Herdr에 요청을 보내고, 바뀐 내용은 Herdr 알림으로도 뜹니다. 직접 쓰려면 `node cli.cjs --help` 를 보세요.
폼(`Fill in a form`)과 목록의 스위치, `Run now` 도 그대로 쓸 수 있습니다.

- 실행 대상: 설치된 에이전트 + 프롬프트(새 탭) 또는 명령(창 없이 PowerShell, 최대 10분).
- 주기: N분/N시간마다, 또는 요일과 시각.
- 에이전트의 다음 실행: 새 탭 / 새 탭을 열고 끝난 이전 탭 닫기 / 같은 대화에 이어서.
- 이전 실행이 안 끝났으면 건너뜁니다. 꺼져 있던 동안 놓친 실행은 건너뛰거나 나중에 한 번 실행합니다.
- 실행 중이면 오른쪽 아래에 칩이 뜨고, 최근 60건의 결과가 남습니다. 명령이 실패하면 알림이 옵니다.
- **Herdr가 켜져 있을 때만 실행됩니다.**
- 권한이 필요한 작업에서는 에이전트가 멈추고 기다립니다. 무인으로 돌리려면 `Arguments` 에 권한 옵션을 넣으세요.

스케줄러는 레이아웃에 떠 있는 블록으로 동작하고, 설치할 때 개인 레이아웃에 추가됩니다.
기본 레이아웃(`main`, `terminals`)은 수정할 수 없어서 복제가 먼저 필요합니다(창에 버튼이 나옵니다).
**Herdr Pets를 다시 설치하면 `herdr-pets` 레이아웃이 새로 만들어져 스케줄러와 Ctrl+클릭 연결이 빠집니다.**
Files 패널 연결도 마찬가지입니다. `install.ps1` 을 다시 실행하면 모두 복구됩니다.

## 개발

이 폴더가 원본입니다. 여기서 고치고 `install.ps1` 을 실행하면 Herdr에 반영됩니다.

```sh
node --test herdr-mods/tests/mods.test.mjs
herdr-app check herdr-mods/mods/<name>
```

`md-viewer/viewer.js` 와 `html-viewer/viewer.js` 는 같은 파일이어야 합니다(테스트가 확인).
