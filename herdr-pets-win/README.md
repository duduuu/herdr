# Herdr Pets for Windows (`herdr-pets-win`)

macOS 전용 [`hmu332233/herdr-pets`](https://github.com/hmu332233/herdr-pets)에서 영감을 받아 **Windows 환경의 Herdr (`herdr-core` + `herdr-app`)**용으로 만든 네이티브 데스크톱 픽셀 펫 오버레이 + Herdr App 컴패니언 모드입니다.

추가 SDK 설치 없이 Windows에 기본 내장된 `.NET Framework C# 컴파일러(csc.exe)`로 바로 빌드되는 초경량 네이티브 `.exe`입니다.

---

## 주요 기능

### 1. Herdr 에이전트 상태에 실시간 반응 (`hc events --json`)
- **Working (작업 중):** 에이전트가 코드를 작성/실행하는 동안 작업표시줄 위(또는 바탕화면 전체)를 아장아장 걸어 다닙니다.
- **Blocked / Error (입력 대기 / 확인 필요):** 머리 위에 `!` 말풍선을 띄우고 **마우스 커서를 향해 달려와** 점프하며 알림을 보냅니다.
- **Done (작업 완료):** 에이전트가 작업을 끝내면 색종이(Confetti)와 함께 기뻐하며 점프합니다.
- **Idle (대기 중):** 조용히 앉아 `z` 말풍선을 띄우며 쉽니다.

### 2. 네이티브 Windows 투명 오버레이 & 인터랙션
- Win32 `UpdateLayeredWindow` 기반 **완전 알파 투명** 오버레이 (빈 영역은 100% 클릭 투과, 다른 앱 작업을 방해하지 않음).
- **좌클릭:** 해당 에이전트를 `herdr-app`에서 바로 포커스 (`herdr-app do agent.focus --terminal <addr>`).
- **드래그 앤 드롭:** 펫을 마우스로 집어서 원하는 위치로 옮길 수 있습니다.
- **우클릭:** 에이전트 포커스 / 캐릭터 변경 / 설정 열기 / 종료 빠른 메뉴.
- **호버 툴팁:** 펫에 마우스를 올리면 에이전트 이름, 주소(`t7`), 상태 메시지를 표시합니다.

### 3. 8종 캐릭터 (전용 4종 + 자체 제작 범용 4종) & Herdr 인앱 설정
- **에이전트 전용 캐릭터 (자동 매핑, 타 에이전트 혼용 방지):**
  - `claude-code` / `claude` → **Claude**
  - `codex` → **Codex** (공식 Codex 그라데이션 구름 + `>_` 애니메이션)
  - `pi` → **Pi**
  - `antigravity` / `agy` → **Antigravity**
- **자체 제작 오리지널 범용 캐릭터 4종 (`scripts/gen-original-pets.py`):**
  - **Mochi**, **Duck**, **Jelly**, **Bot** (4종 모두 `Working / Blocked / Celebrate / Resting` 멀티프레임 애니메이션 지원)
- **Herdr 인앱 설정창** (사이드바 좌측 하단 Claude 아이콘 버튼 또는 `Ctrl+Shift+P` → `Herdr Pets: Settings`):
  - 크기 (`38px` ~ `80px`), 움직임 모드 (`Taskbar Walk` / `Free Roam` / `Calm`), 멀티 모니터, 이름 라벨, 커서 추적, Demo Mode, Windows 자동 실행
  - `Agents` 탭 또는 사이드바 `Agents` 목록 우클릭으로 세션별 펫 개별 지정 (사이드바 아이콘 실시간 양방향 동기화)

### 4. Herdr App 컴패니언 모드 (`herdr-app-mod/`)
- `herdr-app` 안에서 `Ctrl+Shift+P` → **`Herdr Pets: Open Control Panel`** 로 데스크톱 펫 실행/중지/데모 모드 및 활성 에이전트 목록을 바로 제어할 수 있습니다.

---

## 빌드 & 설치

```powershell
# 1. 빌드만 실행 (dist\HerdrPets.exe 생성)
.\build.ps1

# 2. 빌드 + 설치 (%LOCALAPPDATA%\Programs\herdr-pets\HerdrPets.exe + Herdr App 모드 설치)
.\install.ps1

# 3. 설치 후 바로 데모 모드로 체험해보기 (활성 에이전트가 없어도 4가지 상태 펫을 바로 확인!)
.\install.ps1 -Demo
```

### CLI 옵션

```powershell
.\dist\HerdrPets.exe           # 일반 실행 (herdr-core 실시간 연동)
.\dist\HerdrPets.exe --demo    # 데모 모드 (Working / Blocked / Done / Idle 샘플 펫 함께 표시)
.\dist\HerdrPets.exe --stop    # 실행 중인 HerdrPets 종료
```
