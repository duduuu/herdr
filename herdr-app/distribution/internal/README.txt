Herdr 사내판 설치 (Windows x64)
================================

설치
----
1. 압축을 풉니다.
2. install.cmd 를 더블클릭합니다.
   - 펫 없이 설치: 명령 프롬프트에서  install.cmd -NoPets
   - viewer와 자동화 없이 설치:  install.cmd -NoMods

관리자 권한이나 인터넷 연결은 필요 없습니다. 현재 사용자에게만 설치됩니다.

설치 위치
---------
- herdr-core : %LOCALAPPDATA%\Programs\herdr-core  (hc 명령, PATH에 추가)
- herdr-app  : %LOCALAPPDATA%\Programs\herdr-app   (시작 메뉴 "Herdr", PATH에 추가)
- Herdr Pets : %LOCALAPPDATA%\Programs\herdr-pets  (+ Herdr 모드: %USERPROFILE%\.config\herdr-app\mods\herdr-pets)
- Herdr mods : %USERPROFILE%\.config\herdr-app\mods  (Markdown/HTML viewer, 자동화, 지난 대화 목록. 사용법은 mods\README.md)
  Claude Code나 Codex를 쓰는 PC에는 자동화를 관리하는 herdr-automations 스킬도 설치됩니다.

처음 설치하는 PC라면 Herdr를 한 번 실행한 뒤 install.cmd 를 다시 실행하세요.
Files 패널에서 .md/.html 열기와 자동화 스케줄러가 그때 개인 레이아웃에 연결됩니다(Node.js 필요).

"Herdr (Pets)" 레이아웃(에이전트 목록에 펫 아이콘 표시)은 Herdr를 한 번 실행한 뒤,
Node.js가 설치된 PC에서 install.cmd 를 다시 실행하면 추가됩니다. 없어도 펫은 동작합니다.

업데이트
--------
새 버전의 압축 파일로 같은 방법으로 다시 설치하면 됩니다.
- 실행 중인 터미널과 에이전트는 그대로 유지됩니다.
- Herdr가 켜져 있었다면 설치 후 종료했다가 다시 열어야 새 버전이 적용됩니다.
- 사내판은 외부 자동 업데이트가 꺼져 있습니다.

참고
----
- 이 배포판의 버전과 들어 있는 herdr-app, herdr-core 버전은 VERSION.txt 에 있습니다.
- 코드 서명이 없는 프로그램이라 보안 프로그램이 경고할 수 있습니다.
- 사내판은 텔레메트리, 피드백 전송, 외부 업데이트, 원격 머신 연결이 꺼져 있습니다.
