# Herdr 사내 빌드

Windows와 Linux를 지원한다. 기준 버전은 `herdr-app` v0.1.21과 `herdr-core` v0.1.23이다.
두 저장소는 `internal` 브랜치를 사용하고 `upstream`에서 원본을 받는다. 기존 사내 Git 원격 주소는 유지한다.

## 한눈에 보기

| 영역 | 처리 |
|---|---|
| 이름 | Herdr. 실행 파일은 `herdr-app`, `hc`, `herdr-core` |
| 로컬 터미널, 탭·분할, 레이아웃, 에이전트 상태 표시, 로컬 git, 파일 패널 | 유지 |
| mod (JS 확장) | 유지. 단, 네트워크 접근은 차단하고 **검토한 사내 mod만 설치**(운영 정책) |
| 원격 머신 (SSH, `via`, 다른 코어의 접속) | 차단(코어). 앱 화면의 진입점 제거 |
| 텔레메트리 | 제거(전송 코드 삭제, 수집 항상 꺼짐) |
| 피드백 전송 | 제거(전송 코드 삭제, 명령·버튼 비활성) |
| 앱·코어 자동/수동 업데이트, 코어 설치 다운로드 | 차단. 설정에는 버전만 표시 |
| 릴리스 노트 미디어 다운로드 | 차단. 내장 `CHANGELOG.md`와 로컬 캐시만 읽음 |
| 중국 계열 에이전트 (DeepSeek Harness, Kimi, Qoder) | 제거 |
| 터미널 OSC 52 클립보드 쓰기 | 기본 꺼짐(설정으로 켤 수 있음) |
| 공개 릴리스 CI (R2 업로드, 서명·공증) | 워크플로 삭제 |
| Herdr 98 레이아웃 (`win98`) | 삭제 |
| 외부 mod 공유 안내 (herdr.dev, 공개 GitHub) | 사내 저장소 안내로 교체 |

## 설치된 Herdr와 함께 테스트하기

일반 실행은 기존 앱과 설정 폴더, 제어 소켓, 기본 코어 세션을 공유할 수 있다.
나란히 체크아웃한 두 저장소에서 각각 서브모듈을 준비하고 `cargo build --locked`로 디버그 빌드를 만든다.
상위 폴더에서 다음 명령을 실행한다.

```sh
python herdr-app/scripts/run-isolated.py
```

실행기는 기존 `HERDR_*`, `HC_*` 환경변수를 지우고 임시 `HERDR_APP_HOME`과 XDG 폴더,
임의의 `HC_SESSION`을 자식 프로세스에 설정한다. 로컬 빌드에서 복사한 `hc`만 앱에 제공한다.
창을 닫으면 테스트 터미널을 종료하고 설정을 폐기한다. 다시 시작하려면 실행기를 다시 호출한다.
설치 명령과 기본 세션을 대상으로 하는 `hc` 명령은 피한다. 작업 파일과 셸 권한은 평소와 같다.

macOS 패키지, 전용 메뉴·키 처리, launchd 서비스와 전용 CI는 제거했다.
의존성 해석에 필요한 GPUI 소스와 기존 확장 API의 호환 타입은 유지한다.

## 1. 원격 머신

| 기능 | 처리 | 위치 |
|---|---|---|
| ssh·`via` 명령 실행, 대상 검사, 로그인·로그아웃 | 거부 (`machines::disabled()`) | core `machines.rs` |
| 원격 Windows 설치(scp) | 거부 | core `machines.rs` (`install_windows`) |
| 부팅 시 저장된 머신에 재접속 루프 | 다이얼하지 않음. 저장된 머신은 unreachable로만 표시 | core `remote.rs` (`keep_up`) |
| 다른 코어의 접속(hello의 `core`) | 거부 | core `server.rs` |
| 설정 > Machines 섹션 | Windows의 로컬 WSL 선택만 Local terminal에 유지 | app `defaults/frame/settings/main.js` |
| 웰컴의 "다른 머신" 페이지(4쪽 → 3쪽), 소개 문구 | 제거 | app `defaults/frame/welcome/main.js` |
| 사이드바 하단 "Add machine" | 제거(하단 높이 69 → 41px) | app `defaults/mods/workspace-chrome/main.js`, `defaults/layouts/main.json` |
| `machine-add` mod (`~/.ssh/config` 읽기, 머신 추가 대화상자) | 삭제. 기존 설치본은 앱 시작 시 자동으로 지워짐(수정하지 않은 경우) | app `defaults/mods/machine-add/`, 관련 렌더 테스트, `scripts/machine-add.test.ts` |
| 에이전트 안내 문서 | "원격 머신은 꺼져 있음"을 명시 | app `defaults/AGENTS.md`, core `src/SKILL.md`, `skills/herdr-core/SKILL.md` |

- `machines.json`에 예전에 저장된 머신은 디스크에 남지만 연결하지 않는다.
- 로컬 연결은 유지된다: Unix 소켓, Windows named pipe(원격 클라이언트 거부, SDDL로 SYSTEM과 현재 사용자만 허용), `hc connect`.

## 2. 텔레메트리·피드백·업데이트

| 기능 | 처리 | 위치 |
|---|---|---|
| 사용 데이터 전송 (`telemetry.herdr.dev`) | `post` 삭제, `endpoint()`는 None, 수집 항상 꺼짐. 쌓인 큐는 삭제 | app `src/telemetry.rs` |
| 설정 > Privacy(텔레메트리 토글) | 제거 | settings `main.js` |
| 피드백 전송 (`telemetry.herdr.dev/v1/feedback`) | `post` 삭제, 항상 실패 | app `src/feedback.rs` |
| `app.feedback` 명령, `herdr-app feedback` CLI, 설정의 Send feedback 버튼, 웰컴 문구 | 명령은 즉시 실패, 버튼·문구 제거 | `window.rs`, `control.rs`, `main.rs`, `commands.rs`, settings·welcome |
| 앱 업데이트 확인·다운로드 (`releases.herdr.dev`) | 업데이트 구현 제거, 상태는 항상 꺼짐 | app `src/update.rs` |
| 코어 설치·번들 다운로드 | 다운로드 경로 제거, 로컬 파일 선택만 지원 | app `src/core_bin.rs` |
| 앱의 `hc update` 호출(`app.update_core`, 앱 업데이트 직후) | 명령 거부 및 앱 시작 시 호출 제거 | app `core_bin.rs`, `update.rs` |
| `hc update`, 원격 설치용 다운로드 | `releases::curl` 스텁 | core `releases.rs` |
| 릴리스 노트 미디어 (`media.herdr.dev`) | 다운로드 안 함 | app `src/update_notes.rs` |
| 설정 > Updates | "About"으로 바꾸고 버전과 What's new만 표시 | settings `main.js` |
| 설치 화면의 `irm …\| iex` / `curl \| sh` 안내 | 사내 배포 안내 문구로 교체 | app `src/setup.rs` |

## 3. mod

| 항목 | 처리 |
|---|---|
| `fetch`, WebSocket, TCP, TextView 원격 이미지 | 차단 (`NetworkGrant::Denied`, `src/mods.rs`) |
| `image("https://…")`, Avatar URL | 간접 차단. gpui 기본 `NullHttpClient`를 쓰고 앱이 `with_http_client`를 부르지 않기 때문. **HTTP 클라이언트(`reqwest_client` 등)를 추가하면 안 됨** |
| 프로그램 실행 (`exec`, `ExecuteGrant::Unrestricted`) | **유지.** 기본 mod(files, changes 등)가 sh·git·hc를 실행해야 함. 그래서 mod는 `curl` 등으로 네트워크 차단을 우회할 수 있으므로, **검토한 사내 mod만 설치하는 운영 정책(A안)**으로 통제한다 |
| AGENTS.md의 herdr.dev·공개 GitHub에서 mod 받기·공유하기 안내 | 사내 mod 저장소에서만 받고, 사내 저장소에 제출하도록 교체 |

## 4. 에이전트 연동

- 제거(중국 계열): DeepSeek Harness(`dsh-tui`), Kimi(`kimi`), Qoder(`qoder`).
  - `defaults/programs.json` 항목, `defaults/icons/` 아이콘
- 유지: claude, codex, copilot, gemini, cursor, opencode, pi, pig, amp, grok, antigravity, kiro, hermes, crush, 이름 매칭만 하는 항목(mastracode, muse, command-code, prime-agent, ollama).
- 이 목록은 이름 매칭과 실행 버튼만 담당한다. hook을 설치하지 않고, 통신도 하지 않는다. 코어에는 에이전트 목록 자체가 없다.
- 사용자가 직접 설치한 CLI 실행이나 OpenCode 같은 도구의 모델 선택은 앱이 막을 수 없다. 네트워크 정책으로 통제한다.

## 5. 보안 기본값

| 항목 | 처리 |
|---|---|
| 터미널 OSC 52 클립보드 쓰기 | 기본 `false`. `settings.json`의 `"clipboard_write": true`로 켤 수 있음. 클립보드 읽기는 원래부터 불가 |
| 코어의 OSC 52/8/9 통과 | 코어는 그대로 전달만 함. 실제 처리는 앱의 위 설정이 결정 |
| 터미널 링크 Ctrl-클릭 | 유지(사용자 클릭 시에만, 모든 스킴). 필요하면 http(s)와 file로 제한 |

## 6. 레이아웃

- **Herdr 98(`win98`) 삭제.** 함께 지운 것:
  - mod `defaults/mods/win98/`(픽셀 폰트, 게임, 효과음 포함), 레이아웃 `win98.json`과 미리보기 `win98.svg`, 테마 `win98.json`
  - 폰트 라이선스(MS Sans Serif, PxPlus, `licenses/CC-BY-SA-3.0.txt`)와 `THIRD-PARTY-NOTICES`의 해당 부분. 생성기(`just notices`)를 돌리지 못해 손으로 고쳤으니, 툴이 있는 환경에서 다시 생성해 비교한다
- 기존 설치본에 있던 손대지 않은 `win98` 레이아웃과 mod는 앱이 시작할 때 자동으로 지워진다.
- 남은 기본 레이아웃: `main`(Herdr), `terminals`

## 7. CI·배포

| 항목 | 처리 |
|---|---|
| `.github/workflows/release.yml` (두 저장소: R2 업로드, Azure 서명, Apple 공증) | 삭제. core의 `production_signing_covers_both_release_targets` 테스트는 `#[ignore]` |
| 이슈 템플릿의 Discord·herdr.dev·GitHub 보안 링크 | 제거 |
| PR CI (`ci.yml`) | 유지 |

## 남은 작업 (결정 필요)

| 항목 | 이유 |
|---|---|
| `distribution/install.sh`, `install.ps1` (두 저장소, `releases.herdr.dev`에서 다운로드) | 사내 배포 주소가 정해지면 바꾸거나 삭제. 지금은 사용자가 직접 실행할 때만 동작 |
| app `ci.yml`의 `curl https://bun.sh/install` | 사내 미러로 교체 |
| app `scripts/notes-media.ts` (R2 업로드 개발 도구) | 자격 증명이 있어야 동작함. 삭제 검토 |
| core `scripts/fetch-conpty.ps1` (GitHub에서 nupkg), ghostty 서브모듈과 Zig 의존성 | 빌드할 때 받는 것들. 사내 미러에 두고 오프라인 빌드를 확인해야 함 |
| 배포 패키징 워크플로 | 아직 작성 안 함 |
| 컴파일 단계에서 제거 (`#[cfg(feature = "remote")]`) | "바이너리에 원격 코드가 없어야 한다"는 요구가 생기면 상수 대신 사용 |

## 이 포크가 통제하지 않는 것

이 빌드는 기능 제거 포크이지, 통신 샌드박스가 아니다. 다음이 만드는 통신은 네트워크 정책과 CLI·모델 설정으로 통제한다.
- 터미널에서 실행하는 AI CLI와 셸 명령
- MCP 서버
- mod가 `exec`로 실행하는 프로그램
