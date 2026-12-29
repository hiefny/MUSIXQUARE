# 복구 기록 보관: App 9.0.849까지

[릴리스 기록](../release-record.md)에서 2026-12-30에 옮긴 8.9.5부터 App 9.0.849(2026-11-30)까지의 복구 항목과 그 앞의 호환 주의이다.
글은 옮기기 전과 같고 링크만 이 폴더에 맞췄다. "위", "아래", "§1", "§2", "§4"와
"현재"는 옮기기 전의 릴리스 기록을 가리킨다.

지금 유효한 경계는 [릴리스 기록 §4](../release-record.md#4-복구-시-주의)에 있다. 아래 버전으로 되돌리려면 먼저
[현재 경계 줄 (1) ~ (10)](recovery-9-0-850-to-9-0-871.md#현재-경계-줄-1--10)의 순서를 따른다.

아래 항목이 적은 배포 메시지 `Rollback: <이유>`와 "git 출처를 잃으므로 다음 수리 릴리스는 `all`"은 옛 방식이다. 지금은
그 버전을 배포한 커밋을 `git:<40자리 SHA>`로 적고([절차](../hotfix-procedure.md#rollback)), 수리 릴리스의 target은
[릴리스 기록 §4](../release-record.md#4-복구-시-주의)의 "되돌린 뒤의 수리"를 따른다.

## 복구 항목

- **App 9.0.849 열차: 채팅 입력칸과 서식 입력칸의 되돌리기·다시 실행(보낸 글과 지운 글이 겹쳐 되살아나지 않게), 수동 싱크 값의 되돌리기 막기(2026-11-30 배포 뒤, 9.0.849 / v849, App만):**
  App을 `app`으로 배포했다(Release 46436088690, PR #655 squash `319f9d2d`, App `aacd0b81` → `f36c1085`, checkpoint artifact 15385644401(9.0.848 `aacd0b81`,
  로그로 미루어 봄), 후보 exact-main CI 46433945429 attempt 1 artifact 15386842005, 커밋 표지 artifact 15386694766, 배포 기록 artifact 15387676379). 다른 다섯
  Worker는 9.0.845 릴리스의 버전 그대로다. 바뀐 것: `src/ui/chat.ts`(보내기, 명령 보내기, 명령 자동 완성이 입력칸을 편집 명령으로 비우거나 바꿈, 입력칸의
  고리 `_clearComposerAsEdit`), `src/ui/clearable-editors.ts`(X 지우기가 서식 입력칸을 편집 명령으로 비움), `src/ui/manual-sync-overlay-runtime.ts`(수동 싱크
  값의 되돌리기·다시 실행 막기), 버전 거울(`index.html`, `scripts/service-worker-asset.ts`, `cloudflare/app-worker.ts`, `browser/classic-runtime/admin.ts`).
  와이어(채팅 한도 UTF-16 500 그대로)·서버·저장 모양·계약 표지·D1·비밀·바인딩·앱 문서 CSP·미리 실행 핀·문구·의존성 변경 없음. 기본은 §1의 다음 번호
  이상의 코드 되돌리기이며(문서와 버전 줄을 뺀 패치가 `319f9d2d`에서 깨끗하게 거꾸로 적용됨, 이 기록의 git 대조), 되돌리면 보내기·X·명령·자동 완성 뒤
  다시 실행이 지운 글을 다시 겹쳐 넣는 9.0.848의 동작과 수동 싱크 값의 되돌리기로 돌아간다. 섞인 방은 그대로 된다(초안은 저장하지 않음). 급할 때의
  Cloudflare App 되돌리기 대상은 checkpoint App(artifact 15385644401, 9.0.848 `aacd0b81`, 빌드 848, `lower` 불필요, PRO 그대로)이고, 낮은 epoch v848로
  가므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하며, 되돌린 App 배포는 `Rollback:` 메시지라 git 출처가
  없으므로 다음 수리 릴리스는 `all`이다.
  [보고서의 되돌리기](../design/app-9-0-849-train-2026-11-30.md#6-되돌리기와-남긴-한계)
- **App 9.0.848 열차: 채팅 메시지 하드 500 제한(500에서 입력이 멈추고 붙여넣기는 들어갈 만큼만), 채팅 시트와 데스크톱 패널에서 입력칸 위의 토스트, 대비 강화의 게이지 색(2026-11-30 배포 뒤, 9.0.848 / v848, App만):**
  App을 `app`으로 배포했다(Release 46382972786, PR #653 squash `eaaeba72`, App `5bccc9fc` → `aacd0b81`, checkpoint artifact 15359815823(9.0.847 `5bccc9fc`,
  로그로 미루어 봄), 후보 exact-main CI 46380729256 attempt 1 artifact 15358522232(그 실행은 실패한 두 job만 다시 돌린 attempt 2에 success), 커밋 표지
  artifact 15359906260, 배포 기록 artifact 15359502104). 다른 다섯 Worker는 9.0.845 릴리스의 버전 그대로다. 바뀐 것: `src/ui/chat.ts`와
  `src/chat/message-length.ts`(채팅 하드 500 제한: 500에서 입력이 멈추고 붙여넣기는 들어갈 만큼만, 500에서 누른 키의 번쩍임과 흔들림, 560 ms 뒤 안내 한 번,
  입력칸 높이를 `#toast`에 쓰는 ResizeObserver), `css/style.css`와 `css/desktop.css`(열린 채팅 시트와 데스크톱 패널에서 입력칸 위의 토스트, 대비 강화의
  게이지 색, 강제 색의 점선 밑줄), `index.html`(입력줄의 남은 수와 상태 요소), `public/designsystem/index.html`, `public/editorial-design.css`, 번역 목록
  42개(문구 둘을 빼고 둘을 더함, 아랍어 한 줄), 버전 거울(`index.html`, `scripts/service-worker-asset.ts`, `cloudflare/app-worker.ts`,
  `browser/classic-runtime/admin.ts`). 와이어(채팅 한도 UTF-16 500 그대로)·서버·저장 모양·계약 표지·D1·비밀·바인딩·앱 문서 CSP·미리 실행 핀·의존성 변경
  없음. 기본은 §1의 다음 번호 이상의 코드 되돌리기이며(문서와 버전 줄을 뺀 패치는 `eaaeba72`에서 깨끗하게 거꾸로 적용됐지만(9.0.848 기록의 git 대조),
  9.0.849가 이 열차가 바꾼 파일 셋(런타임 `src/ui/chat.ts`, 시험 `src/ui/__tests__/chat.test.ts`, `playwright.webkit.config.ts`)을 다시 바꿔 이제 9.0.849의
  패치를 먼저 거꾸로 적용해야 깨끗하다, 이 기록의 git 대조), 되돌리면
  채팅이 9.0.847의 소프트 제한으로, 토스트가 9.0.847의 자리로, 어두운 대비 강화의 게이지가 진한 갈색으로 돌아간다. 섞인 방은 그대로 된다(초안은 저장하지
  않음). 급할 때의 Cloudflare App 되돌리기 대상은 checkpoint App(artifact 15359815823, 9.0.847 `5bccc9fc`, 빌드 847, `lower` 불필요, PRO 그대로)이고, 낮은
  epoch v847로 가므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하며, 되돌린 App 배포는 `Rollback:` 메시지라
  git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  [보고서의 되돌리기](../design/app-9-0-848-train-2026-11-30.md#6-되돌리기와-남긴-한계)
- **App 9.0.847 열차: 화면 전환은 한 번에 하나(화면 전환·호스트 QR·스크롤바 깜빡임 고침, 동작 줄이기에서는 바로 바뀜), 채팅 메시지 소프트 제한, iPad 재생목록 탭의 아래 끝(2026-11-28 배포 뒤, 9.0.847 / v847, App만):**
  App을 `app`으로 배포했다(Release 46148258737, PR #650 squash `7a6d0cb9`, App `e8449371` → `5bccc9fc`, checkpoint artifact 15264367386(9.0.846 `e8449371`,
  로그로 미루어 봄), 후보 exact-main CI 46147486231 attempt 1 artifact 15264471629, 커밋 표지 artifact 15264602971, 배포 기록 artifact 15264334275). 다른 다섯
  Worker는 9.0.845 릴리스의 버전 그대로다. 바뀐 것: `src/ui/dom.ts`(전환 주인 `animateTransition()`: native 전환은 한 번에 하나, 동작 줄이기에서는 시작하지
  않음, 2초 기한), `src/ui/custom-scrollbar.ts`, `src/ui/setup-shared.ts`, `src/ui/setup-host.ts`, `src/ui/setup-host-invite.ts`, `src/ui/chat.ts`와 새
  `src/chat/message-length.ts`(채팅 소프트 제한), `css/style.css`, `css/rtl.css`, `index.html`(입력줄의 남은 수와 상태 요소), `public/designsystem/index.html`,
  `public/editorial-design.css`, 번역 목록 42개(새 문구 둘), 버전 거울(`index.html`, `scripts/service-worker-asset.ts`, `cloudflare/app-worker.ts`,
  `browser/classic-runtime/admin.ts`). 와이어(채팅 한도 UTF-16 500 그대로)·서버·저장 모양·계약 표지·D1·비밀·바인딩·앱 문서 CSP·미리 실행 핀·의존성 변경
  없음. 기본은 §1의 다음 번호 이상의 코드 되돌리기이며(문서와 버전 줄을 뺀 패치는 `7a6d0cb9`에서 깨끗하게 거꾸로 적용됐지만(9.0.847 기록의 git
  대조), 9.0.848이 이 열차가 바꾼 파일 쉰일곱(런타임 `css/style.css`, `index.html`, `public/designsystem/index.html`, `public/editorial-design.css`,
  `src/chat/message-length.ts`, `src/ui/chat.ts`, 번역 목록 42개, 시험 `e2e/chat-limit.test.ts`, `e2e/edge-cases.test.ts`,
  `src/chat/__tests__/message-length.test.ts`, `src/i18n/__tests__/toast-copy-policy.test.ts`와 `src/ui/__tests__/`의 채팅·대비·디자인 시스템·필드 계약
  넷, `playwright.webkit.config.ts`)을 다시 바꿔 9.0.848의 패치를 먼저 거꾸로 적용해야 했다, 9.0.848 기록의 git 대조. 9.0.848의 패치는 9.0.849를 먼저
  거꾸로 적용해야 하고, 9.0.851이 `src/ui/setup-host-invite.ts`를 다시 바꿔 `49e8ad8b` 위에서는 9.0.851, 9.0.849, 9.0.848의 차례였고(9.0.851 기록의 git
  대조), 9.0.851의 패치는 9.0.852를 먼저 거꾸로 적용해야 하므로 `0574f335` 위에서는 9.0.852, 9.0.851, 9.0.849, 9.0.848의 차례다, 9.0.852 기록의 git 대조), 되돌리면
  화면 전환, 채팅 한도, 옆 막대 배치의 재생목록이 9.0.846처럼 돌아가고 동작 줄이기에 대한 오너의 답도 빠지므로 §2 9.0.837 절의 그 질문 항목을 다시 연다.
  섞인 방은 그대로 된다(초안은 저장하지 않음). 급할 때의 Cloudflare App 되돌리기 대상은 checkpoint App(artifact 15264367386, 9.0.846 `e8449371`, 빌드 846,
  `lower` 불필요, PRO 그대로)이고, 낮은 epoch v846으로 가므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만
  하며, 되돌린 App 배포는 `Rollback:` 메시지라 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  [보고서의 되돌리기](../design/app-9-0-847-train-2026-11-28.md#6-되돌리기와-남긴-한계)
- **App 9.0.846 열차: App 분 cron이 `/status` 브라우저 점검을 `workflow_dispatch`로 시작, 릴리스 smoke 방 `000001`의 No expiry Developer API 키(2026-11-27 배포 뒤, 9.0.846 / v846, App만):**
  App을 `app`으로 배포했다(Release 45964254315, PR #648 squash `1f955f9c`, App `b1e9a743` → `e8449371`, checkpoint artifact 15182521882(비밀 변경 App `b1e9a743`),
  후보 exact-main CI 45962710091 attempt 1 artifact 15181104825, 커밋 표지 artifact 15181424244, 배포 기록 artifact 15182302896). 앞 App `b1e9a743`은 9.0.845
  코드(`87e87f8c`와 같음)에 머지 무렵 오너가 대시보드에서 둔 App 비밀 `MXQR_STATUS_MONITOR_DISPATCH_TOKEN`만 더한 비밀 변경 버전이다(`git:` 메시지 없음,
  17:03 KST쯤, [릴리스 이력](../release-history.md)의 자기 행). 다른 다섯 Worker는 9.0.845 릴리스의 버전 그대로다. 바뀐 것: `cloudflare/status-dispatch.ts`(새 파일),
  `cloudflare/app-worker.ts`(분 cron의 dispatch, 비밀, 키 발급 수명 검사, 관리자 거울), `cloudflare/status-contract.ts`, `cloudflare/status-ops.ts`,
  `browser/classic-runtime/admin.ts`(방 `000001`의 No expiry), 버전 거울(`index.html`, `scripts/service-worker-asset.ts`), drift 계약의 App 비밀 이름(18 → 19).
  D1, 바인딩, cron trigger, KV namespace, Durable Object, 계약 표지, forward floor, 바닥, 저장 모양, 앱 문서 CSP, 미리 실행 핀, 의존성은 바꾸지 않았다. 이 항목은
  위 현재 경계 줄을 따른다.
  - 기본은 §1의 다음 번호 이상의 코드 되돌리기다(문서와 버전 줄을 뺀 패치는 `1f955f9c`에서 깨끗하게 거꾸로 적용됐고(9.0.846 기록의 git 대조),
    9.0.847은 그 패치가 닿는 파일에서 관리자 거울의 버전 줄(`browser/classic-runtime/admin.ts`, `cloudflare/app-worker.ts`)만 바꿔 9.0.847 `7a6d0cb9`
    위에서도 혼자 깨끗하게 거꾸로 적용됨, 이 기록의 git 대조). 그 되돌리기가
    이름을 `cloudflare/ops-drift.contract.json`과 `cloudflare/config-drift-ops.md`에서 빼면 남은 비밀을 Drift Audit이 unexpected로 보고하므로, 그 머지와
    릴리스 사이에 비밀을 지우거나(`secret delete`도 Worker 비밀 변경) 이름을 두 파일과 `src/core/__tests__/ops-drift-audit.test.ts`에 남겼다가 나중에 뺀다.
    비밀을 아주 지우면 GitHub에서 토큰도 취소한다([Worker secret changes](../hotfix-procedure.md#worker-secret-changes)).
  - 되돌려도 남는 것: (1) Worker 비밀. CLI 되돌리기로 checkpoint의 `b1e9a743`에 가면 그 버전이 비밀을 둔 버전이라 비밀이 그대로이고, 되돌리는 변경을
    긴급 배포해도 비밀은 뒤 배포에 남는다. 9.0.845 코드는 그 비밀을 읽지 않으므로 dispatch는 그냥 멈추고(요청도 경고도 없음), 브라우저 줄은 다시 늦은
    GitHub 일정에만 기대어 대부분 Not checked가 되며 서버 줄은 그대로다. 그 뒤 계약에서 이름을 빼는 되돌리기가 main에 들어가면 Drift Audit은 그 이름을
    unexpected로 보고한다(위 문장). 9.0.845 릴리스의 버전 `87e87f8c`로 CLI 되돌릴 때 비밀이 남는지는 재지 않았으므로, 되돌린 뒤에는 Drift Audit으로 App
    비밀 이름을 확인한다. (2) 이미 발급한 No expiry 키는 Developer API가 계속 받는다(Worker와 스키마 그대로, 만료 2126년). 옛 관리자 화면은 그 키를
    'Expires'와 2126년 날짜로 보이며, 끝내려면 관리자에서 취소한다. 브라우저 점검을 멈추는 스위치는 GitHub UI에서 `status-monitor.yml`을 끄는 것이다(9.0.846의
    App은 그동안 시간에 네 번 `unprocessable` 경고를 남김).
  - 급할 때의 Cloudflare 되돌리기 대상은 이 릴리스의 checkpoint(artifact 15182521882)의 App `b1e9a743`(9.0.845 코드, 빌드 845, 795 이상이라 `lower` 불필요,
    로그로 미루어 봄)이고 다른 다섯 Worker는 그대로 둔다. App은 낮은 epoch v845로 가므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 한다. 그 버전에도 `git:` 메시지가 없고 되돌린 App 배포는 `Rollback:` 메시지라 git 출처가 없으므로, App을 빼는 부분 릴리스와
    App의 로컬 긴급 배포가 멈추고, 다음 수리 릴리스는 `all`이며 그 실행이 실패하면 자동 복구는 App을 되돌리지 않는 앞으로 고치기다.
    [보고서의 되돌리기](../design/app-9-0-846-train-2026-11-27.md#6-되돌리기와-남긴-한계)
- **App 9.0.845 열차: 공개 `/status` 페이지와 15분 점검, 세 칸 사이트맵과 바닥글 Status 링크, 관리자 상태 공지, 관리자 PRO 등록부 멈춤 고침(2026-11-27 배포 뒤, 9.0.845 / v845, 여섯 Worker):**
  여섯 Worker를 `all`로 배포했다(Release 45865175393, PR #646 squash `8bf07f29`, App `29659e35` → `87e87f8c`, PRO room `e7657f88` → `6ec2b944`, remote-share
  `1ea9191a` → `5175d0e0`, signaling `36579bdf` → `e3f167c8`, Developer API facade `7ca55caa` → `261d6101`, Developer API `2c275ad3` → `b9b4e497`, checkpoint
  artifact 15139717654, 후보 exact-main CI 45858089952 attempt 1 artifact 15137535610, 커밋 표지 artifact 15140277388, 배포 기록 artifact 15140801595).
  새것: 앞으로만 가는 admin metrics D1 표 `mxqr_status_checks`(매니페스트 `admin-status-checks-v1`, 되돌리기 SQL 없음, 릴리스의 새 D1 단계가 Worker 배포
  전에 만듦), App의 세 번째 cron `0,15,30,45 * * * *`, workflow `status-monitor.yml`, 공개 `/status`·`/api/status`, OIDC 경로 둘, 관리자 상태 공지 경로,
  signaling의 바인딩 전용 선점 경로와 `status_probe_*` 사건, 기존 `MusixquareServiceControl`의 세 번째 이름 객체 `musixquare-global-status-note-v1`. 계약
  표지, forward floor, 바닥, 비밀, 바인딩, KV namespace, Durable Object 클래스, 저장 모양과 키, 앱 문서 CSP, 미리 실행 핀, 의존성은 바꾸지 않았다(그래서
  실패한 `all` 실행의 자동 복구를 막지 않음). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 §1의 다음 번호 이상의 코드 되돌리기다(문서와 버전 줄을 뺀 패치는 `8bf07f29`에서 깨끗하게 거꾸로 적용됐지만(9.0.845 기록의 git 대조), 9.0.846이
    이 열차의 파일 열하나(`.github/workflows/status-monitor.yml`, `cloudflare/admin-dashboard-ops.md`, `cloudflare/app-worker.ts`, `cloudflare/status-contract.ts`,
    `cloudflare/status-ops.ts`, `cloudflare/tsconfig.app.json`, `scripts/release-deployment-state.mts`, `vitest.workers.config.ts`와 시험
    `src/core/__tests__/status-contract.test.ts`, `src/core/__tests__/status-policy-parity.test.ts`, `src/core/__tests__/status-worker-routes.test.ts`)를 다시
    바꿔, 이 열차의 패치는 이제 9.0.846의 패치를 먼저 거꾸로 적용해야 `1f955f9c` 위에서 깨끗하다, 9.0.846 기록의 git 대조. 9.0.850이 이 열차의 시험 `src/core/__tests__/service-maintenance.test.ts`를 다시 바꿔 이제 `3682d6d7` 위에서는 9.0.850과
    9.0.846의 패치를 그 차례로 먼저 거꾸로 적용해야 깨끗하다, 9.0.850 기록의 git 대조. 9.0.850의 패치는 9.0.851을 먼저 거꾸로 적용해야 하므로
    `49e8ad8b` 위에서는 9.0.851, 9.0.850, 9.0.846의 차례였다, 9.0.851 기록의 git 대조. 9.0.852가 이 열차의 `scripts/check-brand-capitalization.mts`를
    다시 바꿨고 9.0.851의 패치도 9.0.852를 먼저 거꾸로 적용해야 하므로 `0574f335` 위에서는 9.0.852, 9.0.851, 9.0.850, 9.0.846의 차례다, 9.0.852 기록의 git
    대조). `mxqr_status_checks`는 그대로
    둔다.
  - 되돌려도 남는 것: (1) `mxqr_status_checks`는 Worker를 되돌려도 남고 쓰이지 않는다(옛 코드는 그 표를 모름). (2) App의 세 번째 cron trigger는 CLI
    되돌리기 뒤에도 등록된 채 남는다. 9.0.845보다 옛 App 코드는 그 문자열을 몰라 점검 모드만 읽고 아무것도 하지 않으므로 `rooms`·`pro`는 App이 다시
    최신이 될 때까지 Not checked이고, 뒤의 코드도 그 문자열을 계속 다뤄야 한다. (3) signaling을 9.0.845 아래로 되돌리면 방 객체가 선점에 404를 답해
    cron은 방을 열지 않고(`status_probe_unsupported`) 브라우저 감시는 424를 받아 `connection`을 건너뛰므로, `rooms`와 `connection`은 signaling이 다시
    최신이 될 때까지 Not checked다(점검 방이 셈에 드는 일은 없음). (4) App을 9.0.844 이하로 되돌리면 `/status`와 `/api/status`가 없어지고 브라우저 감시는
    브라우저 없이 성공으로 끝난다. 브라우저 점검은 GitHub UI에서 `status-monitor.yml`을 꺼서 멈춘다([운영](../hotfix-procedure.md#worker-scope-and-order)).
  - 급할 때의 Cloudflare 되돌리기 대상은 이 릴리스의 checkpoint(artifact 15139717654)의 버전이다: App 9.0.844 `29659e35`(빌드 844, 795 이상이라 `lower`
    불필요, 로그로 미루어 봄), PRO room `e7657f88`(PRO 정리 Worker, 손 PRO 되돌리기 바닥 `ef882f7c` 위), remote-share `1ea9191a`, signaling `36579bdf`,
    Developer API facade `7ca55caa`, Developer API `2c275ad3`(넷 모두 9.0.22). App은 낮은 epoch v844로 가므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린
    항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 손 되돌리기는 git 출처를 잃어 다음 수리 릴리스는 `all`이다.
    [보고서의 되돌리기](../design/app-9-0-845-train-2026-11-26.md#6-되돌리기와-남긴-한계)
- **App 9.0.844 열차: `/designsystem` Loading states 부트 스플래시 프리뷰 카드 및 `/designsystem/loading` 전체 화면 페이지 추가(2026-11-26 배포 뒤, 9.0.844 / v844, App만):**
  App을 `app`으로 배포했다(Release 45676025961, PR #644 squash `92d87503`, App `a538064a` → `29659e35`, checkpoint artifact 15051418045(9.0.843 `a538064a`),
  후보 exact-main CI 45673507783 attempt 1 artifact 15049819173, 커밋 표지 artifact 15052591252, 배포 기록 artifact 15052616330). PRO room은 R4의 `e7657f88`이고
  다른 넷은 9.0.22 `71f5b96c` 그대로다. 바뀐 것: `browser/classic-runtime/boot-splash-loop.ts`(`boot-splash-loop.js`), `public/designsystem/loading.html`,
  `public/designsystem/index.html`, `public/editorial-design.css`, `scripts/classic-runtime-assets.ts`, `cloudflare/app-worker.ts`(전용 `LOADING_PREVIEW_SECURITY_HEADERS`와
  `/designsystem/loading` 라우팅·정규 리다이렉트), `cloudflare/app-static-assets/_headers`, `vite.config.ts`, 버전 거울(`index.html`, `browser/classic-runtime/admin.ts`,
  `scripts/service-worker-asset.ts`). 와이어·서버·저장 모양·계약 표지·D1·앱 문서 CSP·미리 실행 핀·의존성 변경 없음. 기본은 §1의 다음 번호 이상의 코드 되돌리기이며
  (문서를 뺀 패치는 `92d87503`에서 깨끗하게 거꾸로 적용됐지만(9.0.844 기록의 git 대조), 9.0.845가 이 열차가 바꾼 `cloudflare/app-worker.ts`의 정규
  리다이렉트 자리와 시험 두 파일(`src/core/__tests__/classic-runtime-assets.test.ts`, `src/core/__tests__/page-og-images.test.ts`)을 다시 바꿔, 문서와 버전 줄을
  뺀 이 열차의 패치는 이제 9.0.845의 패치를 먼저 거꾸로 적용해야 `8bf07f29` 위에서 깨끗하다, 9.0.845 기록의 git 대조), 급할 때의 Cloudflare App 되돌리기
  대상은 checkpoint App(artifact 15051418045,
  9.0.843 `a538064a`, 빌드 843, `lower` 불필요, PRO 그대로, 다음 수리 릴리스는 `all`)이다.
- **App 9.0.843 열차: 메인 재생 버튼 호버 커서 추가와 부트 스플래시 로고 상승 곡선·스피너 타이밍 조정(2026-11-26 배포 뒤, 9.0.843 / v843, App만):**
  App을 `app`으로 배포했다(Release 45658210554, PR #642 squash `15c37220`·`f4ad6c9d` 뒤 exact-main CI 트리거 `0ab75760`, App `e9533066` → `a538064a`,
  checkpoint artifact 15042254451(9.0.842 `e9533066`), 후보 exact-main CI 45656430558 artifact 15043600974, 커밋 표지 artifact 15044307408, 배포 기록 artifact
  15044441932). PRO room은 R4의 `e7657f88`이고 다른 넷은 9.0.22 `71f5b96c` 그대로다. 바뀐 것: `css/style.css`(`.play-fab` `cursor: pointer;`),
  `index.html`(`boot-splash-mark-rise 1.2s cubic-bezier(0.8, 0, 0.2, 1)`, `boot-splash-spinner-in 0.35s ease-out 0.6s` 및 폴백 `3.8s`, `bootstrap.js?cache=v843`),
  버전 거울 셋(`browser/classic-runtime/admin.ts`, `cloudflare/app-worker.ts`, `scripts/service-worker-asset.ts`). 와이어·서버·저장 모양·계약 표지·D1·CSP·미리 실행
  핀·의존성 변경 없음. 기본은 §1의 다음 번호 이상의 코드 되돌리기이며(문서와 버전 줄을 뺀 패치가 9.0.844 `92d87503` 위에서도 혼자 깨끗하게 거꾸로 적용됨, 이 기록의
  git 대조), 급할 때의 Cloudflare App 되돌리기 대상은 checkpoint App(artifact 15042254451,
  9.0.842 `e9533066`, 빌드 842, `lower` 불필요, PRO 그대로, 다음 수리 릴리스는 `all`)이다.
- **App 9.0.842 열차: 할 수 있는 의존성·도구 업데이트를 모두 싣고 긴 트랙 엔진의 MP3·M4A 시간을 기본 해독과 같게 지킴, 공유 카드 16장을 다시 그림(2026-11-25 배포 뒤, 9.0.842 / v842, App만):**
  App을 `app`으로 배포했다(Release 45616984444, PR #640 squash `4de95529`, App `e1d00867` → `e9533066`, checkpoint artifact 15023265518(9.0.841 `e1d00867`, 로그로
  미루어 봄, §1 '복구'), 후보는 exact-main CI 45614833544 attempt 1이 올린 artifact, 커밋 표지 artifact 15023500536, 배포 기록 artifact 15022242449). PRO room은 R4의
  `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 이 실행의 모든 wrangler 호출이 4.168.0이었고, Wrangler 4.168.0이 운영 계정에서 처음 돈 실행이다(`whoami`,
  `secret list --format json`, `deployments status --json`, `d1 execute --json`과 `--file`, App 배포가 모두 성공했고 파서가 모두 그 출력을 받아들임). 바뀐 것: App 런타임
  의존성 Mediabunny 1.61.3 → 1.66.4와 `@wasm-audio-decoders/flac` 0.2.11 → 0.2.12, `src/player/large-audio/index.ts`와 `aac-container-timing.ts`(MP3는
  `readMp3GaplessTrim`이 잘라낼 양을 돌려줄 때만 그 양을 첫 패킷에 맞추고, 다른 컨테이너 안의 MP3는 전처럼 `Math.max(0, firstTimestamp)`에서 셈. M4A는 Mediabunny의
  오디오 트랙 번호로 mdia/hdlr가 'soun'인 trak을 고르고, 'soun' trak 수가 Mediabunny의 오디오 트랙 수와 다르면 짐작하지 않고 'Ambiguous large AAC track layout'으로
  거절), 주석만 바뀐 `src/player/large-audio/decoder-operation.ts`와 `src/i18n/index.ts`(동작 그대로), 공유 카드 16장(`public/og-*.png`, satori 0.63.2로 다시 그림),
  Prettier 3.10.1이 다시 감싼 언어 사전 11개와 `browser/classic-runtime/landing-i18n.ts`(토큰 같음), 버전 거울 넷이다. 시험과 도구(Node·npm 고정값, 개발 의존성,
  override, `allowScripts`, Playwright 이미지 태그, Worker 타입 파일 여섯, `scripts/generate-static-og.mts`)는 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 서비스 워커 코드, 문구, 타이머와 시간 상수, 자원 주인
  등록부는 바꾸지 않았다. 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이 없었다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `4de95529`를 되돌린다(보고서 §6). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서를 뺀 패치가 `4de95529`에 문서만 더한 9.0.842 기록 갈래에서 깨끗하게 거꾸로 적용됨), 9.0.843(위 항목, 2026-11-26 01:52 KST
    배포, `0ab75760`)이 그 위로 나갔다. 9.0.843은 `index.html`·`package.json`·`package-lock.json`의 버전 줄 외에는 이 열차의 런타임·시험 파일을 건드리지 않아, 문서와
    버전 줄을 뺀 패치가 9.0.843 `0ab75760` 위에서도 혼자 깨끗하게 거꾸로 적용된다(이 기록의 git 대조; 앞으로 되돌리기는 버전 줄 대신 새 번호를 둔다). 9.0.855(위 항목,
    2026-12-06 19:49 KST 배포, squash `5e5f5f51`)는 이 열차가 다시 감싼 언어 사전 셋(`src/i18n/bn.ts`, `src/i18n/hi.ts`, `src/i18n/mr.ts`)을 다시 바꿨으므로,
    그 위에서는 9.0.855의 패치를 먼저 거꾸로 적용한다: 이 열차의 패치를 혼자 거꾸로 적용하면 실패하는 파일이 `d62f580c`의 언어 사전 일곱(`gu.ts`, `kn.ts`,
    `ml.ts`, `pa.ts`, `ta.ts`, `te.ts`, `th.ts`, 앞 여섯은 위 9.0.852 항목이 적은 겹침)에 이 셋을 더한 열이고, 9.0.855를 먼저 거꾸로 적용하면 `d62f580c`에서와
    같다(9.0.855 기록의 git 대조). 되돌리면 9.0.841의 의존성과 도구가 돌아온다: 런타임은 Mediabunny 1.61.3과 FLAC 해독기 0.2.11, 긴 트랙 엔진은 적응 전
    코드(Mediabunny만 받아들이는 깨진 태그의 MP3는 다시 기본 해독이 건너뛰는 앞 1,105 샘플까지 틂), 공유 카드는 다시 그리기 전 그림, 도구는 Vite 8.3.3(개발 서버
    공지 GHSA-p4f5-76q4-ffq7), Node 24.22.2, npm 12.0.2, Playwright 1.63.0, Wrangler 4.148.0 등이다. Mediabunny만 되돌리고 적응을 남기는 조합은 이 열차의 QA에
    없다(보고서 §6).
  - 급할 때의 Cloudflare App 되돌리기: 9.0.842의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 15023265518, 9.0.841 / v841 `d40e8c8a`의 App `e1d00867`, 빌드
    841)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v842를 받은 클라이언트에 낮은 epoch v841을 돌려주고
    이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가
    기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다. main의
    lockfile로 하는 CLI 되돌리기는 이제 Wrangler 4.168.0으로 돈다(`rollback`은 운영에서 4.168.0으로 돈 적이 없고, 로컬 mock에서는 4.148.0과 같은 요청 넷과 몸통,
    보고서 §4.12). 공유 카드는 같은 주소라 SNS가 이미 캐시한 새 카드는 캐시가 끝날 때까지 남는다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.841 `e1d00867`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. 그 복구(`release.yml` 배포 job의 복구 단계와 독립 recovery job `release-recovery.yml`)도 그 커밋에서 `npm ci`를 하고 Wrangler
    4.168.0으로 돈다(운영에서는 돈 적이 없고, 로컬 mock에서 `deployments status`의 stdout은 4.148.0과 바이트까지 같았고 `rollback`은 같은 요청 넷과 몸통을
    보냈음(배너의 판 줄만 다름). 신호로 죽은 배포가 이제 실패 길로 가 복구를 시작함, 보고서 §4.12). `app`의 배포 뒤 smoke는 HTTP만 보고 긴 트랙 재생과 공유
    카드를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 앱 화면과 문구는 그대로다. 링크를 메신저나 SNS에 붙이면 보이는 공유 카드 16장은 제목과 부제 글자의 가장자리만
    조금 바뀌었다(두 낱말 제목의 낱말 사이가 3 ~ 4px 좁아지고 부제가 1px 올라감, SNS가 캐시한 예전 카드는 캐시가 끝날 때까지 보일 수 있음). 큰 로컬 파일을 조각으로
    해독하는 긴 트랙 엔진은 Mediabunny 1.66.4에서도 MP3·M4A의 시작과 길이를 기본 해독과 같게 지킨다(자동화로 견준 것은 Chromium뿐). Mediabunny만 받아들이는 깨진
    태그의 MP3는 시작이 기본 해독과 같아졌고(9.0.841은 기본 해독이 건너뛰는 앞 1,105 샘플까지 틂) 끝에 731 샘플(16.6ms)이 남는다. 실제 기기에서는 보지 않았다(§2
    9.0.842 절의 블라인드 기기 후보).
- **App 9.0.841 열차: 휴대폰 토스트가 목록 길이와 상관없이 재생목록 선택 바를 피함(2026-11-25 배포 뒤, 9.0.841 / v841, App만):**
  App을 `app`으로 배포했다(Release 45520219367, PR #638 squash `d40e8c8a`, App `3cbb451e` → `e1d00867`, checkpoint artifact 14980155725(9.0.840 `3cbb451e`, 로그로
  미루어 봄, §1 '복구'), 후보 artifact 14978352807, 커밋 표지 artifact 14980370299, 배포 기록 artifact 14980095657). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22
  `71f5b96c`의 버전 그대로다. 바뀐 것: `css/style.css`(`.toast`가 평소 자리를 `--toast-rest-bottom: 110px`로 이름 붙이고, 휴대폰에서 선택 바가 떠 있는 동안의 토스트
  규칙이 `--toast-clear-bottom`을 읽으며 그 값이 없으면 예전 고정 들어올림(내비 위 `100px`)을 `var()`의 대체 값으로 씀)와 `src/ui/playlist-removal.ts`(바가 떠 있는
  동안 토스트에 `--toast-clear-bottom`을 씀: 바가 평소 자리의 `16px` 안으로 들어오지 않으면 평소 자리, 들어오면 바 위 `16px`이고, 판단은 메시지 세 줄 높이까지 같게
  함. 바 상태가 바뀔 때, 재생목록 탭 본문(`.tab-body`)의 스크롤, 창 크기 바뀜, 토스트·목록·탭 본문을 지켜보는 ResizeObserver에서 다시 정함)다. 시험
  (`src/ui/__tests__/playlist-removal.test.ts`, `src/ui/__tests__/visualizer-layout-contract.test.ts`, `e2e/playlist-edit-mode.test.ts`)은 배포물이 아니다. 와이어,
  서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 서비스 워커 코드,
  문구, 타이머와 시간 상수, 자원 주인 등록부, npm 의존성은 바꾸지 않았다. 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이
  없었다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `d40e8c8a`를 되돌린다(보고서 §6). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `d40e8c8a`에서 깨끗하게 거꾸로 적용됐음, 9.0.841의 기록의 git 대조), 9.0.842(위 항목, 2026-11-25
    21:48 KST 배포, squash `4de95529`)가 그 위로 나갔다. 9.0.842는 이 열차의 런타임 파일(`css/style.css`, `src/ui/playlist-removal.ts`)과 시험 파일
    (`src/ui/__tests__/playlist-removal.test.ts`, `src/ui/__tests__/visualizer-layout-contract.test.ts`, `e2e/playlist-edit-mode.test.ts`)을 건드리지 않아, 같은
    패치가 9.0.842 위에서도 혼자 깨끗하게 거꾸로 적용됐고(9.0.842 기록의 git 대조), 9.0.843(2026-11-26 01:52 KST 배포, `0ab75760`)이 `css/style.css`의 다른 자리
    (`.play-fab`)만 건드려 그 위에서도 문서와 버전 줄을 뺀 패치가 혼자 깨끗하게 거꾸로 적용된다(이 기록의 git 대조). 되돌리면 9.0.840처럼 휴대폰에서 선택
    바가 떠 있는 동안 토스트가 늘 내비 위 `100px`에 있어, `390 × 844`에서 트랙 7 ~ 8개면 바나 그 버튼에 겹치고, 6개 이하면 바 아래에 뜨며, 긴 목록 맨 끝에서는
    바와의 간격이 `6px`이 된다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.841의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14980155725, 9.0.840 / v840 `09071135`의 App `3cbb451e`, 빌드
    840)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v841을 받은 클라이언트에 낮은 epoch v840을 돌려주고
    이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가
    기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.840 `3cbb451e`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 토스트와 선택 바를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 휴대폰(폭 `720px` 미만)에서 재생목록 선택 바가 떠 있는 동안 뜬 토스트는, 바가 평소 자리(아래에서 `110px`)의
    `16px` 안으로 들어오지 않으면 평소 자리에 있고 들어오면 바 위 `16px`로 비켜 간다. `390 × 844`에서 트랙 6개 이하면 선택 모드가 아닐 때와 같은 평소 자리, 7 ~ 8개와
    긴 목록 맨 끝에서는 바 위 `16px`(7 ~ 8개면 떠 있는 동안 마지막 트랙 이름을 덮음), 바가 화면 아래에 떠 있는 긴 목록에서는 9.0.840처럼 바 위 `16px`이다. 폭 `720px`
    이상은 바뀌지 않았다. 실제 기기에서는 보지 않았다(§2 9.0.841 절의 블라인드 기기 후보).
- **App 9.0.840 열차: 목록 행 아이콘이 호버와 키보드 포커스에 원 배경 없이 색만 바뀜, PRO 업로드 취소가 `.pro-upload-cancel` 하나를 씀, 재생목록 선택 바 액션이 `56px`로 커짐(2026-11-24 배포 뒤, 9.0.840 / v840, App만):**
  App을 `app`으로 배포했다(Release 45363941537, PR #636 squash `09071135`, App `f6fcc094` → `3cbb451e`, checkpoint artifact 14906051801(9.0.839 `f6fcc094`, 로그로
  미루어 봄, §1 '복구'), 후보 artifact 14905415832, 커밋 표지 artifact 14906007180, 배포 기록 artifact 14906296480). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22
  `71f5b96c`의 버전 그대로다. 바뀐 것: `css/style.css`(연결된 기기 펼침, 관리자 부여 왕관, 관리자 설정 톱니의 `32px` 호버 원 배경을 없애 모든 목록 행 아이콘이 호버와
  키보드 포커스에 색만 바꿈(삭제·강퇴·해제·업로드 취소 X는 `var(--danger-foreground)`, 나머지는 `var(--primary)`, `:disabled` 제외), 관리자 버튼의 `outline: none`을 지워
  공용 2px 키보드 포커스 링이 돌아옴, 옛 `.btn-playlist-remove` 규칙을 `.pro-upload-cancel` 하나로 합침, `.playlist-selection-action` `54px` → `56px`(바 `70px`),
  휴대폰에서 떠 있는 선택 바 위 토스트 자리 `98px` → `100px`), `public/editorial-design.css`(`/designsystem/`의 같은 규칙과 재생목록 `−`의 키보드 포커스 파랑),
  `src/ui/playlist-view.ts`(PRO 업로드 취소 버튼의 클래스가 `pro-upload-cancel` 하나)다. 시험(단위 일곱 파일, e2e 네 파일)은 배포물이 아니다. 와이어, 서버, 저장 모양과
  키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 서비스 워커 코드, 문구, 자원 주인 등록부,
  npm 의존성은 바꾸지 않았다. 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이 없었다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `09071135`를 되돌린다(보고서 §6). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `09071135`에서 깨끗하게 거꾸로 적용됐음, 9.0.840의 기록의 git 대조), 9.0.841(위 항목,
    2026-11-25 09:45 KST 배포, squash `d40e8c8a`)이 그 위로 나갔다. 9.0.841이 이 열차가 바꾼 휴대폰 토스트 규칙(`css/style.css`)과 그 시험 두 파일
    (`e2e/playlist-edit-mode.test.ts`, `src/ui/__tests__/visualizer-layout-contract.test.ts`)을 다시 바꿨으므로, 문서와 버전 줄을 뺀 이 열차의 패치는
    `d40e8c8a`에서 혼자 깨끗하게 거꾸로 적용되지 않았고(그 세 파일에서 멈춤) 9.0.841의 패치를 먼저 거꾸로 적용하면 깨끗했다(9.0.841의 기록의 git 대조).
    9.0.842(2026-11-25 21:48 KST 배포, squash `4de95529`)가 그 위로 더 나간 지금도 이 열차의 패치는 같은 세 파일에서만 멈추고(9.0.842가 더한 멈춤 없음)
    9.0.841의 패치를 먼저 거꾸로 적용하면 깨끗하다(`4de95529`에 문서만 더한 이 기록의 갈래에서 임시 index로 한 이 기록의 git 대조). 9.0.841을 먼저, 또는 함께
    되돌린다(이 열차만 빼려면 그 세 파일을 손으로 맞춘다). 되돌리면 9.0.839처럼 연결된 기기 펼침,
    관리자 부여 왕관, 관리자 설정 톱니에 호버 원이 돌아오고 관리자 버튼에 키보드 포커스 링이 그려지지 않으며, 선택 바 액션은 `54px`, 휴대폰 토스트 자리는 `98px`로
    돌아간다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.840의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14906051801, 9.0.839 / v839 `97eb9857`의 App `f6fcc094`, 빌드
    839)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v840을 받은 클라이언트에 낮은 epoch v839를 돌려주고
    이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가
    기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.839 `f6fcc094`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 목록 행 아이콘과 선택 바를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 연결된 기기 펼침 화살표, 관리자 부여 왕관, 관리자 설정 톱니에 마우스를 올리거나 키보드 초점을 옮기면 회색 원
    없이 아이콘만 파랑이 되고(강퇴·해제와 PRO 업로드 취소 X는 빨강), 관리자 목록의 왕관, 톱니, 해제 X에 키보드 포커스 링이 다시 보인다. 재생목록 선택 바의 이동, 삭제,
    취소 동그라미가 `56px`로 커지고(바 `70px`), 휴대폰에서 바가 떠 있을 때 뜬 토스트는 바 위 `16px`에 있다. `/designsystem/`도 같다. 실제 기기에서는 보지 않았다(§2
    9.0.840 절의 블라인드 기기 후보).
- **App 9.0.839 열차: 재생목록의 선택 바가 맨 아래 트랙을 가리지 않음, 바가 사라질 때 그 공간이 부드럽게 닫힘(2026-11-24 배포 뒤, 9.0.839 / v839, App만):**
  App을 `app`으로 배포했다(Release 45309563620, PR #634 squash `97eb9857`, App `4a7d219a` → `f6fcc094`, checkpoint artifact 14882152595(9.0.838 `4a7d219a`, 로그로
  미루어 봄, §1 '복구'), 후보 artifact 14882180849, 커밋 표지 artifact 14882776865). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐
  것: `src/ui/playlist-removal.ts`(선택 모드에 들어갈 때 바가 덮을 선택 트랙을 브라우저의 부드러운 스크롤로 바 위로 올리고, 모드가 끝날 때 공간 안의 목록을 먼저 내린 뒤
  바를 숨김. 누름이 떨어진 뒤 올리기, 렌더 뒤 잇기, 사용자 입력으로 놓기, 모드를 연 누름의 떼는 클릭 막기, 시간 값 `ROOM_SCROLL_LIMIT_MS` 600ms)와
  `src/ui/playlist-view.ts`(RO-27 관문이 바가 떠나는 동안 현재 트랙 따라가기를 막음)다. 시험(`src/ui/__tests__/playlist-removal.test.ts`,
  `src/ui/__tests__/playlist-view.test.ts`, `e2e/playlist-edit-mode.test.ts`)과 자원 주인 등록부의 RO-27 글은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 서비스 워커 코드, 문구, CSS, npm 의존성은 바꾸지 않았다. 배포
  단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이 없었다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `97eb9857`을 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `97eb9857`에서 깨끗하게 거꾸로 적용됐음, 9.0.839의 기록의 git 대조), 9.0.840(위 항목,
    2026-11-24 18:21 KST 배포, squash `09071135`)이 그 위로 나갔다. 9.0.840이 이 열차가 더한 `e2e/playlist-edit-mode.test.ts`의 공간 절(바 높이를 적은 주석,
    그 절에 더한 토스트 행)을 다시 바꿨으므로, 문서와 버전 줄을 뺀 이 열차의 패치는 `09071135`에서 혼자 깨끗하게 거꾸로 적용되지 않았고(그 시험 파일에서
    멈춤, 런타임 파일 둘과 단위 시험은 깨끗함) 9.0.840의 패치를 먼저 거꾸로 적용하면 깨끗했다(9.0.840의 기록의 git 대조). 9.0.841(2026-11-25 09:45 KST 배포,
    squash `d40e8c8a`)이 그 위로 더 나간 지금은 이 열차의 패치가 `d40e8c8a`에서 그 시험 파일에 더해 9.0.841이 다시 바꾼 `src/ui/playlist-removal.ts`와 그 단위
    시험에서도 멈추고, 9.0.841과 9.0.840의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하다(이 기록의 git 대조). 9.0.841과 9.0.840을 먼저, 또는 함께 되돌린다(이
    열차만 빼려면 그 세 파일을 손으로 맞춘다). 되돌리면 9.0.838처럼 맨 아래 트랙을 고를 때
    선택 바가 그 트랙을 가리고, 모드가 끝날 때 공간이 한 프레임에 닫힌다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.839의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14882152595, 9.0.838 / v838 `5f42e38e`의 App `4a7d219a`, 빌드
    838)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v839를 받은 클라이언트에 낮은 epoch v838을 돌려주고
    이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가
    기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.838 `4a7d219a`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 재생목록을 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 긴 재생목록의 맨 아래 트랙을 고르면 나타나는 선택 바(이동, 삭제, 취소) 위로 목록이 부드럽게 올라가 그 트랙이 바
    위 16px에 놓이고, 모드가 끝나면 바가 흐려지는 동안(삭제 뒤에는 남은 트랙이 붙는 동안) 목록이 부드럽게 내려간 뒤 공간이 없어진다. 큰 화면 데스크톱도 같고, 동작
    줄이기에서는 움직임 없이 바로 자리를 잡는다. 실제 기기에서는 보지 않았다(§2 9.0.839 절의 블라인드 기기 후보).
- **App 9.0.838 열차: 내용 길이가 바뀌는 동안 스크롤 막대 썸이 끊기지 않음, 대화상자의 늦은 기본 초점이 키보드 Tab을 되돌리지 않음(2026-11-24 배포 뒤, 9.0.838 / v838, App만):**
  App을 `app`으로 배포했다(Release 45208875211, PR #632 squash `5f42e38e`, App `69ab8956` → `4a7d219a`, checkpoint artifact 14834577491(9.0.837 `69ab8956`, 로그로
  미루어 봄, §1 '복구')). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: `src/ui/custom-scrollbar.ts`(막대가 크기 보고
  안에서 같은 프레임에 배치하고, 크기가 바뀌는 동안은 스크립트가 썸을 옮기며, 크기가 멈춘 뒤 스크롤 타임라인을 한 번 만듦)와 `src/ui/dialog.ts`(늦게 돈 기본
  초점이 대화상자 안의 다른 자리에 있는 초점을 그대로 둠)다. 시험은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, 새 바닥, D1, 비밀, 바인딩,
  Wrangler 설정, CORS, 응답 헤더, 서비스 워커 코드, 문구, 자원 주인 등록부, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `5f42e38e`를 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있다(패치가 `5f42e38e`에서 깨끗하게 거꾸로 적용됨, 이 기록의 git 대조). 썸 고침과 대화상자 고침은 파일이 달라 하나만 빼려면 그
    파일과 시험만 되돌리는 손 변경이 된다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.838의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14834577491, 9.0.837 / v837 `dc14f512`의 App `69ab8956`,
    빌드 837)이다. 저장 최소 빌드 795 이상이라 `lower`가 필요 없고 PRO는 그대로 둔다. 낮은 epoch로 가는 손 되돌리기는 위 현재 경계 줄을 따른다.
- **App 9.0.837 열차: 테마를 바꾸면 화면 전체가 탭 전환처럼 0.25초 크로스페이드로 바뀜(2026-11-23 배포 뒤, 9.0.837 / v837, App만):**
  App을 `app`으로 배포했다(Release 45132548035, PR #630 squash `dc14f512`, App `ef59bf3c` → `69ab8956`, checkpoint artifact 14797888499(9.0.836 `ef59bf3c`, 로그로
  미루어 봄, §1 '복구'), 후보 artifact 14797529716, 커밋 표지 artifact 14798541766). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐
  것: `src/ui/settings.ts`(팔레트를 바꾸는 테마 칩 누름이 `src/ui/dom.ts`의 view transition 주인 `animateTransition()`의 갱신 안에서 `setTheme()`을 돌려 브라우저 기본
  root 크로스페이드가 화면 전체를 바꿈, 9.0.836의 전이 멈춤은 갱신 안에 그대로, 시작 호출, 이미 고른 칩의 누름, 동작 줄이기, API가 없는 브라우저는 바로 바뀜)와
  `css/style.css`(전이 멈춤 규칙이 root 자신의 `::before`, `::after`도 쥠)다. 시험(`src/ui/__tests__/settings.test.ts`, 다시 쓴 `e2e/theme-switch-motion.test.ts`,
  `e2e/helpers/wait.ts`의 주석)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱
  문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, 42개 언어의 문구, `src/ui/dom.ts`, 자원 주인 등록부, npm 의존성은 바꾸지
  않았다. 이 릴리스는 #620 뒤 다섯째 App 릴리스이고, 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이 없었다(§2 9.0.832 절의
  릴리스 도구 항목). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가
    정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `dc14f512`를 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있다(문서와 버전 줄을 뺀 패치가 `dc14f512`에서 깨끗하게 거꾸로 적용됨, 이 기록의 git 대조). 되돌리면 9.0.836의 바로 바뀌는 전환으로
    돌아가고, 크로스페이드만 빼려면 칩이 다시 `setTheme()`을 바로 부르게 하고 그 시험을 함께 되돌린다(보고서 §11).
  - 급할 때의 Cloudflare App 되돌리기: 9.0.837의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14797888499, 9.0.836 / v836 `973c628d`의 App `ef59bf3c`, 빌드
    836)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v837을 받은 클라이언트에 낮은 epoch v836을 돌려주고
    이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가
    기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.836 `ef59bf3c`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 테마 전환을 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 설정 > 일반에서 라이트와 다크를 바꾸면 화면 전체가 탭 전환처럼 0.25초 동안 옛 화면에서 새 화면으로
    크로스페이드한다(머리 포함, 휴대폰 배치의 아래 탭 막대는 같은 시간에 제 그룹으로 페이드). 새 화면은 첫 프레임부터 새 테마의 끝 색이다. 페이드 동안의 마우스와 휠
    입력은 탭 전환 뒤처럼 사라지고, 움직이는 내용은 멈춘 프레임이 옅어지며, 브라우저 툴바 색은 페이드가 시작할 때 바뀐다. 이미 고른 칩, 기기의 동작 줄이기, View
    Transition API가 없는 브라우저(옛 브라우저, Safari 18 이전, 옛 TV 빌드)에서는 9.0.836처럼 바로 바뀐다. 실제 기기에서는 보지 않았다(§2 9.0.837 절의 블라인드 기기
    후보).
- **App 9.0.836 열차: 테마를 바꿔도 이전 색이 남지 않음, 창이 나타난 길로 닫힘, 스크롤 막대 썸이 내용 길이를 따라감(2026-11-23 배포 뒤, 9.0.836 / v836, App만):**
  App을 `app`으로 배포했다(Release 45090296610, PR #628 squash `973c628d`, App `3d0ce939` → `ef59bf3c`, checkpoint artifact 14781167119(9.0.835 `3d0ce939`,
  9.0.836의 기록이 로그로 미루어 봄), 후보 artifact 14780616398, 커밋 표지 artifact 14780783621). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전
  그대로다. 바뀐 것: `src/ui/settings.ts`의 `setTheme()`(팔레트를 바꾸는 한 번의 강제 스타일 계산 동안만 `<html>`에 `theme-switching`을 닮)과 `css/style.css`의
  `@layer base` 규칙 하나(그 아래의 전이를 모두 끔, 애니메이션은 그대로), 닫힌 상태가 `display: none`인 다섯 창의 닫힘(`src/ui/dom.ts`의 닫히는 면 원장을 그
  자리에서 넓히고 그리기 차례를 둠, `src/ui/dialog.ts`, `src/ui/connect.ts`, `src/ui/settings.ts`의 언어 목록, `src/ui/playlist-slots-dialog.ts`, `css/style.css`의
  닫힘 애니메이션: 나타남을 거꾸로, 0.22초 ease-in, 20px 아래로), `src/ui/custom-scrollbar.ts`(막대의 ResizeObserver가 스크롤 영역의 직접 자식도 지켜봄,
  타이머·가감속·시간 값 없음)다. 시험(단위 7파일, 새 e2e 세 파일과 고친 `e2e/pro-entry-password.test.ts`, 그 세 파일을 WebKit 레인에 넣은 `playwright.webkit.config.ts`)과
  날짜 붙은 8.11.12 Back 가드 보고서의 단서 한 줄은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정,
  CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, 42개 언어의 문구, 자원 주인 등록부, npm 의존성은
  바꾸지 않았다. 이 릴리스는 #620 뒤 넷째 App 릴리스이고, 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이 없었다(§2
  9.0.832 절의 릴리스 도구 항목). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `973c628d`를 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `973c628d`에서 깨끗하게 거꾸로 적용됐음, 9.0.836의 기록의 git 대조), 9.0.837(위 항목,
    2026-11-23 16:40 KST 배포, squash `dc14f512`)이 그 위로 나갔다. 9.0.837이 이 열차가 더한 전이 멈춤 규칙(`css/style.css`), `setTheme()`(`src/ui/settings.ts`)과
    그 시험(`src/ui/__tests__/settings.test.ts`)을 다시 바꾸고 이 열차가 더한 `e2e/theme-switch-motion.test.ts`를 다시 썼으므로, 문서와 버전 줄을 뺀 이 열차의
    패치는 이제 `dc14f512`에서 혼자 깨끗하게 거꾸로 적용되지 않고 9.0.837의 패치를 먼저 거꾸로 적용하면 깨끗하다(그 네 파일에서 멈춤, 이 기록의 git 대조).
    9.0.837을 먼저, 또는 함께 되돌린다. 9.0.838(위 항목, 2026-11-24 00:48 KST 배포, squash `5f42e38e`)도 그 위로 나갔고 이 열차가 바꾼
    `src/ui/custom-scrollbar.ts`와 `src/ui/dialog.ts`를 다시 바꿨으므로, 이제는 9.0.838과 9.0.837을 먼저 거꾸로 적용해야 이 열차의 패치가 깨끗하다(이 기록의
    git 대조: `5f42e38e`에서 9.0.838, 9.0.837의 문서 밖 패치를 차례로 거꾸로 적용한 뒤 이 열차의 문서 밖 패치가 깨끗하게 거꾸로 적용됨). squash가 하나라 한 증분만 빼려면 그 증분의 파일과 시험만 되돌리는 손 변경이 된다(보고서 §11).
  - 급할 때의 Cloudflare App 되돌리기: 9.0.836의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14781167119, 9.0.835 / v835 `fbb96244`의 App `3d0ce939`, 빌드
    835)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v836을 받은 클라이언트에 낮은 epoch v835를
    돌려주고 이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드
    되돌리기가 기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.835 `3d0ce939`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 테마 전환, 창 닫힘, 스크롤 막대를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지
    않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 설정에서 라이트와 다크를 바꾸면 머리, 설정 칩, '동기화'와 '미디어' 알약, 재생목록 위 버튼 같은 면이 이전
    테마의 색에서 옮겨 가지 않고 바로 새 색이다(바꾸는 순간 돌던 전이는 끝값으로 건너뜀). 일반 창(예: '세션 나가기'), 연결 복구 창, '언어 선택' 목록, '다중 목록
    기능' 창, 트랙 이동 창은 닫힐 때 나타남을 거꾸로 돌아(배경이 옅어지고 패널이 옅어지며 20px 내려감, 0.22초) 사라지고, 줄에 선 다음 창과 답으로 여는 창은 그
    닫힘이 끝난 뒤 열린다. 나타나는 중에 닫은 창과 동작 줄이기 설정에서는 지금처럼 바로 닫힌다. 설정의 리버브나 이퀄라이저 고급 영역을 여닫으면 사용자 지정
    스크롤 막대의 썸이 내용 길이를 프레임마다 따라간다(변화가 시작될 때 한 프레임 늦음). 실제 기기에서는 보지 않았다(§2 9.0.836 절의 블라인드 기기 후보).
- **App 9.0.835 열차: 네트워크 없이 방을 만들거나 들어가면 네트워크 문제라고 알림(2026-11-21 배포 뒤, 9.0.835 / v835, App만):**
  App을 `app`으로 배포했다(Release 44906980656, PR #625 squash `fbb96244`, App `60f18e96` → `3d0ce939`, checkpoint artifact 14708725122(9.0.834 `60f18e96`,
  9.0.835의 기록이 로그로 미루어 봄), 후보 artifact 14706984453, 커밋 표지 artifact 14708760644). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전
  그대로다. 바뀐 것: 실패를 처리하는 순간 브라우저가 네트워크 없음을 알리고 서버 응답(프레임 type, 코드, HTTP status)이 없으면 방 만들기와 참여의 설정 줄,
  지연 기능 새로고침 창의 본문, QR 토스트가 이미 42개 언어에 있는 `error.network_issue`를 보인다(`src/app.ts`, `src/core/browser-offline.ts`(새),
  `src/core/lazy-feature-failure.ts`, `src/network/setup-offline-failure.ts`(새), `src/pro-room/setup-flow.ts`, `src/ui/setup-guest.ts`, `src/ui/setup-host.ts`,
  `src/ui/setup-qr-scanner.ts`, `src/ui/setup.ts`, `src/ui/visualizer.ts`. 시도 전 확인과 타이머는 없고, 지연 기능 실패는 실패한 순간의 오프라인 여부를 기록해
  붙들어 둠). 시험(단위 13파일, `e2e/offline-room-entry.test.ts`, 그 파일을 WebKit 레인과 후보 레인에 넣은 `playwright.webkit.config.ts`와
  `playwright.candidate.config.ts`)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS,
  응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, CSS, 42개 언어의 문구, 자원 주인 등록부, npm
  의존성은 바꾸지 않았다. 이 릴리스는 #620 뒤 셋째 App 릴리스이고, 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며 로그에 다시 읽기 알림이
  없었다(§2 9.0.832 절의 릴리스 도구 항목). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `fbb96244`를 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `fbb96244`에서 깨끗하게 거꾸로 적용됐음, 9.0.835의 기록의 git 대조), 9.0.836(위 항목,
    2026-11-23 09:44 KST 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 16:40 KST 배포, squash `dc14f512`)이 그 위로 나갔다. 9.0.836이 이 열차가
    WebKit 레인 목록(`playwright.webkit.config.ts`)에 더한 줄 바로 뒤에 자기 e2e 파일 셋을 더했으므로 이 열차의 패치는 `973c628d`에서 9.0.836의 패치를 먼저
    거꾸로 적용해야 깨끗했고(그 목록에서 멈춤. 9.0.836은 이 열차의 소스와 다른 시험을 건드리지 않음, 9.0.836의 기록의 git 대조), 9.0.836의 패치도 이제
    9.0.837을 먼저 되돌려야 거꾸로 적용되므로(위 9.0.836 항목), 문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서 9.0.837과 9.0.836의 패치를 그
    차례로 먼저 거꾸로 적용하면 깨끗하다(9.0.837은 이 열차가 바꾼 파일을 건드리지 않음, 이 기록의 git 대조). 9.0.837과 9.0.836을 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.835의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14708725122, 9.0.834 / v834 `79342cca`의 App `60f18e96`, 빌드
    834)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v835를 받은 클라이언트에 낮은 epoch v834를
    돌려주고 이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드
    되돌리기가 기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.834 `60f18e96`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 설정 화면의 안내를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 브라우저가 네트워크 없음을 알리는 동안 방 만들기나 참여(방 번호, QR로 읽은 번호, 초대 링크)가 서버의 답
    없이 실패하면 설정 화면의 빨간 줄이 "세션을 만들지 못했어요", "네트워크 오류가 발생했어요"나 "방장이 세션을 종료한 것 같아요" 대신 네트워크 문구 두
    줄("네트워크 연결에 문제가 있어요" / "인터넷 연결을 확인해 주세요")이고, 이 버전의 PRO 런타임을 받기 전의 PRO 입장은 새로고침 창의 제목과 버튼을 두고
    본문만 네트워크 문구이며, QR 디코더를 받지 못한 QR 스캔은 네트워크 토스트다. 버튼, 그 차례, 시간은 바뀌지 않고, 온라인일 때와 서버가 답한 실패는 지금
    글 그대로다. 오프라인에서 지연 청크가 실패한 문서는 네트워크가 돌아온 뒤에도 새로고침 전까지 네트워크 문구다. 실제 기기에서는 보지 않았다(§2 9.0.835
    절의 블라인드 기기 후보).
- **App 9.0.834 열차: 관성으로 미끄러지는 목록을 스크롤 막대로 잡으면 바로 따라옴, 막대를 누르는 동안 목록 잡아 두기(2026-11-21 배포 뒤, 9.0.834 / v834, App만):**
  App을 `app`으로 배포했다(Release 44874793217, PR #623 squash `79342cca`, App `fedf9e18` → `60f18e96`, checkpoint artifact 14695706489(9.0.833 `fedf9e18`,
  9.0.834의 기록이 로그로 미루어 봄), 후보 artifact 14694913286, 커밋 표지 artifact 14695626770). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전
  그대로다. 바뀐 것: `src/ui/custom-scrollbar.ts`(썸이나 막대 빈 곳을 누른 때부터 그 누름이 끝날 때까지 자기 목록에 `data-custom-scroll-held`를 달고, 배치는
  잡아 둔 목록을 스크롤할 수 있는 것으로 세며, 잡아 둔 목록에 휠을 넘기지 않고, 놓을 때 막대를 한 번 다시 잼, 타이머 없음)와 `css/style.css`(그 속성을
  `overflow: hidden !important`로 바꾸는 `@layer safety` 규칙 하나)다. 시험(`src/ui/__tests__/custom-scrollbar.test.ts`, `src/ui/__tests__/player-controls.test.ts`,
  `e2e/custom-scrollbar-timeline.test.ts`)과 등록부의 글(RO-56 새 레코드, RO-27의 흐름 문구)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward
  floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드,
  42개 언어의 문구, 호버 관문, npm 의존성은 바꾸지 않았다. 이 릴리스는 #620 뒤 둘째 App 릴리스이고, 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌렸으며
  로그에 다시 읽기 알림이 없었다(§2 9.0.832 절의 릴리스 도구 항목). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `79342cca`를 되돌린다(보고서 §11). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `79342cca`에서 깨끗하게 거꾸로 적용됐음, 9.0.834의 기록의 git 대조), 9.0.835(위 항목,
    2026-11-21 22:06 KST 배포, squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 09:44 KST 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 16:40 KST
    배포, squash `dc14f512`)이 그 위로 나갔다. 9.0.835는 이 열차가 바꾼 파일(`css/style.css`, `src/ui/custom-scrollbar.ts`와 그 시험들)을 건드리지 않아 이
    열차의 패치는 `fbb96244`에서도 혼자 깨끗했지만(9.0.835의 기록의 git 대조), 9.0.836이 이 열차가 더한 누르는 동안 잡아 두기 행 안의 ResizeObserver 대역
    호출(`src/ui/__tests__/custom-scrollbar.test.ts`)을 바꿨으므로 `973c628d`에서는 9.0.836의 패치를 먼저 거꾸로 적용해야 깨끗했고(9.0.836의 기록의 git
    대조), 9.0.836의 패치도 이제 9.0.837을 먼저 되돌려야 거꾸로 적용된다(위 9.0.836 항목). 그래서 문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서
    9.0.837과 9.0.836의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하다(9.0.837만 먼저 넣어서는 그 시험 파일에서 멈추고, 9.0.836과 9.0.837이 함께 바꾼
    `css/style.css`와 9.0.836이 함께 바꾼 `src/ui/custom-scrollbar.ts`에서는 그대로 거꾸로 적용됨. 9.0.835는 거치지 않아도 됨, 이 기록의 git 대조). 9.0.837과
    9.0.836을 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.834의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14695706489, 9.0.833 / v833 `884015a0`의 App `fedf9e18`, 빌드
    833)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v834를 받은 클라이언트에 낮은 epoch v833을
    돌려주고 이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드
    되돌리기가 기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.833 `fedf9e18`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 스크롤 막대를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 사용자 정의 스크롤 막대가 붙은 모든 목록에서 썸을 누르면(마우스, 펜, 손가락) 그 누름이 끝날 때까지 목록이
    손으로 스크롤되지 않아, 관성으로 미끄러지던 목록이 누른 순간 멈추고 썸을 끌면 바로 따라온다. 막대 빈 곳을 누르면 지금처럼 그 자리로 점프하고 놓을 때까지
    관성이 이어지지 않는다. 놓은 뒤에는 잡아 두지 않아, 아주 짧게 잡았다 놓으면 아직 오는 관성이 목록을 다시 움직일 수 있다(오너 결정). 그림은 바뀌지 않는다. 실제
    기기에서는 보지 않았다(§2 9.0.834 절의 블라인드 기기 후보).
- **App 9.0.833 열차: 스크롤 막대가 마우스·펜을 올리면 나타나고 막대 위에 있는 동안 남음, 숨은 막대는 손가락도 통과(2026-11-21 배포 뒤, 9.0.833 / v833, App만):**
  App을 `app`으로 배포했다(Release 44780691557, PR #621 squash `884015a0`, App `d8f27952` → `fedf9e18`(deployment `979752a1`), checkpoint artifact
  14651313108(9.0.832 `d8f27952`), 후보 artifact 14651356072, 커밋 표지 artifact 14651082097). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전
  그대로다. 바뀐 것: `css/style.css`(숨은 썸의 `pointer-events: auto`를 지워 숨은 막대는 포인터와 손가락을 통과시킴, 끄는 동안 썸의 누름 색 `.dragging`),
  `src/ui/custom-scrollbar.ts`(마우스나 펜이 넘치는 스크롤 영역에 오르거나 움직이면 막대를 띄우고, 호버 포인터가 막대 위에 있는 동안 붙잡으며, 막대 위 휠을
  목록으로 넘기고, 스크롤 세션이 자기 시계를 가짐, 원래 있던 사라짐 지연 `FADE_DELAY` 그대로)와 `src/ui/hover-pointer.ts`(호버를 켜는 판단 `isHoverInput`을 내보냄,
  호버 관문의 동작 그대로)다. 시험(`src/ui/__tests__/custom-scrollbar.test.ts`, `src/ui/__tests__/hover-pointer.test.ts`, `e2e/custom-scrollbar-timeline.test.ts`)과
  등록부의 글(RO-27의 흐름 목록에 막대 위 휠의 이름)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩,
  Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, 42개 언어의 문구, npm 의존성은
  바꾸지 않았다. 이 릴리스는 #620 뒤 첫 App 릴리스이고, 배포 단계의 기록은 `record-current app`을 기다림 모드로 돌려 첫 읽기에서 새 배포를 봤다(§2 9.0.832
  절의 릴리스 도구 항목). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `884015a0`을 되돌린다(보고서 §9). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `884015a0`에서 깨끗하게 거꾸로 적용됐음, 9.0.833의 기록의 git 대조), 9.0.834(위 항목,
    2026-11-21 15:19 KST 배포, squash `79342cca`), 9.0.835(위 항목, 2026-11-21 22:06 KST 배포, squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 09:44 KST 배포,
    squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 16:40 KST 배포, squash `dc14f512`)이 그 위로 나갔다. 9.0.834가 이 열차가 바꾼
    `src/ui/custom-scrollbar.ts`와 `e2e/custom-scrollbar-timeline.test.ts`를 다시 바꿨으므로 이 열차의 패치는 9.0.834의 패치를 먼저 거꾸로 적용해야
    깨끗했고(9.0.834의 기록이 `79342cca`에서, 9.0.835의 기록이 `fbb96244`에서 본 git 대조), 9.0.836이 `src/ui/__tests__/custom-scrollbar.test.ts`에서 이
    열차가 더한 호버 묶음 바로 앞에 자기 행 묶음을 더하고 호버 묶음 안의 주석 둘을 고쳤으며 9.0.834가 더한 행 안의 ResizeObserver 대역 호출을 바꿨으므로
    `973c628d`에서는 9.0.836과 9.0.834의 패치를 그 차례로 먼저 거꾸로 적용해야 깨끗했다(9.0.836의 기록의 git 대조). 9.0.836의 패치도 이제 9.0.837을 먼저
    되돌려야 거꾸로 적용되므로(위 9.0.836 항목), 문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서 9.0.837, 9.0.836과 9.0.834의 패치를 그 차례로
    먼저 거꾸로 적용하면 깨끗하다(9.0.834의 패치도 9.0.837과 9.0.836을 먼저 되돌려야 거꾸로 적용됨, 위 9.0.834 항목. 9.0.837이 함께 바꾼 `css/style.css`에서는
    이 열차의 패치가 그대로 거꾸로 적용되고, 9.0.835는 이 열차가 바꾼 파일을 건드리지 않아 거치지 않아도 됨, 이 기록의 git 대조). 9.0.837, 9.0.836과
    9.0.834를 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 9.0.833의 코드를 빼는 대상은 이 릴리스의 checkpoint App(artifact 14651313108, 9.0.832 / v832 `8fc3c7b7`의 App `d8f27952`, 빌드
    832)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v833을 받은 클라이언트에 낮은 epoch v832를
    돌려주고 이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드
    되돌리기가 기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App(9.0.832 `d8f27952`)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 스크롤 막대를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 사용자 정의 스크롤 막대가 붙은 모든 목록에서 마우스나 펜을 넘치는 목록에 올리거나 움직이면 막대가 나타나고(썸
    0.2), 포인터가 막대 위에 있는 동안 사라지지 않으며(썸 위에서는 0.4), 마우스로 끄는 동안 썸은 0.6이고, 막대 위 휠은 그 목록을 굴린다(부드럽지 않고 한 번에 넘어감). 숨은 막대는 포인터와
    손가락을 받지 않아, 숨은 썸 자리에서 시작한 손가락 밀기는 썸을 끌지 않고 목록을 손가락만큼 굴린다. 손가락으로는 호버로 나타나지 않는다(스크롤하면 전처럼
    나타남). 실제 기기에서는 보지 않았다(§2 9.0.833 절의 블라인드 기기 후보).
- **App 9.0.832 열차: 세션 초기화 화면이 바쁜 페이지에서도 프레임이 오는 한 0.2초 페이드인을 다 보인 뒤 떠남(2026-11-20 배포 뒤, 9.0.832 / v832, App만):**
  App을 `app`으로 두 번 배포했다. 첫 실행(Release 44647634158, PR #618 squash `8fc3c7b7`, App `046b29c6` → `5d23f1ca`(deployment `c088443a`),
  checkpoint artifact 14589391887, 후보 artifact 14589091292)은 App 배포 뒤 기록 단계에서 실패했지만 두 자동 복구가 옛 API 답을 읽어 아무것도
  되돌리지 않아(우연) 9.0.832가 운영에 남았다. 오너의 결정으로 같은 커밋을 다시 낸 Release 44671941713은 성공했다(App `5d23f1ca` → `d8f27952`(deployment
  `a7b2e737`), checkpoint artifact 14600771841(9.0.832 `5d23f1ca`), 같은 후보 artifact, 커밋 표지 artifact 14599793742, §2 최근 해결 근거). PRO room은 R4의 `e7657f88`이고, 다른 넷은
  9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: `src/core/session-reset.ts`(보이는 페이지는 세션 초기화 화면의 첫 프레임을 0.8초까지 기다리고, 첫
  프레임이 대비 타이머를 그 프레임부터 다시 걸며 페이드인의 남은 시간을 그 전환의 시계로 읽음, RO-23의 주인을 제자리에서 넓힘)와
  `src/core/navigation-contract.ts`(새 시간 값 `RESET_FIRST_FRAME_LIMIT_MS` 800, RO-23의 시간 값 집)다. 시험(`e2e/boot-splash.test.ts`,
  `src/core/__tests__/session-reset.test.ts`, `src/core/__tests__/navigation-contract.test.ts`), 등록부의 글(RO-23)과 계약 문서
  `docs/design/page-navigation-ownership.md`는 배포물이 아니다. 와이어, 서버, 저장 모양과 키(다음 페이지로 넘기는 sessionStorage 표지와 그 시점 규칙
  포함), 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임
  모양, PRO 요청과 응답, 서비스 워커 코드, 42개 언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `8fc3c7b7`을 되돌린다(보고서 §8). 이 열차는 다른 App 열차가 그 위에
    쌓이기 전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 열차 머리 `4c654c1c`에서 깨끗하게 거꾸로 적용됐음, 9.0.832의 기록의 git 대조), 9.0.833(위 항목,
    2026-11-21 02:13 KST 배포, squash `884015a0`), 9.0.834(위 항목, 2026-11-21 15:19 KST 배포, squash `79342cca`), 9.0.835(위 항목, 2026-11-21 22:06 KST 배포,
    squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 09:44 KST 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 16:40 KST 배포, squash `dc14f512`)이 그
    위로 나갔다. 9.0.833, 9.0.834, 9.0.835, 9.0.836, 9.0.837과 그 앞 #620(릴리스 도구만), #627(시험 도우미만)은 이 열차가 바꾼
    파일(`src/core/session-reset.ts`, `src/core/navigation-contract.ts`와 그 시험들)을 건드리지 않았다: 문서와 버전 줄을 뺀 이 열차의 패치는 `dc14f512`에서도
    혼자 깨끗하게 거꾸로 적용된다(이 기록의 git 대조).
  - 급할 때의 Cloudflare App 되돌리기: 9.0.832의 코드를 빼는 대상은 첫 실행의 checkpoint App(artifact 14589391887, 9.0.831 / v831 `0889df09`의 App
    `046b29c6`, 빌드 831)이다. 두 번째 실행의 checkpoint App(artifact 14600771841, `5d23f1ca`)은 같은 9.0.832 코드라 그 대상이 아니다. 대상 App은 저장
    최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v832를 받은 클라이언트에 낮은
    epoch v831을 돌려주고 이 열차를 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 미리 실행과 CSP 핀은 이 열차가 바꾸지 않아 되돌린 App도 같은 핀을 낸다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 그 실행의 checkpoint App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 세션 초기화 화면을 보지 않는다. 첫 실행은 App 배포 뒤 기록 단계에서 실패해
    그 복구(대상 9.0.831)가 배포 job과 독립 recovery job에서 돌았지만, 두 복구 모두 옛 API 답을 읽어 아무것도 되돌리지 않았다(독립 recovery job은 첫
    읽기가 새 배포를 보아 9.0.831로 되돌리기로 했다가 바로 뒤 소유 확인 읽기가 옛 답이라 멈춤, 보고서 §11.3). 그 실행의 smoke 넷과 최종 소유권 확인은
    돌지 않았다. 두 번째 실행은 smoke 넷과 최종 소유권 확인을 통과해 그 복구는 돌지 않았고, 실패했더라도 checkpoint가 9.0.832 `5d23f1ca`라 같은
    코드로만 갔다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다(첫 실행 때, 두 번째 실행은 코드와 캐시 epoch가 같아 다시 띄우지 않음). 바쁜 기기(특히 아이폰과 아이패드의 WebKit)에서 세션 나가기나 세션 새로고침의 초기화 화면이, 페이지가
    프레임을 그리는 한 0.2초 페이드인을 다 보인 뒤에 다음 페이지로 넘어간다(전에는 화면이 안 보이거나 반쯤 보인 채 넘어갈 수 있었음). 화면에 보이는데 한
    장도 그리지 못하는 페이지는 0.32초 대신 0.8초에 넘어가고, 숨은 탭과 빠른 기기는 그대로다. 실제 아이폰과 아이패드에서는 보지 않았다(§2 9.0.832 절의
    블라인드 기기 후보).
- **App 9.0.831 열차: 9.0.830 열차(WebKit에서 늦게 온 앱 스타일, 소리 복구 F-2501·F-2502, 한자 글꼴 차례, 다크 테마 미디어 선택 창 아이콘의 마우스 올림 색, PRO 직결 증명 창 2초, 소리가 잡히면 닫히는 선택 창, Inter 기호, 키보드로 움직일 때만 초점 테두리, 안내 없이 끝난 공유의 기록 한 줄)와 공유 씹힘의 원인 고침, 키가 눌린 순간의 초점 테두리, 디자인 시스템 로딩 헤더 로고의 Q(2026-11-19 배포 뒤, 9.0.831 / v831, App만):**
  App을 `app`으로 배포했다(Release 44368245447, PR #614 squash `0889df09`(그 부모가 9.0.830의 PR #613 squash `eae02e89`), App `79634692` → `046b29c6`, checkpoint artifact
  14457172879, 후보 artifact 14457460213, 커밋 표지 artifact 14457327752). 9.0.830 / v830은 main에 머지됐지만 나가지 않았다(오너 보류). PRO room은 R4의 `e7657f88`이고, 다른 넷은
  9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: `src/core/app-stylesheet.ts`(새 파일)와 `src/app.ts`(부트스트랩이 `<body>`의 앱 스타일을 기다림), `src/ui/setup.ts`와
  `src/ui/setup-shared.ts`(실패로 열린 부팅이 다시 시도를 유지, A), `src/audio/context-recovery.ts`(RO-01의 두 갈래, B), `src/i18n/locale-fonts.ts`와 주석 셋(`src/i18n/font-loading-policy.ts`,
  `src/i18n/app-font-contract.ts`, `src/ui/user-text-font.ts`, 한자 가족의 차례, C), `css/style.css`(D의 다크 아이콘 마우스 올림 규칙 지움, G의 글꼴 묶음 주석, H의 `:focus-visible` 규칙 48개
  관문과 옛 엔진 사본, 칸 안쪽 테두리, 지운 포인터 초점 표시 셋), `src/network/pro-system-audio-direct.ts`(E의 증명 창 1초에서 2초, RO-20), `src/audio/system-capture.ts`,
  `src/audio/system-audio-policy.ts`, `src/types/index.ts`, `src/ui/player-controls.ts`(F의 캡처 사건 `system-audio:start-captured`와 선택 창 닫기, 재생 탭의 '공유 준비 중...'과 프로필 표시,
  I의 info 기록 한 줄), 글꼴 시트 다섯(`css/fonts/app/`)과 새 기호 면 일곱(`fonts/app/inter-symbols/`), 빠진 구운 사본 둘, `src/i18n/font-prefetch-samples.ts`,
  `public/designsystem/index.html`(G), `src/ui/hover-pointer.ts`, `src/ui/dialog.ts`, `src/ui/range-drag.ts`, `src/ui/settings.ts`, `public/designsystem/README.md`(H와 H-6·H-7),
  `src/pro-room/runtime.ts`, `src/pro-room/playback-controller.ts`, `src/pro-room/playback-authority-hooks.ts`, `src/pro-room/system-audio-bridge.ts`, `src/pro-room/system-audio-service.ts`(공유
  씹힘의 원인 고침, RO-21을 넓힘), `public/editorial-design.css`(J)다. 글꼴 생성기와 검사, 전체 Inter `fonts/inter-full.ttf`와 기록, CI의 의존성 보안 검사 범위(`.github/workflows/ci.yml`),
  등록부의 글(RO-01, RO-20, RO-21, RO-29)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서
  CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, 42개 언어의 문구, npm 의존성은 바꾸지 않았다(버스 사건 하나
  `system-audio:start-captured`와 `<html>`의 속성 하나 `data-keyboard-navigation`은 페이지 안에서만). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(버전 끝자리가 App 빌드 번호이고 둘째 자리는 오너가 정한다.
    그 전에 다른 앱 업데이트가 나가면 그다음 번호. 머지만 되고 나가지 않은 9.0.830 / v830은 다시 쓰지 않는다). 가장 최근 main 위에서 이 열차의 두 squash를 9.0.831의 `0889df09`,
    그다음 9.0.830의 `eae02e89` 차례로 되돌린다. 9.0.831의 squash가 9.0.830이 바꾼 자리(`src/ui/hover-pointer.ts`와 그 시험, `src/audio/__tests__/system-capture-stop.test.ts`,
    `e2e/system-audio-controls.test.ts`, `e2e/keyboard-focus-ring.test.ts`)를 다시 바꿨으므로 9.0.830의 패치는 혼자 깨끗하게 거꾸로 적용되지 않고, 문서와 버전 줄을 뺀 두 패치가
    `0889df09`에서 그 차례로 깨끗하게 거꾸로 적용됐다(9.0.831의 기록의 git 대조). 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 이 두 squash로 되돌릴 수 있었고, 9.0.832(위 항목,
    squash `8fc3c7b7`, 그 앞에 시험만 고친 #616 `771af223`), 9.0.833(위 항목, 2026-11-21 배포, squash `884015a0`), 9.0.834(위 항목, 2026-11-21 배포, squash `79342cca`),
    9.0.835(위 항목, 2026-11-21 배포, squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 배포, squash `dc14f512`)이 그 위로 나갔다. #616과 9.0.832는 두 패치가 바꾼 자리를 건드리지 않았지만(두 패치는 `8fc3c7b7`에서도 그 차례로 깨끗함),
    9.0.833이 9.0.830이 바꾼 `src/ui/hover-pointer.ts`를 다시 바꿨고(호버를 켜는 판단 `isHoverInput`을 내보냄), 9.0.834가 9.0.830이 바꾼 `src/ui/__tests__/player-controls.test.ts`의
    import 자리를 다시 바꿨으며 9.0.833의 패치도 9.0.834를 먼저 되돌려야 거꾸로 적용되고(위 9.0.833 항목), 9.0.835가 9.0.831이 WebKit 레인
    목록(`playwright.webkit.config.ts`)에 더한 줄 바로 뒤에 자기 e2e 파일을 더했고(그래서 9.0.831의 패치는 `fbb96244`에서 9.0.835의 패치를 먼저 거꾸로 적용해야 깨끗했음,
    `79342cca`에서는 혼자 깨끗했음, 9.0.834와 9.0.835의 기록), 9.0.836이 그 9.0.835의 줄 바로 뒤에 자기 e2e 파일 셋을 더하고 9.0.830이 바꾼 `src/ui/settings.ts`의 언어 목록 닫기
    자리를 다시 바꿨으며(그래서 `973c628d`에서 9.0.831의 패치는 9.0.836과 9.0.835의, 9.0.830의 패치는 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.831의 패치를 그 차례로 먼저 거꾸로 적용해야
    깨끗했음, 9.0.836의 기록), 9.0.836의 패치도 이제 9.0.837을 먼저 되돌려야 거꾸로 적용된다(위 9.0.836 항목). 그래서 9.0.831의 패치는 이제 `dc14f512`에서 9.0.837, 9.0.836과
    9.0.835의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하고, 9.0.830의 패치는 `dc14f512`에서 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.831, 9.0.830의 패치를 그 차례로 거꾸로
    적용하면 깨끗하다(9.0.832와 #616은 거치지 않아도 된다. 9.0.830의 패치가 9.0.835와 함께 바꾼 `src/app.ts`, `src/ui/setup.ts`, `src/ui/__tests__/app-ux-contract.test.ts`, 9.0.836과
    함께 바꾼 `src/ui/dialog.ts`와 그 시험 둘(`src/ui/__tests__/connect-i18n.test.ts`, `dialog.test.ts`), 9.0.836과 9.0.837이 함께 바꾼 `css/style.css`와 `settings.test.ts`는
    `dc14f512`에서도 그대로 거꾸로 적용되고, `src/ui/settings.ts`는 `973c628d`에서처럼 9.0.836이 바꾼 언어 목록 닫기 자리에서만 멈춤, 이 기록의 git 대조). 9.0.837, 9.0.836,
    9.0.835, 9.0.834와 9.0.833을 먼저, 또는 함께 되돌린다. 증분 하나만 빼는 것은 그 증분의 커밋만 되돌린다(보고서 §15, §20).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14457172879, 9.0.829 / v829 `1cd64575`의 App `79634692`, 빌드
    829)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v831을 받은 클라이언트에 낮은
    epoch v829를 돌려주고 이 열차 전체(9.0.830과 9.0.831)를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App은 자기 마크업, CSS와 글꼴 시트를 같은 Worker에서 함께 내주고, 미리 실행과 CSP 핀은 이 열차가 바꾸지 않았다.
    그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.829)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 WebKit의 첫 열기, 소리 복구 창, 글꼴과 기호, 선택 창과 재생 탭, 초점 테두리, PRO 공유를 보지 않는다. 이
    릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다(9.0.829에서 바로 9.0.831로). 다크 테마의 미디어 선택 창에서 '로컬 파일 불러오기'와 '시스템 오디오 공유' 아이콘이 마우스를 올리거나
    눌러도 파래지지 않는다. 시스템 오디오 공유는 브라우저의 공유 창이 소리가 든 캡처를 돌려주면 미디어 선택 창이 닫히고, 재생 탭 제목이 '공유 준비 중...'이고 그 아래 줄이 처음부터
    프로필 표시('≤256 kbps · DISPLAY' 등)다. ≤ ≈ → ★ ※ ✓ 같은 기호 280개가 앞뒤 라틴과 같은 Inter 모양과 크기다. 초점 테두리는 키보드로 움직일 때만 보이고(칸을 누르고 스페이스,
    글자 입력, 스스로 뜬 대화상자에는 없음), 건너뛰기 링크로 간 칸, 채팅 기록, 재생목록은 테두리를 자기 상자 안쪽에 그린다. 디자인 시스템 페이지 로딩 헤더의 로고에서 Q 꼬리가 보인다.
    화면 그대로인 것: 느린 연결에서 WebKit의 첫 열기가 다시 시도 화면 대신 시작 화면으로 열리고, 드문 두 경우에 소리 복구 창이 뜨며, 처음 방문의 일본어·중국어 화면이 다른 한자 글꼴을
    먼저 받지 않고, PRO 같은 와이파이에서 응답 뒤 1 ~ 2초에 증명이 오는 청취자도 직결로 듣고, PRO 방에서 공유를 끈 직후나 화면 복귀·Sync 중에 누른 공유가 버려지지 않는다.
- **App 9.0.829 열차: 휴대폰 시작 화면의 언어 버튼과 모든 단계의 위 경계, 버전 끝자리가 App 빌드 번호, 시스템 오디오 공유의 '공유 준비 중...', 홈 화면 앱의 홈 바 띠(2026-11-17 배포 뒤, 9.0.829 / v829, App만):**
  App을 `app`으로 배포했다(Release 44017206355, PR #607 squash `1cd64575`, App `b7d3fede` → `79634692`, checkpoint artifact 14298778854, 후보 artifact
  14298413987, 커밋 표지 artifact 14299192744). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: `css/style.css`(폭 720px
  미만 휴대폰 배치의 시작 화면 규칙 둘, 설치 앱의 body 배경이 뿌리 배경을 따름), `css/playback-actions.css`(바쁜 모양의 열쇠가 `:disabled`에서 `[aria-busy='true']`로, 준비 중
  버튼이 글자를 담을 만큼 늘어남), `index.html`(로딩 화면 시트의 뿌리 배경 붙잡기 `boot-splash-root-hold`와 올라가기 `boot-splash-root-rise`, 시스템 오디오 버튼의 live 속성,
  미디어 선택 창의 숨은 상태 영역), `src/audio/system-capture.ts`와 `src/audio/system-audio-policy.ts`(캡처의 시작 시도 읽기 전용 확인과 끝 사건), `src/audio/ui-sounds.ts`(공유를
  시작하는 누름의 터치 소리), `src/ui/player-controls.ts`(선택 창의 누름과 닫힘, 버튼), `src/ui/toast.ts`(창이 맨 위일 때 토스트를 창 안 상태 영역으로 되풀이),
  `src/types/index.ts`(버스 사건 `system-audio:start-settled`, 페이지 안에서만), 42개 언어 파일의 번역 키 하나(`system_audio.button_preparing`)다. 버전 규칙의 릴리스 신원
  가드(`scripts/release-identity.mts`)와 문서 둘(`docs/release-versioning.md`, `docs/hotfix-procedure.md`)은 배포물이 아니다. 와이어, 서버, 저장 모양과 키, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, PRO 요청과 응답, 서비스 워커 코드, 글꼴 파일,
  npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(새 규칙으로 버전 끝자리가 App 빌드 번호이고 둘째 자리는
    오너가 정한다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `1cd64575`를 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기
    전까지 혼자 되돌릴 수 있었고(문서와 버전 줄을 뺀 패치가 `1cd64575`에서 깨끗하게 거꾸로 적용됐음), 9.0.831(위 항목, 2026-11-19 03:20 KST 배포, 9.0.830의 squash `eae02e89`와 9.0.831의
    squash `0889df09`), 9.0.832(위 항목, 2026-11-20 배포, squash `8fc3c7b7`), 9.0.833(위 항목, 2026-11-21 배포, squash `884015a0`), 9.0.834(위 항목, 2026-11-21 배포, squash `79342cca`), 9.0.835(위 항목, 2026-11-21 배포, squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 배포, squash `dc14f512`)이 그 위로 나갔다. 9.0.830이 시스템 오디오 캡처와 선택 창(`src/audio/system-capture.ts`, `src/audio/system-audio-policy.ts`, `src/ui/player-controls.ts`,
    `src/types/index.ts`)과 그 시험들(`src/ui/__tests__/player-controls.test.ts`, `src/ui/__tests__/setup-language-button.test.ts`,
    `src/audio/__tests__/system-capture-stop.test.ts`, `e2e/system-audio-controls.test.ts`)을 같은 자리에서 바꿨고, 그 뒤 시험만 고친 #616 `771af223`과 9.0.832가 이 열차가 더한
    `e2e/boot-splash.test.ts`의 도움 함수와 설치 앱 행 자리를 다시 바꿨고(9.0.832는 #616이 바꾼 자리도 다시 바꿈), 9.0.833이 9.0.830이 바꾼 `src/ui/hover-pointer.ts`를 다시 바꿨고,
    9.0.834가 9.0.830이 바꾼 `src/ui/__tests__/player-controls.test.ts`의 import 자리와 9.0.833이 바꾼 스크롤 막대 파일을 다시 바꿨고, 9.0.835가 9.0.831이 바꾼
    `playwright.webkit.config.ts`의 WebKit 레인 목록 자리를 다시 바꿨고, 9.0.836이 그 목록의 9.0.835 자리와 9.0.834가 바꾼 `src/ui/__tests__/custom-scrollbar.test.ts`를 다시 바꿨고,
    9.0.837이 9.0.836이 바꾼 자리(`css/style.css`의 전이 멈춤 규칙, `src/ui/settings.ts`의 `setTheme()`과 그 시험, `e2e/theme-switch-motion.test.ts`)를 다시 바꿨으므로,
    문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서 혼자 깨끗하게 거꾸로 적용되지 않고 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831의 두 squash(9.0.831,
    그다음 9.0.830)의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하다(9.0.837 없이는 9.0.836의 패치가 그 네 파일에서, 9.0.836 없이는 9.0.835의 패치가 `playwright.webkit.config.ts`에서,
    9.0.834의 패치가 `src/ui/__tests__/custom-scrollbar.test.ts`에서, 9.0.835 없이는 9.0.831의 패치가 `playwright.webkit.config.ts`에서, 9.0.834 없이는 9.0.833의 패치가
    `src/ui/custom-scrollbar.ts`와 `e2e/custom-scrollbar-timeline.test.ts`에서, 9.0.833 없이는 9.0.830의 패치가 `src/ui/hover-pointer.ts`에서 멈추고, 9.0.831의 패치만 먼저
    넣거나, #616 없이 9.0.832만 넣거나, 9.0.832보다 #616을 먼저 넣어서는 깨끗하지 않음, 이 기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616과 9.0.831을 먼저,
    또는 함께 되돌린다. 증분 하나만 빼는 것도 같은 길이다(보고서 §10). 버전 규칙만 되돌릴 일은 없다고 보며, 되돌린다면 가드와 문서 둘을 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14298778854, 9.0.53 / v828 `9fb7c8a8`의 App `b7d3fede`, 빌드
    828)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v829를 받은 클라이언트에 낮은
    epoch v828을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App은 자기 마크업, CSS와 번역을 같은 Worker에서 함께 내주고, 미리 실행과 CSP 핀은 이 열차가 바꾸지 않았다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.53)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 시작 화면의 배치, 시스템 오디오 선택 창이나 설치 앱의 띠를 보지 않는다. 이 릴리스는 성공해 그
    복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 폭 720px 미만 휴대폰의 시작 화면에서 언어 버튼의 둥근 배경과 초점 테두리가 위까지 다 보이고 윗부분도 눌리며, 세로가 짧아 내용이
    스크롤되면 모든 단계가 제목보다 16px 위에서 내용을 자르고 스크롤 막대도 거기서 시작한다(그대로 둔 화면은 같음). 데스크톱 Chromium에서 미디어 선택 창의 시스템 오디오 공유를 누르면
    소리가 방에 나갈 때까지 창이 열려 있고 버튼이 일반 방과 PRO 방 똑같이 '공유 준비 중...'(도는 표시와 흐림이 붙은 바쁜 모양)이며, 켜지지 않으면 창이 남고 버튼이 원래대로 돌아온다. 홈 화면에
    설치한 아이폰·아이패드 앱에서 로딩 화면이 붙잡혀 있는 동안 홈 바 띠가 로딩 화면과 같은 순검정·순흰색이고 앱 색으로 같이 올라간다(새로고침은 오너가 2026-11-17 14:20 ~ 14:29 KST에 아이폰 홈 화면 앱에서 확인함, 원인은 여전히 추론). Safari, 컴퓨터,
    안드로이드의 로딩 화면 색은 같다.
- **App 9.0.53 열차: 홈 화면에 설치한 아이폰·아이패드 앱의 첫 열기(로고 자리, 띠 색, 덮개, 올라오기)와 모든 로딩 표시의 구글 Material 움직임과 링 마스크(2026-11-17 배포 뒤, 9.0.53 / v828, App만):**
  App을 `app`으로 배포했다(Release 43914550117, PR #605 squash `9fb7c8a8`, App `2d9bd678` → `b7d3fede`, checkpoint artifact 14249302407, 후보 artifact
  14247254245, 커밋 표지 artifact 14248824053). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: `index.html`의
  머리 미리 실행(설치 앱 표시 `data-boot-installed`, 짧은 첫 화면에서 로딩 화면에 주는 화면 높이 `--boot-splash-height`와 덮개 `data-boot-hold`, 세션
  새로고침이 연 페이지의 로딩 표시 위상의 새 주기)과 그 CSP 핀(`src/core/boot-preflight.ts`, `fEshNMQN…`), 로딩 화면 스타일(설치 앱의 띠 색과
  `boot-splash-rise`, 덮개 동안 앱을 내주지 않음, 로딩 표시 고리의 경로 자르기), `src/core/platform.ts`(설치 앱의 덮개 끝내기),
  `browser/classic-runtime/wordmark-anim.ts`(덮개 동안 그리기를 이어 감), 공유 로딩 표시(`src/ui/material-elastic-spinner.ts`의 부품과 주기 둘,
  `index.html`의 사본 여덟과 디자인 시스템 페이지의 사본 하나, `src/ui/playlist-view.ts`의 업로드 줄 위상), 그 스타일(`css/style.css`의 링 마스크와
  부채꼴, 설치 앱의 세션 새로고침 화면 색, `css/playback-actions.css`, `public/editorial-design.css`), `THIRD-PARTY-NOTICES.md` 15번(Material
  Components Web 14, MIT)이다. 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS,
  신호와 중계 프레임 모양, 서비스 워커 코드, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다(응답 헤더는 앱 문서 CSP의 해시 하나만,
  `img-src`의 `data:`는 그대로이고 링 마스크가 그것을 씀). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(2026-11-17 오너 결정으로 9.0.829부터
    버전 끝자리가 App 빌드 번호다. 그 전에 다른 앱 업데이트가 나가면 그다음 번호). 가장 최근 main 위에서 이 열차의 squash `9fb7c8a8`을
    되돌리고, 미리 실행과 CSP 해시가 함께 되돌아간다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수 있었고, 9.0.829(위 항목, 2026-11-17 13:29 KST
    배포)가 그 위로 나갔다. 9.0.829가 설치 앱의 로딩 화면 규칙(`index.html`의 로딩 화면 시트와 주석, `css/style.css`)과 그 시험들(`src/core/__tests__/boot-splash.test.ts`,
    `e2e/boot-splash.test.ts`)을 같은 자리에서 함께 바꿨고, 9.0.831(위 항목, 2026-11-19 03:20 KST 배포), 9.0.832(위 항목, 2026-11-20 배포, squash `8fc3c7b7`, 그 앞에 시험만
    고친 #616 `771af223`), 9.0.833(위 항목, 2026-11-21 배포, squash `884015a0`), 9.0.834(위 항목, 2026-11-21 배포, squash `79342cca`), 9.0.835(위 항목, 2026-11-21 배포, squash
    `fbb96244`), 9.0.836(위 항목, 2026-11-23 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 배포, squash `dc14f512`)이 그 위에 쌓여 9.0.829의 패치도 9.0.837, 9.0.836,
    9.0.835, 9.0.834, 9.0.833, 9.0.832, #616과 9.0.831의 두 squash를 먼저 되돌려야 거꾸로 적용되므로(위 9.0.829 항목), 문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서
    혼자 깨끗하게 거꾸로 적용되지 않고 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831의 두 squash와 9.0.829의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하다(이
    기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831과 9.0.829를 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14249302407, 9.0.52 / v827 `d363de7e`의 App `2d9bd678`, 빌드
    827)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v828을 받은 클라이언트에 낮은
    epoch v827을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App은 옛 미리 실행과 옛 CSP 해시를 같은 Worker에서 함께 내준다. 그 App 버전은 git
    출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.52)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 로딩 화면, 로딩 표시나 설치 앱의 첫 열기를 보지 않는다. 이 릴리스는 성공해 그
    복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 홈 화면에 설치한 아이폰·아이패드 앱을 처음 열 때 iOS가 첫 화면을 띠만큼 짧게 줘도 로고와 로딩
    표시가 처음부터 다 열린 화면의 가운데에 있고, 그 앱의 로딩 화면이 다크 #000000, 라이트 #ffffff에서 시작해 띠가 바탕에 묻히며, 화면이 커질
    때까지(길어도 1.4초) 앱을 덮다가 0.3초 동안 앱 바탕색으로 올라온다. 그 앱의 세션 새로고침 화면도 같은 색으로 끝난다[추론: iOS가 설치 앱의 첫
    열기에 짧은 첫 화면을 주는 순간은 이 작업 컴퓨터에서 재현하지 못함]. Safari, 안드로이드, 컴퓨터, macOS Dock 웹앱의 첫 열기는 전과 같다. 모든 로딩
    표시가 구글 Material 원형 진행 표시의 박자(회전 1.568초, 층 5.332초, 두 반쪽 1.333초)로 돌고, 두 반쪽이 만나는 곳의 단차와 돌기가 없다. 크기,
    굵기, 색은 같다.
- **App 9.0.52 열차: Phase 8 앱 CSS 정리(하드코딩·불필요·중복·억지 구조·명백한 결함)와 그 정리가 찾은 오른쪽에서 왼쪽 언어·띠 경계·대비 고침(2026-11-16 배포 뒤, 9.0.52 / v827, App만):**
  App을 `app`으로 배포했다(Release 43856001203, PR #603 squash `d363de7e`, App `2e265903` → `2d9bd678`, checkpoint artifact 14219898933, 후보 artifact
  14220245304, 커밋 표지 artifact 14220517705). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 앱 CSS
  넷(`css/style.css`, `css/desktop.css`, `css/rtl.css`, `css/playback-actions.css`), `index.html`(숨은 시작 화면 브랜드 상자와 워드마크의 마크업을
  지움), TS 여덟(`src/core/layout-breakpoints.ts`의 띠 상한 문자열 셋이 `.98`로, `src/core/capability.ts`의 보안 확인 겹 인라인 스타일이 스타일시트
  규칙으로, `src/ui/chat.ts`, `src/ui/connect.ts`, `src/ui/playlist-view.ts`, `src/youtube/player.ts`, `src/youtube/search.ts`의 인라인 스타일 쓰기를
  걷거나 CSS와 `hidden`으로, `src/core/platform.ts`의 주석 한 줄), 42개 언어 파일의 번역 키 하나(`setup.brand_tagline_html`), 공개 페이지 파일 아홉과
  `.workshop/translate/translate.css`다. 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler
  설정, CORS, 응답 헤더(앱 문서 CSP의 미리 실행 핀 그대로), 신호와 중계 프레임 모양, 서비스 워커 코드, 글꼴 파일, npm 의존성은 바꾸지 않았다. 이
  항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `d363de7e`를 되돌리고, 지운 번역 키와 마크업이 함께 돌아온다. 이 열차는 다른 App 열차가 그
    위에 쌓이기 전까지 혼자 되돌릴 수 있었고, 9.0.53(위 항목, 2026-11-17 02:08 KST 배포)이 그 위로 나갔다. 9.0.53이
    `src/core/__tests__/boot-splash.test.ts`를 함께 바꿨고, 9.0.829(위 항목, 2026-11-17 13:29 KST 배포)도 그 위에 쌓여 같은 시험 파일과 시험 셋(`e2e/accessibility-contrast.test.ts`,
    `src/core/__tests__/legacy-tv-compatibility.test.ts`, `src/ui/__tests__/toast.test.ts`)을 같은 자리에서 바꿨고, 9.0.831(위 항목, 2026-11-19 03:20 KST 배포)도 그 위에 쌓였으며,
    9.0.832(위 항목, 2026-11-20 배포, squash `8fc3c7b7`)와 그 앞에 시험만 고친 #616 `771af223`도 그 위에 쌓였고, 9.0.833(위 항목, 2026-11-21 배포, squash `884015a0`)도 그 위에 쌓여
    9.0.830이 바꾼 `src/ui/hover-pointer.ts`를 다시 바꿨고, 9.0.834(위 항목, 2026-11-21 배포, squash `79342cca`)도 그 위에 쌓였으며, 9.0.835(위 항목, 2026-11-21 배포, squash
    `fbb96244`)도 그 위에 쌓여 9.0.831이 바꾼 `playwright.webkit.config.ts`의 자리를 다시 바꿨고, 9.0.836(위 항목, 2026-11-23 배포, squash `973c628d`)도 그 위에 쌓여 9.0.835가 바꾼
    그 자리와 9.0.834가 바꾼 스크롤 막대 시험의 자리를 다시 바꿨고, 9.0.837(위 항목, 2026-11-23 배포, squash `dc14f512`)도 그 위에 쌓여 9.0.836이 바꾼 테마 전환의 자리를 다시
    바꿨으므로, 문서와 버전 줄을 뺀 이 열차의 패치는 이제 `dc14f512`에서 혼자 깨끗하게 거꾸로 적용되지 않고 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831의 두
    squash, 9.0.829와 9.0.53의 패치를 그 차례로 먼저 거꾸로 적용하면 깨끗하다(이 기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831, 9.0.829와
    9.0.53을 먼저, 또는 함께 되돌린다. 증분 하나만
    빼는 것도 같은 길이다(보고서 §10). 9.0.855(위 항목, 2026-12-06 19:49 KST 배포, squash `5e5f5f51`)도 이 열차가 바꾼 `src/ui/__tests__/button-label-contract.test.ts`의
    높이 경계 줄을 다시 바꿨으므로, 그 위에서는 9.0.855의 패치를 먼저 거꾸로 적용한다: 이 열차의 패치를 혼자 거꾸로 적용하면 실패하는 파일이 `d62f580c`의 마흔둘에 이
    시험을 더한 마흔셋이고, 9.0.855를 먼저 거꾸로 적용하면 `d62f580c`에서와 같다(9.0.855 기록의 git 대조).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14219898933, 9.0.51 / v826 `f0369f67`의 App `2e265903`, 빌드
    826)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v827을 받은 클라이언트에 낮은
    epoch v826을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App은 자기 마크업, CSS와 번역(지운 키 포함)을 같은 Worker에서 함께 내준다. 그 App
    버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.51)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 화면의 CSS를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 오른쪽에서 왼쪽 언어(아랍어, 페르시아어, 히브리어, 우르두어)에서 건너뛰기 링크가 오른쪽 위에
    있고, 재생 묶음이 거울로 놓이며(다음 아이콘이 재생 위치 막대 끝에서 29px이 아닌 3px 안쪽), 넓은 배치의 설정 열이 왼쪽 끝에서 들어오고, 하위 줄,
    전체 선택, 기기 하위 줄, 트랙 제목, 계정 이름의 여백과 시작 실패 화면의 노치 쪽 여백, 시작 화면 언어 단추의 여백이 거울로 맞는다. 화면 배율이
    100%가 아닐 때 띠 경계 바로 아래 소수 크기의 창(125%에서 1279.2px)이 두 배치를 섞지 않는다. 공개 About의 오른쪽에서 왼쪽 머리줄이 제 안전 영역
    가장자리를 비킨다. 오너 답: 다크 알림 글자가 순백 대신 다른 글자와 같은 #eeeeee, 강제 색에서 시스템 오디오를 공유하는 동안 재생 단추 셋이
    또렷함(재생 위치 막대는 흐린 그대로), YouTube 재생목록 아이콘이 사라질 때 다른 출처 아이콘처럼 82%로 줄어듦, 옛 TV 브라우저에서 보안 확인 겹이
    화면을 덮음, 대비 높이기에서 강조 단추와 데모 트랙 정보 아이콘이 팔레트 파랑이고 밝은 고정 공지가 #6b4100(강제 색은 오늘 색 그대로). 그 밖은
    같다(오른쪽에서 왼쪽 글자로 쓴 트랙 제목의 끝 여백 4px는 어느 언어에서나).
- **App 9.0.51 열차: 세션 새로고침이 연 페이지가 새로고침 화면의 높이를 이어 받아 아이폰·아이패드에서도 로고와 로딩 표시가 제자리(2026-11-16 배포 뒤, 9.0.51 / v826, App만):**
  App을 `app`으로 배포했다(Release 43804988699, PR #601 squash `f0369f67`, App `947a0403` → `2e265903`, checkpoint artifact 14197942017, 후보 artifact
  14196848773, 커밋 표지 artifact 14198540528). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 세션 새로고침
  화면(`src/core/session-reset.ts`)이 보일 때와 떠나기 직전에 자기 상자(창 폭과 `body` 안의 높이, 아무것도 전체 화면이 아닐 때만)를 sessionStorage
  `mxqr-boot-continuity-box`(키는 `src/core/navigation-contract.ts`)에 남기고, `index.html` `<head>`의 한 줄 미리 실행이 그 상자를 읽어 첫 화면이 같은
  폭이고 64px 안에서 다를 때 로딩 화면에 그 높이(`--boot-continued-height`)를 주며, 로딩 화면 스타일이 그 높이를 자기 화면 높이와 그보다 64px 큰 값
  사이로 묶고(2560×1280 이상의 데스크톱 배율 밖에서만), `browser/classic-runtime/bootstrap.ts`가 이어 받기 표시와 함께 상자를 지운다. 앱 문서 CSP
  `script-src`의 미리 실행 해시가 새 핀(`src/core/boot-preflight.ts`, `qJ88pWCj…`)으로 바뀌었다. 와이어, 서버, 버스 사건 이름, 계약 표지, forward
  floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 코드, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지
  않았다(응답 헤더는 앱 문서 CSP의 해시 하나만, 저장 모양은 세션 저장소의 키 하나만). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `f0369f67`을 되돌리고, 미리 실행과 CSP 해시가 함께 되돌아간다. 이 열차는 다른 App 열차가 그
    위에 쌓이기 전까지 혼자 되돌릴 수 있었고, 9.0.52(위 항목, 2026-11-16 20:16 KST 배포)가 그 위로 나갔다. 문서와 버전 줄을 뺀 이 열차의 패치는
    9.0.52의 `d363de7e` 위에서도 깨끗하게 거꾸로 적용됐지만, 9.0.53(위 항목, 2026-11-17 02:08 KST 배포)이 머리 미리 실행(`index.html`,
    `src/core/boot-preflight.ts`의 핀)과 그 시험들(`src/core/__tests__/boot-splash.test.ts`, `e2e/boot-splash.test.ts`)을 함께 바꿨고, 9.0.829(위 항목, 2026-11-17 13:29 KST 배포)도
    그 위에 쌓여 `index.html`의 로딩 화면 시트와 같은 시험들을 바꿨고, 9.0.831(위 항목, 2026-11-19 03:20 KST 배포)도 그 위에 쌓였으며, 9.0.832(위 항목, 2026-11-20 배포, squash
    `8fc3c7b7`)가 그 위에 쌓여 이 열차가 바꾼 `src/core/__tests__/session-reset.test.ts`를 같은 자리에서 바꾸고 그 앞에 시험만 고친 #616 `771af223`과 함께 `e2e/boot-splash.test.ts`도
    바꿨고, 9.0.833(위 항목, 2026-11-21 배포, squash `884015a0`)도 그 위에 쌓여 9.0.830이 바꾼 `src/ui/hover-pointer.ts`를 다시 바꿨고, 9.0.834(위 항목, 2026-11-21 배포, squash
    `79342cca`), 9.0.835(위 항목, 2026-11-21 배포, squash `fbb96244`), 9.0.836(위 항목, 2026-11-23 배포, squash `973c628d`)과 9.0.837(위 항목, 2026-11-23 배포, squash `dc14f512`)도
    그 위에 쌓였으므로 이제 `dc14f512`에서 혼자 깨끗하게 거꾸로 적용되지 않고, 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831의 두 squash, 9.0.829와 9.0.53의 패치를
    그 차례로 먼저 거꾸로 적용하면 깨끗하다(9.0.52는 거치지 않아도 됨, 이 기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831, 9.0.829와 9.0.53을 먼저,
    또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14197942017, 9.0.50 / v825 `cbce861f`의 App `947a0403`, 빌드
    825)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v826을 받은 클라이언트에 낮은
    epoch v825를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App은 옛 미리 실행과 옛 CSP 해시를 같은 Worker에서 함께 내준다. 그 App 버전은 git
    출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.50)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 로딩 화면의 높이나 세션 새로고침을 보지 않는다. 이 릴리스는 성공해 그 복구는
    돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 아이폰·아이패드에서 세션 새로고침(로고 새로고침, 나가기, 업데이트 적용)이 다음 페이지로 넘어갈 때
    로고와 로딩 표시가 위로 갔다 돌아오지 않고 새로고침 화면 자리에 있다[추론: iOS가 짧은 첫 화면을 주는 순간은 이 작업 컴퓨터에서 재현하지 못함]. 그
    밖의 기기와 처음 열기는 전과 같다.
- **App 9.0.50 열차: 로딩 표시를 회전하는 층만으로, 아이폰·아이패드 세션 새로고침 화면에서도 호가 늘었다 줄어듦(2026-11-16 배포 뒤, 9.0.50 / v825, App만):** App을 `app`으로 배포했다(Release 43732082611,
  PR #599 squash `cbce861f`, App `defaf685` → `947a0403`, checkpoint artifact 14168866544, 후보 artifact
  14168825824, 커밋 표지 artifact 14169067160). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: 로딩 표시의 마크업(공유 부품 `src/ui/material-elastic-spinner.ts`, `index.html`의 로딩 화면과 앱 로딩 표시 일곱, 디자인
  시스템 페이지, `src/ui/connect.ts`와 `src/ui/playlist-view.ts`가 만드는 것)과 스타일(`css/style.css`, `index.html`의 로딩 화면 스타일,
  `public/editorial-design.css`): 회전 하나, 호의 가운데를 따르는 틀, 두 반쪽 창 안에서 도는 150도 고리 조각 둘, 12시의 7.2도 덮개, 모두 transform
  애니메이션이고 px 회전 원점. 위상 맞추기 둘(`src/core/session-reset.ts`, `browser/classic-runtime/bootstrap.ts`)이 움직이는 부품 모두를 돈다.
  와이어, 서버, 저장 모양, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 응답 헤더, 신호와 중계 프레임
  모양, 서비스 워커 코드, 머리 미리 실행과 그 CSP 해시, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을
  따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `cbce861f`를 되돌린다. 9.0.51(위 항목)이 그 위에 쌓여 `index.html`의 로딩 화면 스타일과 그
    시험(`src/core/__tests__/boot-splash.test.ts`, `src/core/__tests__/session-reset.test.ts`)을 함께 바꿨으므로, 이 열차의 패치는 이제 혼자 깨끗하게
    거꾸로 적용되지 않는다(이 기록의 git 대조). 9.0.53(위 항목)도 그 위에 쌓여 공유 로딩 표시 부품(`src/ui/material-elastic-spinner.ts`),
    `src/ui/playlist-view.ts`와 그 시험들을 바꿨고, 9.0.829(위 항목)도 그 위에 쌓여 `css/style.css`, `index.html`의 로딩 화면 시트와
    `src/core/__tests__/boot-splash.test.ts`를 바꿨고 9.0.831(위 항목)도 그 위에 쌓였으며, 9.0.832(위 항목, squash `8fc3c7b7`)와 그 앞에 시험만 고친 #616 `771af223`도 그 위에
    쌓였고, 9.0.833(위 항목, squash `884015a0`), 9.0.834(위 항목, squash `79342cca`)와 9.0.835(위 항목, squash `fbb96244`)도 그 위에 쌓였으며, 9.0.836(위 항목, squash
    `973c628d`)도 그 위에 쌓여 이 열차가 바꾼 `src/ui/__tests__/connect-i18n.test.ts`의 import 자리를 다시 바꿨고, 9.0.837(위 항목, squash `dc14f512`)도 그 위에 쌓였으므로, 9.0.51과
    9.0.53의 패치와 함께 거꾸로 적용해도 `dc14f512`에서 깨끗하지 않고 9.0.829, 그 앞 9.0.831의 두 squash와 그 앞 #616, 9.0.832, 9.0.833, 9.0.834, 9.0.835, 9.0.836과 9.0.837까지
    넣으면 깨끗하다(9.0.837부터 새것 차례로, 9.0.52는 거치지 않아도 됨, 이 기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831, 9.0.829, 9.0.53과
    9.0.51을 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14168866544, 9.0.49 / v824 `1b1b672e`의 App
    `defaf685`, 빌드 824)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v825를
    받은 클라이언트에 낮은 epoch v824를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.49)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 로딩 표시의 그림이나 세션 새로고침을 보지 않는다. 이 릴리스는
    성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 로딩 표시는 같은 모양과 움직임이고, 아이폰·아이패드의 세션 새로고침 화면에서 호가 한 길이로
    굳지 않고 다음 페이지가 그려질 때까지 계속 늘었다 줄어든다. 페이지가 바쁠 때도 호가 멈추지 않는다.
- **App 9.0.49 열차: 세션 새로고침 화면이 다 나타난 뒤 떠나고, 다시 불러온 페이지는 첫 프레임부터 저장된 테마와 자리 잡은 로딩 화면(2026-11-15 배포 뒤, 9.0.49 / v824, App만):** App을 `app`으로 배포했다(Release 43691535297,
  PR #597 squash `1b1b672e`, App `2725ae79` → `defaf685`, checkpoint artifact 14153011349, 후보 artifact
  14152084105, 커밋 표지 artifact 14152158456). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `index.html` `<head>`의 한 줄 인라인 미리 실행(`<script data-boot-preflight>`, 저장된 테마와 세션 새로고침의 이어
  받기 표시를 첫 그림 전에 적용)과 로딩 화면 스타일의 `html[data-boot-continued]` 규칙, 앱 문서 CSP `script-src`에 그 스크립트의 sha256 하나
  (`cloudflare/app-worker.ts`, 핀은 `src/core/boot-preflight.ts`, `'unsafe-inline'` 없음), `browser/classic-runtime/bootstrap.ts`(미리 실행의 표시를
  따름), `src/core/session-reset.ts`(덮개의 0.2초 나타나기가 그 전환의 시계로 끝난 뒤 떠남), `src/core/navigation-contract.ts`의 주석, 언어별
  빌드(`scripts/localized-html-lib.mts`, `scripts/materialize-localized-html.mts`: 미리 실행 몸통이 핀과 다른 앱 문서를 쓰지 않음)다. 와이어, 서버,
  저장 모양, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커
  코드, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다(응답 헤더는 앱 문서 CSP의 해시 하나만). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `1b1b672e`를 되돌리고, 미리 실행과 CSP 해시가 함께 되돌아간다. 9.0.50(위 항목)이 그 위에 쌓여
    `index.html`의 이어 받기 로딩 표시 규칙, `browser/classic-runtime/bootstrap.ts`의 위상 맞추기, 그 시험들을 함께 바꿨으므로, 이 열차의 패치는 이제
    혼자 깨끗하게 거꾸로 적용되지 않는다(이 기록의 git 대조). 9.0.53(위 항목)도 그 위에 쌓여 머리 미리 실행과 그 시험들을 바꿨고, 9.0.829(위 항목)도 그 위에 쌓여 `index.html`의 로딩 화면 시트와
    같은 시험들(`src/core/__tests__/boot-splash.test.ts`, `e2e/boot-splash.test.ts`)을 바꿨고 9.0.831(위 항목)도 그 위에 쌓였으며, 9.0.832(위 항목, squash `8fc3c7b7`)가 그 위에 쌓여
    이 열차가 바꾼 `src/core/session-reset.ts`와 `src/core/__tests__/navigation-contract.test.ts`를 같은 자리에서 바꾸고 그 앞에 시험만 고친 #616 `771af223`과 함께
    `e2e/boot-splash.test.ts`도 바꿨고, 9.0.833(위 항목, squash `884015a0`), 9.0.834(위 항목, squash `79342cca`), 9.0.835(위 항목, squash `fbb96244`), 9.0.836(위 항목, squash
    `973c628d`)과 9.0.837(위 항목, squash `dc14f512`)도 그 위에 쌓였으므로, 9.0.53, 9.0.51과 9.0.50의 패치와 함께 거꾸로 적용해도 `dc14f512`에서 깨끗하지 않고 9.0.829, 그 앞
    9.0.831의 두 squash와 그 앞 #616, 9.0.832, 9.0.833, 9.0.834, 9.0.835, 9.0.836과 9.0.837까지 넣으면 깨끗하다(9.0.837부터 새것 차례로, 9.0.52는 거치지 않아도 됨, 이 기록의 git
    대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831, 9.0.829, 9.0.53, 9.0.51과 9.0.50을 먼저, 또는 함께 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14153011349, 9.0.48 / v823 `3b75753e`의 App
    `2725ae79`, 빌드 823)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v824를
    받은 클라이언트에 낮은 epoch v823을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 되돌린 App은 미리 실행이 없는 문서와 해시 없는
    CSP를 함께 내고, 서비스 워커에 캐시된 v824 셸은 해시가 든 제 CSP 헤더를 지녀 어느 쪽도 스크립트를 막지 않는다. 그 App 버전은 git 출처가
    없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.48)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 세션 새로고침이나 다시 불러온 페이지의 첫 프레임을 보지 않는다.
    이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 세션 새로고침(새로고침, 나가기, 업데이트 적용, 다른 탭에서 연 PRO 방)에서 로고와 로딩 표시
    화면이 0.2초 동안 끝까지 나타난 뒤 페이지가 바뀌고(그만큼 앱 화면이 약 0.2초 늦게 나옴), 다시 불러온 페이지는 첫 프레임부터 앱 테마 색
    위에 로고와 로딩 표시가 같은 자리에 있다. 앱을 열 때 로딩 화면이 처음부터 저장된 테마 색이다.
- **App 9.0.48 열차: 로딩 화면(페이지 파일만으로 그리기, 가운데서 로고를 그린 뒤 로딩 표시와 함께 올라가기), 시작 화면은 인사부터, 세션 새로고침 화면 통합, 로고의 Q 꼬리(2026-11-15 배포 뒤, 9.0.48 / v823, App만):** App을 `app`으로 배포했다(Release 43665977505,
  PR #594 squash `3b75753e`, App `7e7ef536` → `2725ae79`, checkpoint artifact 14142242845, 후보 artifact
  14141563472, 커밋 표지 artifact 14142063788). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `index.html`의 로딩 화면(`<head>`의 인라인 `<style data-boot-splash>`와 `<body>` 맨 앞의 `.boot-splash`)과 시작
  순서(시작 스크립트, async `wordmark-anim.js`, 앱 CSS, 빌드 자리가 로딩 화면 뒤), `vite.config.ts`의 빌드 시 배치,
  `browser/classic-runtime/wordmark-anim.ts`(로딩 화면의 그리기와 올라가기), `browser/classic-runtime/bootstrap.ts`(세션 새로고침 뒤의 이어
  받기), `src/ui/setup.ts`와 `src/ui/setup-shared.ts`(시작 화면은 인사부터), `src/core/session-reset.ts`와 `src/core/navigation-contract.ts`(세션
  새로고침 화면과 이어 받기 표시 키), `css/style.css`의 세션 새로고침 화면 규칙, `public/noscript.css`, 앱 로고 다섯의 `overflow="visible"`,
  디자인 시스템의 로고 미리보기와 README, UI 키트다. 와이어, 서버, 저장 모양, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀,
  바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 코드, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다(탭마다의
  sessionStorage 이어 받기 표시 하나가 새로 생김). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `3b75753e`를 되돌린다. 9.0.49(위 항목)가 그 위에 쌓여 `index.html`,
    `src/core/session-reset.ts`, 그 시험들을 함께 바꿨으므로, 이 열차의 패치는 이제 혼자 깨끗하게 거꾸로 적용되지 않는다(이 기록의 git 대조).
    9.0.52(위 항목)도 그 위에 쌓여 숨은 시작 화면 워드마크와 브랜드 상자의 마크업, 그 시험들을 지우고 고쳤고, 9.0.53(위 항목)도 그 위에 쌓여 머리 미리
    실행, 로딩 화면 스타일과 그 시험들을 바꿨고, 9.0.829(위 항목)도 그 위에 쌓여 로딩 화면 시트와 그 시험들을 바꿨고, 9.0.831(위 항목)도 그 위에 쌓였으며, 9.0.832(위 항목,
    squash `8fc3c7b7`)와 그 앞에 시험만 고친 #616 `771af223`도 그 위에 쌓였고, 9.0.833(위 항목, squash `884015a0`), 9.0.834(위 항목, squash `79342cca`), 9.0.835(위 항목, squash
    `fbb96244`), 9.0.836(위 항목, squash `973c628d`)과 9.0.837(위 항목, squash `dc14f512`)도 그 위에 쌓였으므로, 9.0.49 ~ 9.0.53의 패치와 함께 거꾸로 적용해도 `dc14f512`에서
    깨끗하지 않고 9.0.829, 그 앞 9.0.831의 두 squash와 그 앞 #616, 9.0.832, 9.0.833, 9.0.834, 9.0.835, 9.0.836과 9.0.837까지 넣으면 깨끗하다(9.0.837부터 새것 차례로, 9.0.48 바로
    뒤에 시험만 고친 #595 `8d4fec08`의 패치도 함께 넣음, 이 기록의 git 대조). 9.0.837, 9.0.836, 9.0.835, 9.0.834, 9.0.833, 9.0.832, #616, 9.0.831, 9.0.829, 9.0.53, 9.0.52, 9.0.51,
    9.0.50과 9.0.49를 먼저, 또는 함께 되돌린다. 연출(보고서 §3B)과 세션 새로고침 화면(§3C)이 로딩 화면(§3)의 마크업 위에 있어 보통은 squash 전체를 함께 되돌린다(로딩 화면의
    되돌리기 메모는 보고서 §3.6).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14142242845, 9.0.47 / v822 `4abbf312`의 App
    `7e7ef536`, 빌드 822)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v823을
    받은 클라이언트에 낮은 epoch v822를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.47)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 로딩 화면, 시작 화면, 세션 새로고침 화면을 보지 않는다. 이
    릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 앱을 처음 열 때 빈 화면 대신 로고가 가운데에 나타나고(그리기 런타임이 먼저 오면 그려지고,
    늦으면 로고 전체가 나타남), 앱이 오래 걸리면 로고가 올라가며 그 아래 로딩 표시가 돈다. 시작 화면은 로고 없이 인사와 언어 버튼부터 보인다.
    새로고침, 나가기, 다른 탭에서 연 PRO 방의 화면은 글자 없이 같은 로고와 로딩 표시이고(글자는 화면 낭독기에만), 다시 불러온 페이지가 그
    자리에서 이어 받는다. 로고의 Q 꼬리가 잘리지 않는다.
- **App 9.0.47 열차: 느린 공개 페이지가 앱 첫 화면으로 바뀌지 않게, 휴대폰에서도 디자인 시스템의 컴포넌트가 보이게(2026-11-14 배포 뒤, 9.0.47 / v822, App만):** App을 `app`으로 배포했다(Release 43554252266,
  PR #592 squash `4abbf312`, App `1f40c6de` → `7e7ef536`, checkpoint artifact 14098000139, 후보 artifact
  14097650658, 커밋 표지 artifact 14098055076). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `browser/service-worker.ts`에서 앱 문서(루트, 여섯 자리 방, 언어별 앱 주소, 로그인 완료)만 3초 한도와 설치된 앱 화면을
  쓰고 나머지 페이지는 한도 없이 네트워크를 기다려 실패할 때만 자기 사본을 보여 주는 탐색 처리, 서비스 워커가 캐시에 넣을 자기 사본만 기존 한도
  안에서 읽는 처리, 캐시에 없는 안정 경로 자산을 끊지 않고 페이지에 넘기는 처리, 그리고 `browser/classic-runtime/editorial-pages.ts`에서 공개
  페이지 구역의 나타남 기준(IntersectionObserver `threshold` 0)이다. 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새
  바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 앱 화면의 CSS, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다.
  이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `4abbf312`를 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수
    있었고, 9.0.48(위 항목, 2026-11-15 11:05 KST 배포)이 그 위로 나갔다. 9.0.48은 9.0.47이 바꾼 파일(`browser/service-worker.ts`, `browser/classic-runtime/editorial-pages.ts`, 디자인 시스템 E2E 명세, 서비스 워커 캐시 단위 시험)을 건드리지 않았다: 9.0.47의 squash에서 문서와 버전만 바뀐 파일을 뺀 패치는 9.0.48 위에서도 거꾸로 깨끗이 적용된다(이 기록의 `git apply -R --check`). 변경 하나만 빼려면 공개 페이지의 탐색은 고침 `29a43e64`와 `5aac95a3`(함께)과 그 시험 행을, 나타남은 고침 `ebe08ab0`과 새 E2E 행을
    되돌린다(보고서 §3.6, §4.6).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 14098000139, 9.0.46 / v821 `74d46d9e`의 App
    `1f40c6de`, 빌드 821)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v822를
    받은 클라이언트에 낮은 epoch v821을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.46)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 서비스 워커의 탐색 처리와 공개 페이지의 나타남을 보지 않는다. 이
    릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 소개, 관리자, 디자인 시스템 같은 공개 페이지가 늦게 열려도 앱 첫 화면으로 바뀌지 않고 그
    페이지가 열린다(연결이 끊기면 전에 연 사본이나 오프라인 응답). 휴대폰에서 디자인 시스템의 컴포넌트 구역이 나타나고, 공개 페이지의 구역이 조금
    일찍 나타난다. 그 밖의 화면은 그대로다.
- **App 9.0.46 열차: 가로 배치의 모든 화면을 화면 아래 끝까지, 오른쪽에서 왼쪽 언어의 다섯 곳(2026-11-12 배포 뒤, 9.0.46 / v821, App만):** App을 `app`으로 배포했다(Release 43162776905,
  PR #590 squash `74d46d9e`, App `1d5b0a8b` → `1f40c6de`, checkpoint artifact 13919305566, 후보 artifact
  13917519297, 커밋 표지 artifact 13919220951). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `css/style.css`의 사이드바 배치 블록에서 본문의 높이와 끝 여백과 아래 scroll padding, 플레이리스트 탭과 그 목록 영역의
  끝 여백과 scroll padding, 현재 트랙 버튼의 자리, `css/desktop.css`에서 넓은 배치의 재생·설정 칸(아래 안전 영역을 칸에서 그 스크롤 영역으로
  옮김), 오른쪽에서 왼쪽 언어의 규칙(플레이리스트 제목 버튼의 여백, 방 암호와 관리자 권한 스위치 손잡이의 자리와 움직임, 데모 화면의 여백·패널·단계
  단추 줄·스크롤 막대, 시작 화면 브랜드 칸의 정렬), `src/ui/setup-shared.ts`에서 시작 화면 캐러셀의 방향 처리(트랙과 손가락 쓸기의 방향, 방향이
  바뀌면 움직임 없이 다시 놓음)다. 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler
  설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을
  따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `74d46d9e`를 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수
    있었고, 9.0.47(위 항목, 2026-11-14 13:00 KST 배포)이 그 위로 나갔다. 9.0.47은 9.0.46이 바꾼 파일(CSS 둘, `src/ui/setup-shared.ts`, 두 안전 영역 명세와 새 오른쪽에서 왼쪽 명세, 단위 시험)을 건드리지 않았다: 9.0.46의 squash에서 문서와 버전만 바뀐 파일을 뺀 패치는 9.0.47 위에서도 거꾸로 깨끗이 적용된다(이 기록의 `git apply -R --check`). 변경 하나만 빼려면 아래 끝은 고침 `ef3805fb`의 CSS와 두 안전 영역 명세의 바뀐 기대를(9.0.45의 동작으로 돌아감), 오른쪽에서 왼쪽은 고침
    `634ec0a2`와 새 명세·단위 시험 행을 되돌린다(보고서 §3.6, §4.6).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13919305566, 9.0.45 / v820 `c4675c51`의 App
    `1d5b0a8b`, 빌드 820)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v821을
    받은 클라이언트에 낮은 epoch v820을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.45)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 화면 배치를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지
    않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 홈 화면에 설치한 iPad와 홈 표시줄이 있는 가로 휴대폰의 가로 배치(폭 720px 이상)에서 모든 탭이
    화면 아래 끝까지 그려지고, 끝까지 스크롤한 내용과 아래에 놓인 조작은 전처럼 홈 표시줄 위에 있다. 오른쪽에서 왼쪽 언어에서 시작 화면의 소개
    그림이 모든 장에서 보이고, 브랜드 칸의 글, 플레이리스트 제목 버튼, 스위치 손잡이, 데모 화면이 거울로 놓인다. 그 밖의 화면은 그대로다.
- **App 9.0.45 열차: 재생 화면 위에 뜨는 미디어 화면을 화면 아래 끝까지, 오른쪽에서 왼쪽 언어의 미디어 화면과 채팅 창 자리(2026-11-12 배포 뒤, 9.0.45 / v820, App만):** App을 `app`으로 배포했다(Release 43128370307,
  PR #588 squash `c4675c51`, App `2af24151` → `1d5b0a8b`, checkpoint artifact 13902869847, 후보 artifact
  13903129900, 커밋 표지 artifact 13904561478). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `css/style.css`의 사이드바 배치 블록에서 미디어 고르기 화면과 YouTube 입력 화면의 규칙(화면 아래 끝까지, 끝 여백을
  아래 안전 영역만큼, `right: auto`), 채팅 창의 규칙(`right: auto`), 미디어 고르기 화면 닫기 버튼 줄의 여백(글 쓰는 방향을 따름)이다.
  TypeScript 런타임, 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS,
  신호와 중계 프레임 모양, 서비스 워커 원본, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `c4675c51`을 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수
    있었고, 9.0.46(위 항목, 2026-11-12 14:40 KST 배포)이 그 위로 나갔다. 9.0.46은 두 안전 영역 명세에서 9.0.45가 더한 행 바로 뒤와 그 둘레에 자기 행과 기대를 더했다: 9.0.45의 squash에서 문서와 버전만 바뀐 여섯 파일을 뺀 패치(세 파일)는 9.0.46 위에서 거꾸로 적용되지 않는다(`e2e/safe-area-layout.test.ts`와 `e2e/safe-area-runtime.test.ts`에서 멈춤, 9.0.46의 기록의 `git apply -R --check`). `css/style.css`의 9.0.45 규칙은 글자로는 혼자 되돌려지지만, 그것만 빼면 모든 탭이 화면 아래 끝까지 그려지는 9.0.46에서 미디어 화면만 홈 표시줄 위에서 끝나 그 아래 띠에 뒤쪽 화면이 다시 비치고, 두 명세에 남은 9.0.45의 행이 실패한다. 그래서 9.0.45의 고침은 이제 9.0.46의 변경과 함께 앞으로만 되돌린다. 고침 하나만 빼려면 미디어 화면의 아래 끝은 세 선언과 두 명세의 그 기대를, 오른쪽에서 왼쪽 자리는 `right: auto` 두 줄과 닫기 버튼 줄의
    여백과 두 명세의 그 기대를 되돌린다(보고서 §3.6, §4.6).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13902869847, 9.0.44 / v819 `3dd9d05d`의 App
    `2af24151`, 빌드 819)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v820을
    받은 클라이언트에 낮은 epoch v819를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.44)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 화면 배치를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지
    않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 홈 화면에 설치한 iPad와 홈 표시줄이 있는 가로 휴대폰에서 미디어 고르기 화면과 YouTube 입력
    화면이 화면 아래 끝까지 덮어 그 밑으로 재생 화면의 버튼이 비치지 않는다. 오른쪽에서 왼쪽 언어의 사이드바 배치에서 그 두 화면과 채팅 창이
    본문 자리에 놓이고 미디어 고르기 화면의 닫기 버튼이 선택지와 같은 들여쓰기에 놓인다. 그 밖의 화면은 그대로다.
- **App 9.0.44 열차: 사이드바 배치의 재생 화면을 화면 아래 끝까지, 소리 복구 주인 파일의 이름 맞추기(2026-11-11 배포 뒤, 9.0.44 / v819, App만):** App을 `app`으로 배포했다(Release 43007375910,
  PR #586 squash `3dd9d05d`, App `ce3d671f` → `2af24151`, checkpoint artifact 13848343170, 후보 artifact
  13848187379, 커밋 표지 artifact 13849237354). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: `css/style.css`의 사이드바 배치 블록에 재생 화면 본문의 규칙 하나(본문을 화면 아래 끝까지, 끝 여백을 아래 안전
  영역만큼 더)와, 소리 복구 주인 파일과 그 이웃 다섯 파일의 이름(`src/audio/context-recovery.ts`, `src/audio/output-health.ts`, `src/app.ts`,
  `src/player/transport.ts`, `src/player/media-session.ts`, `src/types/index.ts`)이다. 와이어, 서버, 저장 모양과 키, 버스 사건 이름, 계약
  표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, 글꼴 파일, 42개 언어의 문구,
  npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `3dd9d05d`를 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수
    있었고, 9.0.45(위 항목, 2026-11-12 09:38 KST 배포)가 그 위로 나갔다. 9.0.45는 9.0.44가 화면 아래 끝까지 늘린 재생 화면 위에 미디어 화면 둘을 같은 아래 끝까지 맞췄고, 9.0.44가 fixture 명세에 더한 재생 화면 행 바로 뒤에 자기 행을 더했다: 9.0.44의 squash에서 문서와 버전만 바뀐 여섯 파일을 뺀 패치(20 파일)는 9.0.45 위에서 거꾸로 적용되지 않는다(`e2e/safe-area-layout.test.ts`에서 멈춤, 9.0.45의 기록의 `git apply -R --check`). `css/style.css`의 재생 화면 규칙은 글자로는 혼자 되돌려지지만, 그것만 빼면 재생 화면의 아래 끝이 화면 아래 끝이기를 기대하는 9.0.45의 실제 방 행이 실패한다. 그래서 재생 화면의 규칙은 이제 9.0.45의 미디어 화면 고침과 함께 앞으로만 되돌린다. 증분 하나만 빼려면 재생 화면은 그 규칙 하나와 두 명세의 기대를, 이름 맞추기는 세 커밋의 변경을 되돌린다(보고서 §3.6, §4).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13848343170, 9.0.43 / v818 `3b8ec6e3`의 App
    `ce3d671f`, 빌드 818)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v819를
    받은 클라이언트에 낮은 epoch v818을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로
    검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.43)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를
    더하지 않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 화면 배치와 소리 복구를 보지 않는다. 이 릴리스는 성공해 그 복구는
    돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 홈 화면에 설치한 iPad와 홈 표시줄이 있는 가로 휴대폰에서 재생 화면이 홈 표시줄 위에서
    끝나지 않고 화면 아래 끝까지 보이고, 1024x768 iPad 가로에서는 맨 아래 버튼 줄이 스크롤 없이 다 보인다(아래쪽이 홈 표시줄 자리와 겹침). 그
    밖의 화면과 소리 복구의 동작은 그대로다.
- **App 9.0.43 열차: PWA 안전 영역 일관화(2026-11-11 배포 뒤, 9.0.43 / v818, App만):** App을 `app`으로 배포했다(Release 42971061565,
  PR #583 squash `3b8ec6e3`, App `45dade96` → `ce3d671f`, checkpoint artifact 13833173702, 후보 artifact 13832412819, 커밋 표지 artifact
  13832459249, 배포 기록 artifact 13832883460). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 화면 배치의
  CSS(`css/style.css`, `css/desktop.css`, `css/rtl.css`), `index.html`의 헤더 안 경계 한 겹, `src/ui/chat.ts`의 채팅 서랍 끌기 좌표 한 줄이다(헤더의
  로고·로딩 문구·계정 버튼을 한 안전 경계 안에 두고, 사이드바 배치의 본문·사이드바·미디어 화면, 시작 화면, 대화상자, 넓은 배치의 아래 여백, 전체
  화면 영상의 버튼에 같은 안전 영역 기준을 쓰며, 탭 영역의 자리를 바탕 규칙이 잡아 사이드바 배치의 다섯 탭이 모두 고정 배치가 됨). 와이어, 서버,
  저장 모양과 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커
  원본, 글꼴 파일, 42개 언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `3b8ec6e3`을 되돌린다. 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수
    있었고, 9.0.44(위 항목, 2026-11-11 19:55 KST 배포)가 그 위로 나갔다. 9.0.44는 9.0.43이 고친 `css/style.css`의 사이드바 배치 블록에 규칙 하나를 더하고 9.0.43이 더한 두 안전 영역 명세를 고쳐 그 위에 쌓였다: 9.0.43의 squash에서 문서와 버전만 바뀐 다섯 파일을 뺀 패치는 9.0.44 위에서 거꾸로 적용되지 않는다(`css/style.css`, 두 명세, `index.html`의 cache 키 줄에서 멈춤, 9.0.44의 기록의 `git apply -R --check`). 그래서 이 열차는 이제 9.0.44의 재생 화면 규칙과 함께 앞으로만 되돌린다. 아래 9.0.42 항목의 열차와는 다른 파일을 바꿨다: 9.0.42의 squash에서 문서와 버전 거울 여섯 파일을 뺀 패치는 이 열차 위에서도 깨끗하게
    거꾸로 적용된다(이 기록의 `git apply -R --check`).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13833173702, 9.0.42 / v815 `808d0d9d`의 App `45dade96`, 빌드
    815)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v818을 받은 클라이언트에 낮은
    epoch v815를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.42)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 화면 배치를 보지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 안전 영역이 없는 기기의 왼쪽에서 오른쪽 화면은 그대로다. 홈 화면에 설치한 iPad·iPhone과 노치가
    있는 가로 휴대폰에서는 로고·영상·로딩 문구·버튼이 상태 표시줄, 홈 표시줄, 노치 밖에 놓이고, 사이드바 배치의 본문이 홈 표시줄 위에서 끝난다.
    끝까지 올린 채팅을 더 위로 당겨도 머리 부분이 움직이지 않는다. 오른쪽에서 왼쪽 언어의 사이드바 배치에서 플레이리스트·연결·도움말·설정 탭이
    사이드바 밑에 깔리던 것이 사라진다.
- **App 9.0.42 열차: 소리 복구의 명백한 결함 고치기(2026-11-11 배포 뒤, 9.0.42 / v815, App만):** App을 `app`으로 배포했다(Release 42948976516,
  PR #581 squash `808d0d9d`, App `a89ade21` → `45dade96`, checkpoint artifact 13824511180, 후보 artifact 13823208914, 커밋 표지 artifact
  13823802498, 배포 원본 artifact 13823842389). PRO room은 R4의 `e7657f88`이고, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 주인 파일
  `src/audio/context-recovery.ts`의 의도 증분 넷(시계 멈춤 시도의 탭 뒤 창 한 번 더, 복원 탭이 기다리던 파일이 아닌 시도를 먼저 거둠, 이미 세워진
  시도에 알림을 다시 내지 않음, 일반 갈래의 늦은 재개를 5초까지 기다려 한 번 맞춤)과 시간 집의 주석 하나다. 와이어, 서버, 저장 모양과 키, 버스 사건
  이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, CSS, 문구, npm 의존성은
  바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `808d0d9d`를 되돌리거나, 증분 하나만 그 커밋들의 변경을 되돌린다(보고서 §3.6, §4.5, §5.4,
    §8.4.6, 모두 머지 전 머리에서 충돌 없이 됨). 이 열차는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수 있었고, 9.0.43(위 항목, 2026-11-11 15:16 KST 배포)이 그 위로 나갔다. 9.0.43은
    다른 파일을 바꿔, 이 열차의 squash에서 문서와 버전 거울 여섯 파일을 뺀 패치는 9.0.43 위에서도 깨끗하게 거꾸로 적용된다(9.0.43의 기록의 `git apply
    -R --check`). 이 열차가 7C와 같은 주인
    파일을 고쳐 그 위에 쌓였으므로 아래 9.0.41 항목의 7C는 이제 이 열차와 함께 앞으로만 되돌린다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13824511180, 9.0.41 / v814 `91f6bb0c`의 App `a89ade21`, 빌드
    814)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v815를 받은 클라이언트에 낮은
    epoch v814를 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목대로 명시적으로 검토한 CLI 되돌리기로만 하고,
    급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계가 실패하면 checkpoint의 App(9.0.41)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지
    않아 그 되돌림을 막지 않는다. `app`의 배포 뒤 smoke는 HTTP만 보고 오디오 복구를 지나지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다.
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. Chromium에서 돌아올 때 복구 창이 잠깐 닫혔다 다시 뜨던 것이 한 번만 뜬다. 드문 경우 셋이 바뀐다:
    아이폰에서 시계가 멈춘 채 복구 창을 누르면 같은 창이 한 번 더 뜨고, YouTube 복구를 기다리는 사이 로컬 파일로 바꾼 뒤의 복원은 늘 방에 다시
    맞추며, 복구 창을 누른 뒤 오디오가 1초보다 늦게(5초 안) 켜지면 방에 한 번 다시 맞춘다.
- **App 9.0.41 열차: Phase 7 7C, AudioContext 복구를 주인 하나 뒤로, 파일로 바뀐 방의 복원 탭 하나(2026-11-11 배포 뒤, 9.0.41 / v814, App만):** App을 `app`으로 배포했다(Release 42852117870,
  PR #579 squash `91f6bb0c`, App `e61f7de9` → `a89ade21`, checkpoint artifact 13780298445, 후보 artifact 13779533779, 커밋 표지 artifact
  13779909909, 배포 원본 artifact 13780219494). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 공용 AudioContext의 복구
  프로토콜을 주인 하나(`src/audio/context-recovery.ts`) 뒤로 옮긴 중립 증분 다섯(7C-1 ~ 7C-5: 복구 창과 잠금 화면 PLAY의 제스처 복구, 복구 창의 탭과
  기다림, 파일 PLAY의 전경 시계 확인, 재생 요청 재시작·정지 장부·분배기·회복 재개, 두 복구 범위의 시도 형 하나. 사용자가 보거나 듣는 것 그대로)과
  하나뿐인 의도한 변경 7C-K8(YouTube 복구를 기다리는 사이 방이 로컬 파일로 바뀐 뒤 복구 창 버튼 한 번이 이미 있는 로컬 재합류 하나로 방에도 다시
  맞춤)이다. 와이어, 서버, IndexedDB·localStorage·sessionStorage 모양, 저장 키, 버스 사건 이름, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩,
  Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, CSS, 글꼴 파일, 시스템 오디오 파일, YouTube 코드, PRO 코드, 42개 언어의 문구,
  npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의 squash `91f6bb0c`를 되돌리거나, 7C-K8만 그 다섯 커밋의 변경을 되돌린다(보고서 §4.7: 부딪치는 두
    곳을 RO-37 id 없는 부모의 글로 풀고 7C-7이 7C-K8을 인용한 줄을 손으로 고침). 7C는 다른 App 열차가 그 위에 쌓이기 전까지 혼자 되돌릴 수 있었고, 9.0.42(위 9.0.42 절)가 같은 주인 파일을 고쳐 그 위에 쌓였으므로(2026-11-11 11:55
    KST 배포) 이제 9.0.42의 변경과 함께 앞으로만 되돌린다. 이
    열차의 머지(2026-11-11 01:00 KST)로 아래 9.0.40 항목의 열차를 squash 하나로 혼자 되돌리는 창은 닫혔고(그 squash에서 문서와 버전 거울 여섯 파일을 뺀
    패치는 이 열차 위에서도 깨끗하게 거꾸로 적용됨, 9.0.41의 기록의 `git apply -R --check`), 아래 9.0.39 항목의 7B는 이 열차와 함께 앞으로만
    되돌린다(7C가 7B의 장부, 분배기, 회복 재개를 옮김).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13780298445, 9.0.40 / v813 `b44cbbfb`의 App `e61f7de9`, 빌드
    813)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v814를 받은 클라이언트에 낮은
    epoch v813을 돌려주고 이 열차 전체를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙',
    결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는
    `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI
    rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.40 ~
    9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이 열차도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a failed release'가
    checkpoint의 App(9.0.40)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다. 다만 `app`의 배포 뒤
    smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 오디오 복구를 지나지 않으므로 그 결함은 커밋 표지를 지나고 이
    복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당의 공개 읽기만
    했고 브라우저와 기기 확인은 아직 아무것도 하지 않았다(§2 9.0.41 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.41도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c` 아래로 손으로 되돌리지
    않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24 `dd820d37`이다(이 릴리스 checkpoint의
    9.0.40은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 드문 경우 하나만 바뀐다: YouTube 복구를 기다리는 사이 방이 로컬 파일로 바뀐 뒤 복구 창 버튼을 한
    번 누르면, 이제 소리가 깨면서 방 위치에도 다시 맞춘다(전에는 소리만 깸. 시계가 멈춰 있으면 같은 창이 한 번 더 뜸). 그 밖의 화면, 글자, 보통의 재생과
    소리, 복구는 그대로다. 서버로 보내는 것과 기기에 남기는 것은 바뀌지 않는다(그 장면의 재합류 요청 하나는 이미 있는 요청). 배포 때 열린 9.0.40 이하
    탭은 업데이트를 적용할 때까지 옛 복구 코드다. 머지 뒤 Full E2E의 첫 시도에서 드러난 물려받은 결함(복구 창 버튼을 누른 뒤의 재개가 늦으면 재합류 없이
    소리만 남)은 이 열차가 만든 것이 아니고 §2 9.0.41 절의 열린 항목이 잇는다.
    [보고서의 되돌리기](../design/phase7-7c-audio-recovery-owner-2026-11-10.md#11-되돌리기),
    [혼합 버전](../design/phase7-7c-audio-recovery-owner-2026-11-10.md#10-혼합-버전),
    [사용자가 알아챌 변화](../design/phase7-7c-audio-recovery-owner-2026-11-10.md#133-사용자가-알아챌-변화),
    [QA 라운드](../design/phase7-7c-audio-recovery-owner-2026-11-10.md#15-qa-라운드)
- **App 9.0.40 열차: 공개 페이지의 한국어 자간 0, 데모 단계 라벨의 크기와 굵기 이어 바꾸기(2026-11-06 배포 뒤, 9.0.40 / v813, App만):** App을 `app`으로 배포했다(Release 42170829938,
  PR #576 squash `b44cbbfb`, App `4cf5e560` → `e61f7de9`, checkpoint artifact 13480649065, 후보 artifact 13480344322, 커밋 표지 artifact
  13480739006, 배포 원본 artifact 13480654287). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 공개 페이지에서 한글이 든 글자의
  자간 0(공개 시트 셋 `public/editorial-base.css`, `public/editorial-about.css`, `public/events/event.css`의 `:lang(ko)` 규칙과 늘 한국어인 이벤트
  페이지의 공유 제목 규칙. 한글 없는 글자와 다른 언어는 그대로)과 데모 둘러보기 아래 단계 라벨이 열리고 접히는 동안 점 번호의 크기·굵기·줄 상자와
  알약의 것 사이를 이어 바꾸는 CSS 전환(`css/style.css`)이다. 와이어, 서버, IndexedDB·localStorage·sessionStorage 모양, 저장 키, 버스 사건, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, `src/`의 런타임 파일, 글꼴 파일, 42개
  언어의 문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(7C 열차가 9.0.41 / v814로 2026-11-11 01:14 KST에 먼저 나갔고(위 항목), 그 전에 다른 앱 업데이트가 나가면
    그다음 번호). 가장 최근 main 위에서 이 열차의
    변경을 되돌리거나(squash `b44cbbfb` 하나로 혼자 되돌리는 창은 위 항목의 머지(2026-11-11 01:00 KST)로 닫힘. 그 squash에서 문서와 버전 거울 여섯 파일을 뺀 패치는 9.0.41 위에서도 깨끗하게 거꾸로 적용됨, 9.0.41의 기록의 `git apply -R --check`), 부분 하나만 그 부분 커밋들의 패치를 거꾸로 적용한다(최종 머리에서 한국어 자간 넷과 데모 단계 라벨 다섯이 부분마다 새것부터
    깨끗하게 거꾸로 적용됨, 보고서 §8과 라운드 4. 두 부분은 서로 다른 파일을 바꿈). 이 열차의 머지(2026-11-06 14:41 KST)로 아래 9.0.39 항목의 열차를
    squash 하나로 혼자 되돌리는 창은 닫혔고, 그 단계 버튼 런타임 패치(`8fb3d9f5`, `8afced6c`)는 이 열차의 데모 부분을 먼저 거꾸로 적용해야 깨끗하다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13480649065, 9.0.39 / v812 `5b3cfcb0`의 App `4cf5e560`, 빌드
    812)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만 읽음). v813 이상을 받은 클라이언트에 낮은
    epoch v812를 돌려주고 이 열차 전체와 위 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙',
    결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는
    `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI
    rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.39 ~
    9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.41 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a failed release'가
    checkpoint의 App(9.0.39)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다. 다만 `app`의 배포 뒤
    smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 공개 페이지의 자간과 데모 둘러보기를 그리거나 누르지 않으므로
    그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 그 결함을 처음 볼 배포 직후
    확인은 릴리스 담당의 공개 읽기와 데스크톱 Chromium의 한국어·영어 소개 제목만 했고 오너의 기기 확인은 아직이다(§2 9.0.40 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.40도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c` 아래로 손으로 되돌리지
    않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24 `dd820d37`이다(이 릴리스 checkpoint의
    9.0.39는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 한국어 소개 페이지의 큰 제목과 채팅 말풍선, 이벤트 페이지의 제목에서 글자 사이가 앱처럼 조금
    넓어진다(이벤트 페이지는 휴대폰에서 공지 제목이 두 줄이 되고, 코드 입력 제목은 나뉘는 자리가 바뀜). 다른 언어 페이지와 한국어 페이지 안의 숫자와
    라틴 글자는 그대로다. 데모 둘러보기에서 점을 누르면 번호가 점 모습 그대로 시작해 펼쳐지는 동안 알약의 크기와 굵기로 이어 바뀐다(다 열린 모습과
    점은 그대로). 서버로 보내는 것과 기기에 남기는 것은 바뀌지 않는다. 배포 때 열린 9.0.39 이하 탭은 업데이트를 적용할 때까지 옛 단계 라벨이고,
    서비스 워커가 담은 공개 페이지는 v813을 받을 때 바뀐다(§2 9.0.40 절의 배포 직후 확인 (b)).
    [보고서의 되돌리기](../design/app-9-0-40-train-2026-11-06.md#8-되돌리기),
    [혼합 버전](../design/app-9-0-40-train-2026-11-06.md#7-혼합-버전),
    [사용자가 알아챌 변화](../design/app-9-0-40-train-2026-11-06.md#10-사용자가-알아챌-변화),
    [QA 라운드](../design/app-9-0-40-train-2026-11-06.md#13-qa-라운드)
- **App 9.0.39 열차: Phase 7 7B 오디오 복구 동작, 앱의 모든 숫자 고정폭, 데모 단계 버튼(2026-11-05 배포 뒤, 9.0.39 / v812, App만):** App을 `app`으로 배포했다(Release 42026274351,
  PR #574 squash `5b3cfcb0`, App `984397d9` → `4cf5e560`, checkpoint artifact 13414665903, 후보 artifact 13413336714, 커밋 표지 artifact
  13413254015, 배포 원본 artifact 13414077366). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: Phase 7 7B(공용 AudioContext의
  복구 주인: 재생 요청 시도의 다시 정지, UI 사운드가 주인에게 먼저 묻고 쉼, 문맥마다 정지 lease 하나와 `statechange` 분배기 하나, 회복 재개 하나와 주인의
  답으로 끝나는 창의 기다림, 잠금 화면 일시정지 뒤 재생 한 번의 재합류. 드문 복구 경우의 창과 소리가 바뀜), Inter latin 면의 cmap으로 앱과 공개 페이지의
  모든 숫자 0 ~ 9를 고정폭으로(글꼴 파일 하나, 원본 이름과 개수 그대로, 빌드된 자산의 해시 이름은 새것), 데모 둘러보기 아래 단계 버튼의 숨은 번호 접기와 여는 순간의 번호 넘겨주기
  (`css/style.css`)이다. 와이어, 서버, IndexedDB·localStorage·sessionStorage 모양, 저장 키, 버스 사건, 계약 표지, forward floor, 새 바닥, D1, 비밀,
  바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, 시스템 오디오 파일, PRO 코드, 42개 언어의 문구, npm 의존성은 바꾸지 않았다.
  이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로 2026-11-06 14:53 KST에, 7C 열차가 9.0.41 / v814로 2026-11-11 01:14 KST에 먼저 나갔고(위 항목), 그 전에 다른 앱
    업데이트가 나가면 그다음 번호).
    가장 최근 main 위에서 이 열차의 변경을 되돌리거나(squash `5b3cfcb0` 하나로 혼자 되돌리는 창은 위 항목의 머지(2026-11-06 14:41 KST)로 닫힘. 7B의 런타임 파일과 숫자의 글꼴 파일 패치는 9.0.40 위에서 깨끗하게 거꾸로 적용됐고(9.0.41 위에서는 7C가 그 코드를 옮겨 7B의 런타임 파일 패치가 깨끗하게 거꾸로 적용되지 않으며 숫자의 글꼴 파일 패치는 그대로 적용됨, 9.0.41의 기록의 `git apply -R --check`), 단계 버튼의 런타임 패치 `8fb3d9f5`, `8afced6c`는 9.0.40의 데모 부분을 먼저 거꾸로 적용해야 깨끗하며 그 시험 패치 `ed50bc88`은 시험만 커밋 `019091c7`의 행도 되돌림, 9.0.40의 기록의 `git apply -R --check`), 부분 하나만 그 부분 커밋들의 패치를 거꾸로 적용한다(버전 올리기 머리에서 세 부분 모두 새것부터
    깨끗하게 거꾸로 적용됨, 보고서 §9와 라운드 2. 단계 버튼만 빼고 숫자를 남기면 폭 320px의 말라얄람어 1단계가 다시 잘리므로 함께 빼거나 다른 길로
    다루고, 숫자만 빼면 단계 버튼의 접기는 그대로 일함. 단계 버튼을 되돌리면 §2 9.0.29·9.0.21 절의 문장 셋도 되돌림). 7B만 혼자 되돌리는 길은 T2(7C 전의 시험만 단계)의
    머지(2026-11-07, #578)로 닫혔고, 7C(위 9.0.41 항목)가 2026-11-11 01:00 KST에 머지돼 7B는 7C와 함께 앞으로만 되돌린다. 이 열차의 머지(2026-11-05 21:08 KST)로 아래 9.0.38 항목의 오너의 UI 정리 열차를 squash 하나로 혼자 되돌리는
    창과 9.0.37 항목의 7A 패치만 거꾸로 적용하는 길은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13414665903, 9.0.38 / v811 `9e62c26c`의 App
    `984397d9`, 빌드 811)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v812 이상을 받은 클라이언트에 낮은 epoch v811을 돌려주고 이 열차 전체와 위 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의
    열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음
    번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.38 ~ 9.0.27 항목의
    checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.40, 9.0.41 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.38)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 복구 창과 소리, 숫자의 폭, 데모
    둘러보기를 그리거나 누르지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당의 공개 읽기와 데스크톱 Chromium의 시작 화면·숫자 폭만 했고 오너의 기기 확인은
    아직이다(§2 9.0.39 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.39도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.38은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다(Phase 7의 셋 가운데 둘째). 드문 복구 경우(주로 iPhone): 재생을 눌러 뜬 복구 창이 다른 깨움
    뒤에도 버튼 한 번으로 소리를 되살리고, 'UI 사운드'를 켠 사람은 로컬 파일 복구 창의 앞뒤와 누름에서 효과음이 쉬며 한 번에 복구된다. 돌아올 때
    첫 멈춤이 늦게 먹히면 창이 최대 0.25초 늦게 뜨고 겹친 복구는 창 하나다. 늦게 켜진 오디오의 소리가 최대 0.05초 일찍 돌아오고 창이 한 번 덜
    뜬다. 통화로 끊긴 파일 방 참가자의 잠금 화면 일시정지 뒤 재생이 한 번에 방에 맞춘다. 앱의 모든 숫자가 같은 폭이 되고 1에 아래 받침이 생기며,
    숫자 옆이 조금 벌어지고 숫자 뒤 글자가 숫자 폭만큼 밀리는 곳이 있다(공개 페이지의 숫자도 같음). 데모 둘러보기의 켜진 단계 버튼 글자가 정확히
    가운데에 서고 폭 320px 휴대폰에서 5.6px 넓어지며, 점이 열릴 때 번호가 두 번 보이지 않는다. 서버로 보내는 것과 기기에 남기는 것은 바뀌지 않는다.
    배포 때 열린 9.0.38 이하 탭은 업데이트를 적용할 때까지 그 앞 모습과 동작이다.
    [보고서의 되돌리기](../design/app-9-0-39-train-2026-11-05.md#9-되돌리기),
    [혼합 버전](../design/app-9-0-39-train-2026-11-05.md#8-혼합-버전),
    [사용자가 알아챌 변화](../design/app-9-0-39-train-2026-11-05.md#11-사용자가-알아챌-변화),
    [QA 라운드](../design/app-9-0-39-train-2026-11-05.md#14-qa-라운드)
- **App 9.0.38 열차: 오너의 UI 정리(데모 글자, 채팅 '#1', 안 쓰는 규칙, `/debug` COPY, 휴대폰 시작 화면 스크롤 막대)(2026-11-05 배포 뒤, 9.0.38 / v811, App만):** App을 `app`으로 배포했다(Release 41913839299,
  PR #572 squash `9e62c26c`, App `80534771` → `984397d9`, checkpoint artifact 13363537242, 후보 artifact 13363196564, 커밋 표지 artifact
  13363807132, 배포 원본 artifact 13364341695). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 폭 720px 이상의 데모 둘러보기
  글자를 앱의 같은 역할 크기로와 역할 버튼 `clamp(12px, 1vw, 14px)`(아이콘 문턱 440px), 채팅 '#1' 9px, 그리지 않던 반 픽셀 규칙 둘과 읽히지 않던
  `--setup-guide-desc` 선언 둘 지우기([화면 그대로]), `/debug` 창의 COPY 버튼(지연 청크 `debug-console`), 폭 720px 미만 시작 화면의 스크롤 칸과 단추 칸을
  화면 폭으로(스크롤 막대가 화면 끝으로, 글과 단추의 자리는 그대로)이다. 와이어, 서버, IndexedDB·localStorage·sessionStorage 모양, 저장 키, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, 글꼴 파일, 시스템 오디오 코드, 42개 언어의
  문구, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로 2026-11-05 21:22 KST에, 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로 2026-11-06 14:53 KST에, 7C 열차가 9.0.41 / v814로 2026-11-11 01:14 KST에 먼저 나갔고(위 항목), 그 전에 다른 앱
    업데이트가 나가면 그다음 번호).
    가장 최근 main 위에서 이 열차의 변경을 되돌리거나(squash `9e62c26c` 하나로 혼자 되돌리는 창은 위 항목의 머지(2026-11-05 21:08 KST)로 닫힘. 런타임 파일 패치는 9.0.39 ~ 9.0.41 위에서도 깨끗하게 거꾸로 적용되고 시험 파일 `src/i18n/__tests__/chip-label-width.test.ts`만 다시 맞춤, 9.0.39 ~ 9.0.41의 기록의 `git apply -R --check`), 부분 하나만 그 부분 커밋들의 패치를 거꾸로 적용한다(버전 올리기 머리에서 다섯 부분 모두 새것부터 깨끗하게 거꾸로
    적용됨, 보고서 §11과 라운드 2. (1)을 되돌리면 §2 9.0.33·9.0.31·9.0.29·9.0.21 절의 문장 넷도 되돌림). 이 열차의 머지(2026-11-05 05:59
    KST)로 아래 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차를 혼자 되돌리는 창은 닫혔다(7A의 패치만 거꾸로 적용하는 길도 위 9.0.39 항목의 7B 머지로 닫힘).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13363537242, 9.0.37 / v810 `d1665230`의 App
    `80534771`, 빌드 810)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v811 이상을 받은 클라이언트에 낮은 epoch v810을 돌려주고 이 열차 전체와 위 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의
    열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음
    번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.37 ~ 9.0.27 항목의
    checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.39, 9.0.40 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.37)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 데모 둘러보기, 채팅, `/debug` 창,
    시작 화면을 그리거나 누르지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당의 공개 읽기와 데스크톱 Chromium의 휴대폰 폭 시작 화면·업데이트 창만
    했고 오너의 기기 확인은 아직이다(§2 9.0.38 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.38도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.37은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 업데이트 창이 한 번 뜬다. 폭 720px 이상에서 데모 둘러보기의 제목, 단계 글, 트랙 이름, 역할 버튼이 앱의 같은 역할 글자 크기가
    된다(대개 0.5 ~ 2px 작아지고, 1024 폭의 트랙 이름은 14 → 15px로 커짐). 두 칸 화면의 창 폭 1101 ~ 1120px와 휴대폰 배치의 창 폭 525 ~ 532px에서
    역할 버튼 아이콘이 새로 보인다. 채팅 이름 옆 '#1'이 8.8 → 9px. `/debug` 창을 여는 사람은 글 아래 COPY 버튼을 본다. 휴대폰 시작 화면(폭 720px 미만)은
    내용이 화면보다 길 때 스크롤 막대가 화면 오른쪽 끝에 서고, 양옆 빈 곳에서 밀어도 스크롤된다. 서버로 보내는 것과 기기에 남기는 것은 바뀌지 않는다.
    배포 때 열린 9.0.37 이하 탭은 업데이트를 적용할 때까지 그 앞 모습이다.
    [보고서의 되돌리기](../design/app-9-0-38-train-2026-11-04.md#11-되돌리기),
    [혼합 버전](../design/app-9-0-38-train-2026-11-04.md#10-혼합-버전),
    [사용자가 알아챌 변화](../design/app-9-0-38-train-2026-11-04.md#13-사용자가-알아챌-변화),
    [QA 라운드](../design/app-9-0-38-train-2026-11-04.md#15-qa-라운드)
- **App 9.0.37 열차: Phase 7 7A, 아이폰 게스트 YouTube 복귀, 입력칸 디자인 시스템(2026-11-04 배포 뒤, 9.0.37 / v810, App만):** App을 `app`으로 배포했다(Release 41775435927,
  PR #570 squash `d1665230`, App `385d84fe` → `80534771`, checkpoint artifact 13295929236, 후보 artifact 13296626025, 커밋 표지 artifact
  13297116330, 배포 원본 artifact 13297265825). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: Phase 7 7A(소리 중립 정리
  넷과 `/debug sync`의 AUDIO RECOVERY 줄, sessionStorage 키 `mxqr-prev-audio-recovery` 하나), 아이폰·아이패드의 재생 권한 없는 일반방 게스트의 YouTube 복귀(브라우저
  멈춤을 RO-05의 복귀 사슬에 넘김, [화면 그대로], 재생 동작 변경), 입력칸 디자인 시스템(칸 한 가족, 칸 아래 줄 하나, 값이 틀릴 때만 빨간 밑줄,
  YouTube 큰 버튼의 '검색', 42개 언어의 칸 아래 문구, 디자인 시스템 Input fields 카드, [화면 바뀜])이다. 와이어, 서버, IndexedDB·localStorage
  모양, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 신호와 중계 프레임 모양, 서비스 워커 원본, 글꼴 파일, 시스템
  오디오 코드, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고 그 릴리스는 §1의 다음 번호 이상이다(오너의 UI 정리 열차가 9.0.38 / v811로 2026-11-05 06:14 KST에, 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로 같은 날 21:22 KST에, 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로 2026-11-06 14:53 KST에, 7C 열차가 9.0.41 / v814로 2026-11-11 01:14 KST에 먼저 나갔고(위 항목), 그 전에 다른 앱
    업데이트가 나가면 그다음 번호).
    가장 최근 main 위에서 이 열차의 변경을 되돌리거나(squash `d1665230` 하나로 혼자 되돌리는 창은 위 항목의 머지(2026-11-05 05:59 KST)로 닫힘), 증분 하나만 그 증분 커밋들의 패치를 거꾸로 적용한다(버전 올리기 머리에서 7A의 문서 밖 패치, 7A-1의 네
    커밋, 아이폰 고침 전체, 입력칸 전체가 깨끗하게 거꾸로 적용됨, 보고서 §10과 라운드 2. 9.0.38 위에서는 입력칸의 `css/style.css` 패치를 다시 맞춰야 함, 이 기록의 `git apply -R --check`). 7A만 혼자 되돌리는 길은 위 9.0.39 항목의 7B 머지(2026-11-05 21:08 KST)로 닫혔다(7B가
    7A의 시간 집과 숫자 자리를 씀). 되돌려도 sessionStorage 키는 그 탭에 남지만 되돌린 빌드는 읽지 않는다. 이 열차의 머지(2026-11-04 13:36
    KST)로 아래 9.0.36 항목의 공개 페이지 글꼴 열차를 혼자 되돌리는 창은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13295929236, 9.0.36 / v809 `6f9cf6f8`의 App
    `385d84fe`, 빌드 809)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v810 이상을 받은 클라이언트에 낮은 epoch v809를 돌려주고 이 열차 전체와 위 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의
    열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음
    번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.36 ~ 9.0.27 항목의
    checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.38 ~ 9.0.41 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.36)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 입력칸, `/debug sync` 줄,
    아이폰 게스트의 복귀를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당의 공개 읽기 일부와 데스크톱 Chromium의 시작 화면·초대 코드 입력 화면만
    했고 오너의 기기 확인은 아직이다(§2 9.0.37 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.37도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.36은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 모든 입력칸이 승인한 사진대로 바뀐다(라틴 초대 코드 라벨의 문장 대소문자, 칸 아래 12px 줄 하나, 값이 틀릴 때만
    빨간 밑줄, 칸 아래 빨간 줄로 바뀐 방 암호 거절, 다시 열릴 때 빨간 '이미 사용 중인 닉네임이에요', PIN 숫자 24px, YouTube 큰 버튼의 '검색'과
    '잠시만요...', 줄인 PRO 방 가득 참 문구, 좁은 화면에서 잘리지 않는 초대 코드 여섯째 숫자). 아이폰·아이패드의 재생 권한 없는 일반방 게스트는 iOS가 YouTube를
    멈추는 바로 그 순간 돌아와도 탭 없이 다시 같이 재생된다(돌아온 지 1초 안에 누른 일시정지는 다시 맞춰질 수 있음, 오너가 받아들임).
    `/debug sync`를 여는 사람만 AUDIO RECOVERY 줄과 'RAM + tab storage'를 본다. 서버로 보내는 것은 늘지 않는다. 배포 때 열린 9.0.36 이하
    탭은 업데이트를 적용할 때까지 그 앞 동작이다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-9-0-37-train-2026-11-04.md#10-되돌리기),
    [혼합 버전](../design/app-9-0-37-train-2026-11-04.md#9-혼합-버전),
    [사용자가 알아챌 변화](../design/app-9-0-37-train-2026-11-04.md#12-사용자가-알아챌-변화),
    [QA 라운드](../design/app-9-0-37-train-2026-11-04.md#14-qa-라운드)
- **App 9.0.36 열차: 모든 공개 페이지를 앱 글꼴 체계로, 디자인 시스템 Typography 절, 로그인 완료 창을 앱의 면으로(2026-11-03 배포 뒤, 9.0.36 / v809, App만):** App을 `app`으로 배포했다(Release 41643392133, PR #567
  squash `6f9cf6f8`, App `6bba4c8e` → `385d84fe`, checkpoint artifact 13233084692, 후보 artifact 13233571029, 커밋 표지 artifact 13234590862,
  배포 원본 artifact 13233459769). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`,
  Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 앱 밖의 모든 공개 페이지가
  `/web-fonts/first.css`·`stacks.css`·`rest.css`와 `/han-order.js`로 앱의 면을 쓰고(이벤트 페이지는 `first.css`와 `stacks.css`만),
  배포되던 Pretendard 사본과 시트, Noto Sans Cyrillic·Greek 시트와 파일, 생성기 입력의 번호 없는 면 14개를 지움, 디자인 시스템
  Typography 절, 로그인 완료 창을 앱의 면으로(완료 신호 셋은 그대로 먼저 나감, 글자 기다림은 RO-54, [화면 바뀜: 그 창만, 오류 문구
  여섯이 한 줄 늚])다. 와이어, 서버, 저장 모양, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터
  모양, 저장 키, 신호와 중계 프레임 모양, 서비스 워커 원본과 `APP_SHELL`, 앱 화면의 글꼴과 CSS, 시스템 오디오 코드, npm 의존성은
  바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목)
    나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호).
    squash `6f9cf6f8`을 되돌리면 지운 Pretendard 사본과 시트, Noto Cyrillic·Greek 파일, 번호 없는 면, 공개 글꼴 로더 둘과 옛 링크가
    git에서 돌아와 내려받기가 필요 없다. 페이지 묶음 하나만 되돌리는 길은 없다(I9의 은퇴 가드와 지운 파일이 묶임, 보고서 §10). T1(#569, 2026-11-04 13:22 KST,
    시험·가드·문서만)의 머지로 되돌리기는 가장 최근 main 위에서 하게 됐고, 이 열차를 혼자 되돌리는 창은 9.0.37 열차(#570)의 머지(13:36 KST, 위 항목)로 닫혀
    이제는 가장 최근 main 위에서 새 `agent/` 갈래로 그 변경을 되돌리는 앞으로 고치기다(9.0.37의
    입력칸이 디자인 시스템 페이지의 같은 파일을 바꿨으므로 그 위에서 다시 맞춤, 다음 SemVer·epoch, 전체 관문, App 릴리스, 기록). 이 열차의 머지(2026-11-03 22:08 KST)로 아래 9.0.35
    항목의 6D를 혼자 되돌리는 창은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13233084692, 9.0.35 / v808 `cfa81bdc`의 App
    `6bba4c8e`, 빌드 808)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v809 이상을 받은 클라이언트에 낮은 epoch v808을 돌려주고 이 열차 전체와 위 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의
    열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음
    번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은
    git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.35 ~ 9.0.27 항목의
    checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.37 ~ 9.0.41 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.35)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 공개 페이지의 면과 로그인
    완료 창을 그리지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당의 공개 읽기 일부와 데스크톱 Chromium의 시작 화면·Typography 절만
    했고 로그인 완료 창과 오너의 앱 확인은 아직이다(§2 9.0.36 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.36도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.35는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 앱에서는 로그인 완료 창만 작게 바뀐다(한글은 MUSIXQUARE Hangul, 라틴은 Inter, 그 밖의 글자는 Noto로
    그리고, 글자가 면이 준비되면 한 번에 나타나며, 오류 문구 여섯이 한 줄 늘고 둘이 한 줄 줄며, 완료 신호는 늦지 않음). 공개 페이지는
    앱의 글꼴(Inter 라틴과 큰 제목의 opsz, MUSIXQUARE Hangul, Noto)로 바뀌어 줄 수가 일부 바뀌고, 소개가 Pretendard(2,057,688 B)를
    더는 받지 않으며, `/designsystem/fonts/PretendardVariable.woff2`는 404다. 디자인 시스템에 Typography 절이 생긴다. 배포 때 열린
    9.0.35 이하 탭은 업데이트를 적용할 때까지 그 앞 동작이다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
    [위험](../design/public-page-fonts-2026-11-02.md#9-위험),
    [QA 라운드](../design/public-page-fonts-2026-11-02.md#8-qa-라운드)
- **App 9.0.35 열차: Phase 6 6D(2026-11-03 배포 뒤, 9.0.35 / v808, App만):** App을 `app`으로 배포했다(Release 41597588008, PR #565
  squash `cfa81bdc`, App `b5278b0b` → `6bba4c8e`, checkpoint artifact 13212877229, 후보 artifact 13212920164, 커밋 표지 artifact 13213185510,
  배포 원본 artifact 13213355091). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`,
  Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: Phase 6 6D-1 ~ 6D-5(중립: 게스트
  로컬 복구 클래스와 방장 레거시 복구 단계를 담은 새 `src/youtube/zero-start-recovery.ts`와 그 시간 값 셋의 이름, Standard 방장의 로컬 시작
  대기 원시 하나, PRO arm의 시작 종류 합집합과 PRO 시작 토큰 넷의 이름, 레지스트리 RO-02·RO-03·RO-12의 Phase 6 끝 상태), 6D-6(READY를 놓친
  PRO 기기의 COMMIT 따라잡기가 불러오던 YouTube 화면을 그대로 씀, 그 대비 길 포함, [화면 바뀜])과 6C-3(마스터 볼륨 0 ~ 0.5 %의 YouTube 음소거
  규칙 하나, [화면 바뀜: 소리와 시작 때만])이다. 와이어, 서버, 저장 모양, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정,
  CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, 타이머 이름, 로그 줄, 시스템 오디오 코드, 글꼴, CSS, npm 의존성은 바꾸지 않았다. 이
  항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, 공개 페이지 글꼴 열차가 9.0.36 / v809로(2026-11-03 22:22 KST,
    위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목), 소리 복구 고침 열차가 9.0.42 / v815로(2026-11-11 11:55 KST, 위 항목) 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 6D는 Phase 6의 마지막
    열차라 다음 App 업데이트(공개 페이지 글꼴 열차, 9.0.36 / v809)가 머지되기 전까지 혼자
    되돌릴 수 있었고(squash `cfa81bdc`를 되돌리거나, 증분을 골라 그
    커밋 패치를 거꾸로 적용: 대비 길만은 `8a0edafb`, `45919599`, `f808c3bc`을 이 차례로, 6D-6만은 그 셋과 `ba957b2b`, `1d2fcdcb`,
    `ee31c3b5`을 이 차례로, 6C-3만은 `767a5a08`과 `d6f7cb00`을 함께, 6D-1은 6D-2와 함께, 보고서 '되돌리기'와 '6D-6'의 '되돌리기'), 그
    창은 그 열차의 머지(2026-11-03 22:08 KST, 위 항목)로 닫혔다. 이제는 가장 최근 main 위에서 새 `agent/` 갈래로 그 변경을 되돌리는 앞으로 고치기다(다음 SemVer·epoch, 전체 관문, App 릴리스, 기록). 6D
    커밋들이 CHECK 11의 파일 항목과 레지스트리(RO-02, RO-03, RO-12, RO-13, RO-33)를 같은 커밋에서 옮겼으므로 되돌리면 함께 돌아온다(보고서
    '되돌리기'). 와이어와 프레임 시각이 같아 되돌린 빌드와 9.0.35는 같은 방에서 그대로 함께 쓴다(보고서 '혼합 버전'). 이 열차의
    머지(2026-11-03 16:27 KST)로 아래 9.0.34 항목의 세 증분(6C, 라이트 테두리, 라이트 구분선)을 각각 혼자 되돌리는 창은 닫혔고, 이제 6C를
    되돌리면 6D도 함께 되돌린다(6D-4가 6C-2의 `iframe-audio.ts`를 읽음).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13212877229, 9.0.34 / v807 `cd8eaf47`의 App
    `b5278b0b`, 빌드 807)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v808 이상을 받은 클라이언트에 낮은 epoch v807을 돌려주고 이 열차 전체(6D-1 ~ 6D-5, 6D-6과 그 대비 길, 6C-3)와 위 9.0.36 항목의 공개 페이지 글꼴 열차, 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위
    현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI
    되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을
    100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을
    더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.34 ~
    9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이 열차와 위 9.0.36 ~ 9.0.41 항목도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.34)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 YouTube 시작, iframe 소리,
    늦은 PRO 합류를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당이 운영 데스크톱 Chromium의 시작 화면과 업데이트 창을 봤고, 오너가
    2026-11-03 저녁 핵심 셋을 봐 iPhone 복귀 결함 하나를 찾았으며(조사 중), 나머지 6D의 블라인드 기기 후보 (A) ~ (D)는 아직이다(§2 9.0.35 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.35도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.34는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: PRO 방에서 트랙 준비가 2.3초 안에 끝나지 않아 뒤늦게 합류하는 기기에서 'YouTube 함께보기' 토스트가 두 번
    대신 한 번 뜨고 불러오던 YouTube 화면을 다시 만들지 않는다(합류 시각과 자리는 같음). 그 첫 화면이 계획한 합류 때까지 준비되지 않는
    드문 경우에는 지금처럼 다시 불러오되 많아야 늦은 합류 앞섬만큼(기본 3초, 많아야 4초) 늦게 합류하고, 시작 신호를 놓쳐 준비 신호 뒤
    12 ~ 15초에 방의 상태로 시작을 알게 되고 첫 화면이 그때도 준비 중인 아주 드문 경우는 'YouTube 로드 시간 초과'로 끝나 다음 방 상태
    맞추기(약 15초마다)까지 소리가 없다. 마스터 볼륨이 0보다 크고 0.5 %보다 작을 때(보통 조작으로는 만들 수 없는 값) iPhone에서 YouTube
    소리가 기기 볼륨으로 들리지 않고, 방장 기기의 YouTube 화면이 음소거를 끝내 확인하지 않는 드문 경우 0 %일 때처럼 방이 시작되지 않는다.
    그 밖의 화면과 소리는 그대로다. 배포 때 열린 9.0.34 이하 탭은 업데이트를 적용할 때까지 그 앞 동작이다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
    [혼합 버전](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#혼합-버전),
    [사용자가 알아챌 변화](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#사용자가-알아챌-변화),
    [QA 라운드](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#qa-라운드)
- **App 9.0.34 열차: Phase 6 6C, 라이트 테마 테두리 지움, 라이트 구분선 옅게(2026-11-02 배포 뒤, 9.0.34 / v807, App만):** App을 `app`으로
  배포했다(Release 41443521522, PR #563 squash `cd8eaf47`, App `047e6f68` → `b5278b0b`, checkpoint artifact 13141009365). PRO room은 R4의
  `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API
  `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: Phase 6 6C(중립: `iframe.ts`의 iframe 상태 라우터, App의 iframe 오디오 쓰기와
  PRO 일시정지 관문의 iframe 토큰과 hold를 맡는 `src/youtube/iframe-audio.ts`, 두 무장 기계가 함께 쓰는 새 `src/youtube/arm-steps.ts`,
  CHECK 12의 새 규칙 둘), 라이트 테마 테두리 지움(라이트 팔레트 `--glass-border`가 `transparent`, 라이트에서만 대화상자 회색 버튼과
  재생목록 선택 막대 둘레의 선이 없어짐), 라이트 구분선 옅게(기본 라이트 `--divider` `#d4d6d8` → `#e4e6e8`, 앱과 이벤트 페이지, 디자인
  시스템의 거울과 견본)다. 와이어, 서버, 저장 모양, 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장
  데이터 모양, 저장 키, 신호와 중계 프레임 모양, 타이머 이름, 로그 줄, 시스템 오디오 코드, 글꼴, npm 의존성은 바꾸지 않았다. 이 항목은
  위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱
    업데이트가 나가면 그다음 번호). 6C, 라이트 테두리(`c3281b45`, CSS 두
    파일), 라이트 구분선(`9fb6f1f8`, 일곱 파일)은 서로 얽히지 않아 각각 혼자 되돌릴 수 있고(squash `cd8eaf47` 안의 그 커밋의 패치를
    거꾸로 적용), 아래 9.0.33 항목과 같은 규칙으로 그 창은 다음 App 업데이트(6D, 9.0.35 / v808. 9.0.34의 기록 때는 공개 페이지 글꼴
    열차로 적었으나 릴리스 담당이 2026-11-03 오후 6D를 먼저 내기로 정함)가 머지되기 전까지였고 그 창은 6D의 머지(2026-11-03 16:27 KST, 위 항목)로 닫혔다. 이제는
    가장 최근 main 위에서 새 `agent/` 갈래로 그 변경을 되돌리는 앞으로 고치기다(다음 SemVer·epoch, 전체 관문, App 릴리스, 기록. 6D는
    CSS와 `public/designsystem/`을 건드리지 않는다. 그 뒤의 공개 페이지 글꼴 열차(9.0.36 / v809, 2026-11-03 22:22 KST 배포, §2 9.0.36 절)는 라이트
    구분선 `9fb6f1f8`의 파일 넷(`public/designsystem/colors_and_type.css`, `public/designsystem/index.html`,
    `public/designsystem/preview/colors-light.html`, `public/events/event.css`)과 라이트 테두리 `c3281b45`의 파일 하나
    (`colors_and_type.css`)를 바꾼다. 그 열차 머리에서 `9fb6f1f8`의 패치를 그대로 거꾸로 적용하면(`git apply -R`) 그 열차가 문맥 줄을 바꾼
    `colors-light.html`에서 멈추므로 거기서 다시 맞추거나 세 갈래 적용(`git apply -R --3way`, 또는 `git revert`)을 쓰고, 그 세 갈래 적용은
    충돌 없이 된다. 9.0.883이 `colors-light.html`을 지웠으므로([보고서](../design/app-9-0-883-train-2026-12-26.md#자원-소유와-구조)) 그 뒤에는 이 파일의 부분을 빼고 적용한다. `c3281b45`는 그대로 거꾸로 적용된다(2026-11-03, 그 열차의 버전 올리기 머리에서 확인)). 6D가 머지됐으므로 6C를 되돌리면 6D도
    함께 되돌린다(6D-4가 6C-2의 `iframe-audio.ts`를 읽음). 6C 커밋들이 CHECK 11·12 기준치와 레지스트리 RO-02, RO-03, RO-12, RO-14를
    같은 커밋에서 옮겼으므로 되돌리면 함께 돌아온다(보고서 '되돌리기'). 와이어와 프레임 시각이 같고 라이트 두 증분은 기기 안의 CSS 값뿐이라 되돌린 빌드와 9.0.34는 같은 방에서 그대로
    함께 쓴다(보고서 '혼합 버전'). 이 열차의 머지(2026-11-02 21:06 KST)로 아래 9.0.33 항목의 혼자 되돌리기 창은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13141009365, 9.0.33 / v806 `4faf38d9`의 App
    `047e6f68`, 빌드 806)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v807 이상을 받은 클라이언트에 낮은 epoch v806을 돌려주고 이 열차 전체(6C, 라이트 테두리, 라이트 구분선)와 위 9.0.35 항목의 6D, 9.0.36 항목의 공개 페이지 글꼴 열차, 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차를 한꺼번에 빼므로 위
    현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는 App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI
    되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드 되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을
    100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을
    더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.33 ~
    9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이 열차도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.33)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 YouTube 시작, iframe 소리,
    화면의 색을 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당이 운영 데스크톱 Chromium의 라이트 시작 화면과 업데이트 창만 봤고
    6C의 블라인드 기기 후보 (A) ~ (F)와 오너의 라이트 모드 확인 (G)는 아직이다(§2 9.0.34 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.34도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.33은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 라이트 테마에서 대화상자의 회색 버튼, 재생목록 선택 막대와 그 X 원 둘레의 옅은 회색 선이 없어지고(크기와
    자리는 그대로), 설정, 계정 창, 도움말, YouTube 검색 결과의 구분선, 데스크톱의 열 사이 세로줄, 설정 탭 밑줄, 이벤트 페이지 머리의
    선이 옅어진다. 다크, 앱의 라이트 고대비, 강제 색은 그대로이고, 이벤트 페이지에는 고대비 팔레트가 없어 대비를 '더'로 둬도 머리 선이
    옅다. YouTube 시작과 소리는 바뀌지 않는다. 배포 때 열린 9.0.33 이하 탭은 업데이트를 적용할 때까지 옛 테두리와 옛 구분선을 그린다.
    업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
    [혼합 버전](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#혼합-버전),
    [사용자가 알아챌 변화](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#사용자가-알아챌-변화),
    [QA 라운드](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#qa-라운드)
- **앱 한글을 다시 Pretendard로(2026-11-02 배포 뒤, 9.0.33 / v806, App만):** App을 `app`으로 배포했다(Release 41386906358, PR #560 squash
  `4faf38d9`, App `e19b7085` → `047e6f68`, checkpoint artifact 13115751050). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고,
  remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: 모든 UI 언어의 앱 한글을 저장소의 `fonts/PretendardVariable.woff2`에서 자른 MUSIXQUARE Hangul 면 87개
  (`fonts/app/hangul/`, 시트 `css/fonts/app/font-hangul.css`, 기록 `fonts/hangul-faces.json`)가 그리고, Noto Sans KR 시트가 120면에서
  53면이 되며 한글만 든 구운 KR 사본 67개(`fonts/app/noto-sans-kr/`)를 지웠고, JP·SC·TC 시트, 글꼴 스택(`css/style.css`), `src/i18n/`의
  글꼴 계약·로더·미리 받기 표·`font-metrics.ts`, `src/ui/user-text-font.ts`가 바뀌었다. KR 입력(`fonts/noto/noto-sans-kr`)과 Pretendard
  원본은 저장소에 그대로이고, 공개 페이지와 OG 그림은 Pretendard 그대로다. 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩,
  Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, YouTube 시작과 시스템 오디오 코드, npm 의존성은 바꾸지
  않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, 6C와 라이트 두 증분이 9.0.34 / v807로(2026-11-02 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱
    업데이트가 나가면 그다음 번호). 이 열차만 혼자 되돌릴 수 있는 것(squash `4faf38d9` 하나를 되돌림)은 다음 App 업데이트(6C를 실은 9.0.34)가
    머지되기 전까지였고 그 창은 9.0.34의 머지(2026-11-02 21:06 KST)로 닫혔다. 이제는 가장 최근 main 위에서 새 `agent/` 갈래로 이 열차의 변경을 되돌리는 앞으로 고치기다(다음
    SemVer·epoch, 전체 관문, App 릴리스, 기록). 내려받기가 필요 없다: 되돌리는 커밋이 KR 시트 120면과 구운 KR 사본 67개를
    되살리고(입력과 생성기 `generate:app-faces`가 저장소에 그대로) 한글 면 87개와 그 시트를 지운다. 되돌리면 한글이 9.0.32처럼 Noto
    Sans KR로 그려진다. 글꼴과 CSS는 기기 안의 그리기뿐이라 되돌린 빌드와 9.0.33은 같은 방에서 그대로 함께 쓴다(보고서 §10). 이
    열차의 머지(2026-11-02 12:59 KST)로 아래 9.0.32 항목(6B)의 혼자 되돌리기 창은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13115751050, 9.0.32 / v805 `3ea689b9`의 App
    `e19b7085`, 빌드 805)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v806 이상을 받은 클라이언트에 낮은 epoch v805를 돌려주고 위 9.0.34, 9.0.35, 9.0.36, 9.0.37, 9.0.38, 9.0.39, 9.0.40과 9.0.41 항목도 함께 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는
    App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 §1의 다음 번호 이상의 코드
    되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.32 ~ 9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이
    열차도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.32)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 글꼴 그리기, 줄 상자, 탭
    제목을 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 직후 확인은 릴리스 담당이 운영 데스크톱 Chromium의 시작 화면만 봤고 오너의 아이폰 Safari는
    아직이다(§2 9.0.33 절, 9.0.41의 기록까지도 아직).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.33도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.32는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 모든 UI 언어의 한글 글자가 Pretendard 모양이 된다(줄 높이, 라틴과 한자의 크기, 탭 제목 자리는 Chromium에서
    그대로). 한국어 시작 화면은 글꼴을 249,124 B 대신 289,888 B 받고, 한가할 때 미리 받기까지는 466,104 B 대신 433,132 B를 받는다.
    배포 때 열린 9.0.32 이하 탭은 아직 받지 않은 한글만 든 KR 조각의 글자를 새로 고칠 때까지 기기 글꼴로 그린다(릴리스 메모 줄).
    업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
    [위험](../design/app-hangul-pretendard-2026-11-02.md#7-위험),
    [QA 라운드](../design/app-hangul-pretendard-2026-11-02.md#6-qa-라운드)
- **Phase 6 6B(2026-11-02 배포 뒤, 9.0.32 / v805, App만):** App을 `app`으로 배포했다(Release 41347347201, PR #557 squash
  `3ea689b9`, App `dff554a2` → `e19b7085`, checkpoint artifact 13099442949). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고,
  remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: YouTube 시작의 중립 정리 둘(6B-1 새 시작 장부 `src/youtube/start-ownership.ts`가 시작 주인들이 `player.ts`에
  등록한 살아 있는 질의를 물을 때마다 읽어 답함, 6B-2 여덟 모듈의 시작 소유 독자 24곳이 그 장부에 묻고 `isYouTubeZeroStartSyncOwned`
  (`src/youtube/zero-start-ownership.ts`)와 런타임 다리의 복구 훅 둘이 지워짐)과 그 장부와 독자를 지키는 CHECK 12 후속 둘(가드만)이다.
  화면, 소리, 와이어, 타이머 이름, 로그 줄, 준비 이벤트는 그대로이고(T0a 골든과 T0b 참값표가 바이트 그대로 통과), 계약 표지, forward
  floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, 시스템 오디오 코드, 글꼴과
  CSS, 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, 앱 한글 Pretendard가 9.0.33 / v806으로(2026-11-02 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱
    업데이트가 나가면 그다음 번호). 6B만 혼자 되돌릴 수 있는 것(squash `3ea689b9` 하나를 되돌림)은 다음 App 업데이트가 머지되기 전까지였다(6B 보고서는 6C-1 라우터가 6B-1 장부
    claim으로 갈리는 6C를 적음, 계획). 그보다 먼저 9.0.33이 2026-11-02 12:59 KST에 머지돼(`4faf38d9`) 그 창은 닫혔다. 이제는 가장 최근 main 위에서 새 `agent/` 갈래로 6B의 변경을 거꾸로 되돌리고 다음 SemVer·epoch, 전체 게이트,
    App 릴리스, 기록으로 앞으로 되돌린다(9.0.33은 YouTube 시작 코드를 건드리지 않았고, 9.0.34의 6C와 9.0.35의 6D는 6B의 장부와 그 독자가 있는 파일을 다시 바꿨으므로 그 위에서 다시 맞춤[추론]). 와이어와 프레임 시각이 같아 되돌린 빌드와 9.0.32 이상은 같은 방에서 그대로 함께 쓴다. 6B
    커밋들이 CHECK 12 규칙·기준치와 레지스트리 RO-02를 같은 커밋에서 옮겼으므로 되돌리면 함께 돌아오고, 6B-2를 되돌리면 CHECK 12
    후속 둘도 함께 되돌린다(보고서 '되돌리기'). 6B의 머지(2026-11-02 05:21 KST)로 아래 9.0.31 항목과 6A 항목의 혼자 되돌리기 창은 닫혔다.
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13099442949, 9.0.31 / v804 `ba28943e`의 App
    `dff554a2`, 빌드 804)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v805 이상을 받은 클라이언트에 낮은 epoch v804를 돌려주고 위 9.0.33 항목의 한글 면, 9.0.34 항목의 6C·라이트 두 증분, 9.0.35 항목의 6D, 9.0.36 항목의 공개 페이지 글꼴 열차, 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차도 함께 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는
    App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 가장 최근 main 위에서 6B의 변경을 되돌리는 §1의 다음 번호 이상의 앞으로
    고치기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.31 ~ 9.0.27 항목의 checkpoint App으로 손으로 되돌리면 6B, 9.0.33, 9.0.34, 9.0.35, 9.0.36, 9.0.37도
    함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.31)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 YouTube 시작이나 시작
    소유 독자를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지
    않았고(recovery job skipped), 그 결함을 처음 볼 블라인드 배포 직후 확인은 오너가 자리에 없어 아직이다(§2 6B 절, 9.0.41의 기록까지도 아직).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.32도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.31은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 없다. 업데이트 창이 한 번 뜬다. 처음 받는 코드가 9.0.31보다 gzip 기준 JS 35 B, 전체 33 B 작다(진입 청크
    raw는 254 B 큼).
    [보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
    [혼합 버전](../design/phase6-6b-start-ledger-readers-2026-11-01.md#혼합-버전),
    [QA 라운드](../design/phase6-6b-start-ledger-readers-2026-11-01.md#qa-라운드)
- **앱 글꼴 줄 상자 굽기와 탭 제목 한 기준선(2026-11-01 배포 뒤, 9.0.31 / v804, App만):** App을 `app`으로 배포했다(Release
  41315218029, PR #555 squash `ba28943e`, App `50e0527d` → `dff554a2`, checkpoint artifact 13086827457). PRO room은 R4의
  `e7657f88`(`683074bc`, 아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer
  API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 앱 시트가 쓰는 Inter와 Noto Sans KR·JP·SC·TC 면 440개가 앱의 줄
  상자를 `hhea`와 OS/2 typo 값에 구운 `fonts/app/`의 사본으로 바뀌었고(시트의 기술자 넷은 그대로, 안 K), `css/style.css`의 탭
  머리에서 재생목록 전환 단추가 제목 줄만큼 자리를 차지하고 삭제 모드가 그 줄을 지키며 두 번째 재생목록 번호가 이름 기준선에
  앉는다. 입력 글꼴(`fonts/inter`, `fonts/noto/`)은 저장소에 그대로이고 소개와 사이트맵은 JP·SC·TC 원본을 계속 쓴다. 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, YouTube 시작과
  시스템 오디오 코드, npm 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST, 위 항목), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱
    업데이트가 나가면 그다음 번호). 이 열차만 혼자 되돌릴 수 있는 것(squash `ba28943e` 하나를 되돌림)은 다음 App 업데이트(6B)가
    머지되기 전까지였고, 6B가 2026-11-02 05:21 KST에 머지돼(`3ea689b9`) 그 창은 닫혔다. 이제는 가장 최근 main 위에서 새 `agent/` 갈래로 앞으로 고친다(다음 SemVer·epoch, 전체 관문, App
    릴리스, 기록). 위 9.0.33 항목이 같은 KR 시트, 구운 KR 사본, `font-metrics.ts`를 바꿨으므로 굽기를 되돌리는 변경은 9.0.33 위에서 다시 맞춘다(9.0.34와 9.0.35는 글꼴과 줄 상자를 건드리지 않음). 입력 글꼴이 저장소에 그대로라 내려받기가 필요 없고, 되돌린 시트는 다시 입력을 가리키며(9.0.30과 같은 바이트라
    같은 내용 해시 주소) 빌드가 Inter·KR 입력 127개를 다시 내보낸다. 되돌리면 아이폰의 줄 상자가 9.0.30처럼 되고(15px 한글 줄 약
    20px, 재생목록 탭 제목이 다시 높음) Chromium은 그대로다. 탭 머리 증분만 되돌리려면 `93db426e`, `ddec0b09`의 diff와 그 시험을
    함께 되돌린다. 글꼴과 CSS는 기기 안의 그리기뿐이라 되돌린 빌드와 9.0.31 ~ 9.0.41은 같은 방에서 그대로 함께 쓴다(보고서 §10).
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13086827457, 9.0.30 / v803 `3c098e9d`의 App
    `50e0527d`, 빌드 803)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v804 이상을 받은 클라이언트에 낮은 epoch v803을 돌려주고 위 9.0.32 항목의 6B, 9.0.33 항목의 한글 면, 9.0.34 항목의 6C와 라이트 두 증분, 9.0.35 항목의 6D, 9.0.36 항목의 공개 페이지 글꼴 열차, 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차도 함께 빼므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는
    App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 가장 최근 main 위에서 이 열차의 변경을 되돌리는 §1의 다음 번호 이상의
    앞으로 고치기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.30 ~ 9.0.27 항목의 checkpoint App으로 손으로 되돌리면 이
    열차도 함께 빠진다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.30)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 글꼴 그리기, 줄 상자, 탭
    머리를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 블라인드 배포 직후 확인은 일부만 했다: 2026-11-02 06:43 KST 오너의 아이폰 화면 사진에서 재생목록이 여럿일 때 탭 제목 넷이
    한 높이였고(재생목록 빼기 다른 탭 0.00 px, 출시 Chromium과 같음), 줄 높이, 번호 '2', 기준선, iOS 버전, 제목 줄이 큰 언어는 아직이다(§2 9.0.31 절, 9.0.41에서 함).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.31도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.30은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: iOS·macOS Safari 17 이상에서 `line-height: normal`인 줄이 Chromium과 같은 높이가 된다(15px 한글 줄 약 20 →
    18px, 28px 제목 39 → 34px, 재생목록이 여럿일 때 탭 제목 넷이 한 기준선). 모든 브라우저에서 제목 줄이 36px보다 큰 14개 언어는
    휴대폰·태블릿 폭에서 재생목록 제목이 0.5 ~ 4px 내려오고 머리가 그만큼 커지며, 나머지 28개 언어의 Chromium 화면은 그대로다.
    배포 때 열린 9.0.29·9.0.30 탭은 아직 받지 않은 Inter·KR 조각의 글자를 새로 고칠 때까지 기기 글꼴로 그린다. 앱이 쓰는 글꼴 조각을
    한 번 다시 받는다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
    [위험](../design/app-font-baked-metrics-2026-11-01.md#7-위험),
    [QA 라운드](../design/app-font-baked-metrics-2026-11-01.md#6-qa-라운드)
- **Phase 6 6A(2026-11-01 배포 뒤, 9.0.30 / v803, App만):** App을 `app`으로 배포했다(Release 41237978646, PR #550 squash
  `3c098e9d`, App `f9c684cb` → `50e0527d`, checkpoint artifact 13055689762). PRO room은 R4의 `e7657f88`(`683074bc`, 아래 항목)이고,
  remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의
  버전 그대로다. 바뀐 것: YouTube 시작의 중립 정리 넷(6A-1 다른 모듈이 시작 타이머를 이름 대신 그 주인에게 묻기, 6A-2 겹친 직접
  지우기 둘 삭제, 6A-3 시작 시간 값의 집 `src/youtube/constants.ts`, 6A-4 여섯 복원 루프가 쓰는 검증 복원 하나
  `src/youtube/iframe-audio.ts`)과 R4-Q3 주석(`src/pro-room/snapshot.ts`)이다. 화면, 소리, 와이어, 타이머 이름, 로그 줄은 그대로이고
  (T0a 골든과 고정 행이 그대로 통과), 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장
  키, 신호와 중계 프레임 모양, 시스템 오디오 코드, 의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기이고, 굽기와 탭 제목이 9.0.31 / v804로(2026-11-01 23:17 KST, 위 항목), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST, 위 항목), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱
    업데이트가 나가면 그다음 번호). 6A만 혼자 되돌릴 수 있는 것은 6B가 머지되기 전까지였고, 6B가 2026-11-02 05:21 KST에 머지돼 그 창은 닫혔다(6B 장부가 6A-1의 소유자 질의와 6A-3의
    상수를, 6C-2가 6A-4의 `iframe-audio.ts`를, 6D-1이 6A-3의 1,800 ms와 120 ms × 8을 씀, 계획). 이제는 6A부터 가장 최근 열차까지
    새 `agent/` 갈래에서 거꾸로 되돌리고 다음 SemVer·epoch, 전체 게이트, App 릴리스, 기록으로 앞으로 되돌린다. 와이어와 프레임
    시각이 같아 되돌린 빌드와 9.0.30 이상은 같은 방에서 그대로 함께 쓴다. 6A 커밋들이 가드 기준치(CHECK 5, 11, 12)와 레지스트리(RO-02,
    RO-03, RO-12)를 같은 커밋에서 옮겼으므로 되돌리면 함께 돌아온다(보고서 '되돌리기').
  - 급할 때의 Cloudflare App 되돌리기: 대상은 이 릴리스의 checkpoint App(artifact 13055689762, 9.0.29 / v802 `c4667abc`의 App
    `f9c684cb`, 빌드 802)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). v803을 받은 클라이언트에 낮은 epoch v802를 돌려주므로 위 현재 경계 줄 (5)와 §2 9.0.29 절의 열린 항목('낮은 epoch로 가는
    App 손 되돌리기의 규칙', 결정 전)대로 명시적으로 검토한 CLI 되돌리기로만 하고, 급하지 않으면 6A부터 가장 최근 열차까지 거꾸로 되돌리는 §1의 다음 번호 이상의 앞으로
    되돌리기가 기본이다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 아래 9.0.29 ~ 9.0.27 항목의 checkpoint App으로 손으로 되돌리면 6A도
    함께 빠지고, 이 항목과 그 항목들의 손 되돌리기는 위 9.0.31 항목의 굽기와 탭 제목, 9.0.32 항목의 6B, 9.0.33 항목의 한글 면, 9.0.34 항목의 6C와 라이트 두 증분, 9.0.35 항목의 6D, 9.0.36 항목의 공개 페이지 글꼴 열차, 9.0.37 항목의 7A·아이폰 복귀·입력칸 열차, 9.0.38 항목의 오너의 UI 정리 열차, 9.0.39 항목의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40 항목의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41 항목의 7C 열차도 함께 뺀다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App(9.0.29)을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 YouTube 시작이나 iframe
    소리 복원을 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지
    않았고(recovery job skipped), 그 결함을 처음 볼 블라인드 배포 직후 확인은 오너가 자리에 없어 아직이다(§2 6A 절).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.30도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.29는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 없다. 업데이트 창이 한 번 뜬다. 처음 받는 코드가 9.0.29보다 gzip 기준 JS 144 B, 전체 141 B 작다.
    [보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
    [혼합 버전](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#혼합-버전),
    [QA 라운드](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#qa-라운드)
- **앱 글꼴 Inter·Noto 전환(2026-10-31 배포 뒤, 9.0.29 / v802, App만):** App을 `app`으로 배포했다(Release 41210993444, PR
  #548 squash `c4667abc`, App `89ad188d` → `f9c684cb`, checkpoint artifact 13045399758). PRO room은 R4의 `e7657f88`(`683074bc`,
  아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은
  9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: 앱 글꼴이 Pretendard에서 자체 호스팅 Inter 4와 Noto로 바뀌어 한국어와 영어 화면이
  같은 내용을 같은 글꼴로 그린다(모든 화면이 모든 Noto 면을 선언, 한국어 `locl` 없는 Noto Sans KR 조각, 일본어·중국어 글의
  판별 유지, CJK 94%). Pretendard 런타임과 서비스 워커의 선택 글꼴 묶음이 지워졌고(새 SW의 활성화가 옛 선택 글꼴 캐시를 지움),
  한가할 때 UI 언어의 자주 쓰는 조각을 미리 받으며, 파일 이름을 보여 줄 때 NFC로 합치고, Linux Chromium에서 계정 창의 두
  버튼은 힌팅 없이 그린다. 다른 HTML 입구와 OG 그림은 Pretendard 그대로이고 Pretendard 파일은 배포된 채다. 계약 표지, forward
  floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, 시스템 오디오 코드,
  npm 의존성은 바꾸지 않았다(새 제3자 자산은 글꼴 파일, §1 의존성·호환). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 앞으로 되돌리기(되돌리는 커밋, 새 패치, 더 높은 epoch)이고, Phase 6 6A가 9.0.30 / v803으로(2026-11-01
    05:17 KST, 위 항목), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST, 위 항목), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST, 위 항목), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목) 이미 나갔으므로 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). Pretendard 파일이 배포된 채이고 데이터, 바닥, Durable Object, D1 상태가 바뀌지
    않아 쉽다. 옛 선택 글꼴 캐시는 9.0.29가 지웠으므로 되돌린 앱은 Pretendard를 한 번 다시 받는다. 되돌리면 앱 글자가 9.0.28의
    글꼴 동작(Pretendard, 언어별 제목 자간, 파일 이름은 받은 그대로 보이기)으로 돌아온다. 저장·전송되는 이름과 통신 모양이 그대로라
    9.0.29와 되돌린 빌드는 같은 방에서 그대로 함께 쓴다.
  - 급할 때의 Cloudflare App 되돌리기: 보고서는 App Worker의 CLI 되돌리기를 클라이언트가 새 SW를 받기 전 처음 몇 분에만 쓰라고
    적는다(낮은 epoch 복원 금지). 그 대상은 이 릴리스의 checkpoint App(artifact 13045399758, 9.0.28 / v801 `aa7baad5`의 App
    `89ad188d`, 빌드 801)이고, 저장 최소 빌드 795 이상이라 `lower`가 필요 없으며 PRO는 그대로 둔다(그 App도 schemaVersion 2만
    읽음). 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는
    `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 App 버전은 git 출처가 없으므로 다음 수리
    릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 이 기록 때는 배포 뒤 처음 몇 분이 이미 지났으므로 지금 이
    대상으로 되돌리는 일도 아래 줄을 따른다.
  - 처음 몇 분 뒤의 손 되돌리기: 위 checkpoint App(v801)과 아래 9.0.28과 9.0.27 항목의 손 되돌리기(9.0.28의 보류 SFU 대체
    되돌리기 조건이나 9.0.27의 공유 다섯 번 확인이 실패할 때, 그 checkpoint App 9.0.27 `e3457d38`이나 9.0.26 `b8dc4281`)는
    9.0.29의 글꼴 전환도 함께 빼고(9.0.30 ~ 9.0.41이 나간 뒤로는 6A, 굽기·탭 제목, 6B, 한글 면, 6C와 라이트 두 증분, 6D, 공개 페이지 글꼴 열차, 7A·아이폰 복귀·입력칸 열차, 오너의 UI 정리 열차, 7B·숫자 고정폭·데모 단계 버튼 열차, 공개 페이지 한국어 자간·데모 단계 라벨 열차, 7C 열차도 함께 뺌) 낮은 epoch(v801, v800이나 v799)로 돌아간다. 보고서의 한계(처음 몇 분, 낮은 epoch 복원
    금지)와 hotfix-procedure의 명시적으로 검토한 CLI 되돌리기가 이 경우를 다르게 답하므로 결정 전이다(§2 9.0.29 절의
    열린 항목). 오너나 릴리스 담당이 정할 때까지 hotfix-procedure를 따른다: 급하지 않으면 그 증분만 빼는 §1의 다음 번호 이상의
    코드 되돌리기가 기본이고, 급하면 명시적으로 검토한 CLI 되돌리기로만 하며, 그 검토는 글꼴 전환이 함께 빠지고 v802를 이미
    받은 클라이언트에 낮은 epoch가 돌아가는 것을 함께 본다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers after a
    failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그 되돌림을 막지 않는다.
    다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는 HTTP만 보고 글꼴 그리기나 줄
    높이를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery
    job skipped), 그 결함을 처음 볼 배포 뒤 iPhone 확인과 기기 확인은 오너가 자리에 없어 아직이다(§2 9.0.29 절, 9.0.41의 기록까지도 아직, 그 iPhone 확인은 §2 9.0.31 절의 배포 직후 확인이 잇는다).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.29도 schemaVersion 1을 읽지 않으므로 PRO를 `ef882f7c`
    아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스 checkpoint의 9.0.24
    `dd820d37`이다(이 릴리스 checkpoint의 9.0.28은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 라틴·숫자·키릴·그리스 글자가 Inter, 한글이 Noto Sans KR로 그려진다(한글 한 글자 폭은 그대로, 글자는
    약 2 ~ 3% 작게). 일본어·중국어 화면의 한자는 약 6% 작다. 영문과 구두점이 1 ~ 9% 넓고 영어 제목은 제목 자간이 없어져 2 ~ 5%
    넓으며, 390px 휴대폰의 영어 설정에서 언어 설명이 두 줄이 된다. 재생 시간 자리 표시 `-:--`가 `0:00` 폭이 된다. 처음 보는 드문
    한글 음절은 그 조각이 올 때까지 잠깐 기기 글꼴로 보인다. 맥에서 올린 파일 이름(NFD)이 합쳐진 한글로 보인다. 어느 면도 그리지
    않는 드문 기호(`☺ ℹ ∼ ◈ ‣` 등)는 한국어와 영어 화면에서 여전히 다른 기기 글꼴로 그려진다. Linux Chromium에서 계정 창의
    로그아웃·계정 삭제 글자가 힌팅 없이 그려진다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
    [위험](../design/app-font-inter-noto-2026-10-31.md#7-위험),
    [QA 라운드](../design/app-font-inter-noto-2026-10-31.md#6-qa-라운드)
- **App 9.0.28 열차(2026-10-31 배포 뒤, 9.0.28 / v801, App만):** App을 `app`으로 배포했다(Release 41160043955, PR #545
  squash `aa7baad5`, App `e3457d38` → `89ad188d`, checkpoint artifact 13025994464). PRO room은 R4의 `e7657f88`(`683074bc`,
  아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API
  `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: PRO 시스템 오디오 공유자가 LAN-direct 대상이 있는 공유의 SFU
  발행을 LAN-direct 시도와 같은 차례에 송신기 트랙 없이(미디어 보류) 시작하고, LAN-direct가 증명되면 그 발행을 멈추며,
  실패하면 트랙을 붙여 그 서술자를 커밋한다. LAN-direct가 실패한 순간 보류 대체를 이미 잃었으면 9.0.27처럼 보통 발행 하나와
  그 커밋이다(릴리스 오너 결정, 오너가 되돌릴 수 있음). LAN-direct가 성공한 공유도 미디어 없는 Realtime 발행 세션 하나를
  잠깐 연다(오너가 받아들임). 재생목록 현재 행의 재생·일시정지 아이콘이 커지고 로딩 고리가 바깥 13px·선 2px이 되며, PRO
  업로드 행에 임시 번호가 붙고 고리가 아이콘 칸으로 가며 올라가는 행이 업로드 행 맨 위에 선다. 계약 표지, forward floor, 새
  바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, 청취자 코드, 업로드 큐,
  의존성은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. 글꼴 전환이 9.0.29 / v802로(2026-10-31 23:39 KST),
    Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST) 이미 나갔으므로(위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면
    공유자는 다시
    LAN-direct가 실패한 뒤에야 SFU 발행을 시작하고(LAN-direct가 성공한 공유는 Realtime 세션을 열지 않음), 재생목록 현재 행
    아이콘은 예전 크기(재생 18px, 일시정지 16px), 업로드 행은 번호 없이 번호 칸에 고리를 둔 예전 모양으로 돌아온다. 재생목록을
    지키려면 SFU 증분만 빼는 코드 되돌리기를 한다. 청취자 코드와 커밋 모양이 그대로라 9.0.28과 되돌린 빌드 사이도 예전처럼
    구독하고, 어느 쪽이든 SFU가 안전한 끝이다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint App(artifact 13025994464, 9.0.27 / v800 `23f29283`의 App
    `e3457d38`, 빌드 800)으로 할 수 있다(9.0.29의 글꼴 전환, 9.0.30의 6A, 9.0.31의 굽기와 탭 제목, 9.0.32의 6B, 9.0.33의 한글 면, 9.0.34의 6C와 라이트 두 증분, 9.0.35의 6D, 9.0.36의 공개 페이지 글꼴 열차, 9.0.37의 7A·아이폰 복귀·입력칸 열차, 9.0.38의 오너의 UI 정리 열차, 9.0.39의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41의 7C 열차도 함께 빠지고 낮은 epoch v800이 돌아오므로 위 현재 경계 줄
    (5)대로 명시적으로 검토한 CLI 되돌리기로만, 위 9.0.29 항목). 저장 최소 빌드 795 이상이라 `lower`가 필요 없고 PRO는
    그대로 둔다(그 App도
    schemaVersion 2만 읽음). 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을
    더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). 보류
    대체의 되돌리기 조건(보고서 '되돌리기'): 배포 직후 확인 (2)나 (3)의 공유에서 청취자에 `Subscription to generation N ready`가
    있는데 소리가 들리지 않으면(트랙 없이 협상한 뒤 늦게 RTP가 시작되는 push 트랙을 Cloudflare가 전달하지 않음) 이 증분을
    되돌린다. 9.0.27의 공유 다섯 번 확인이 실패하면 되돌릴 App은 아래 9.0.27 항목의 checkpoint App(9.0.26 `b8dc4281`)이다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는
    HTTP만 보고 시스템 오디오 공유나 재생목록 그리기를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다.
    그때는 [보고서의 실패 처리](../design/app-9-0-28-train-2026-10-31.md#실패하면-배포-직후-확인)대로 위 급할 때의
    되돌리기를 손으로 한다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 그 결함을 처음 볼 블라인드
    배포 직후 확인은 오너가 자리에 없어 아직이다(§2 9.0.28 절, 9.0.35의 배포 기록까지도 아직).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.28도 schemaVersion 1을 읽지 않으므로 PRO를
    `ef882f7c` 아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스
    checkpoint의 9.0.24 `dd820d37`이다(이 릴리스 checkpoint의 9.0.27은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 재생목록 현재 행의 재생 삼각형(18 → 20px)과 일시정지 막대(16 → 18px, 조금 넓게)가 커지고, 로딩
    고리는 바깥 약 14.8 → 13px로 작아지며 선은 1.73 → 2px로 굵어진다. PRO 방에서 파일을 올리는 동안 업로드 행이 확정된 행
    다음 번호를 회색으로 보이고 고리가 출처 아이콘 자리에 있으며, 지금 올라가는 파일이 업로드 행 맨 위에 선다(번호는 이
    기기의 예상). 펼친 YouTube 재생목록의 재생 중인 하위 행은 예전 크기 그대로다. PRO 시스템 오디오에서 LAN-direct가 안 붙어
    SFU로 끝나는 공유는 공유자 쪽 커밋과 첫 RTP가 대략 min(F, P) 이르다(하네스, 기기 미확인). 드물게 1분 안에 공유를 여러 번
    되풀이한 뒤 SFU가 필요한 공유가 실패 알림으로 끝날 수 있다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
    [섞인 버전](../design/app-9-0-28-train-2026-10-31.md#섞인-버전),
    [QA 라운드 6](../design/app-9-0-28-train-2026-10-31.md#6-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포-공개-확인과-drift-audit-2026-10-31)
- **App 9.0.27 열차(2026-10-31 배포 뒤, 9.0.27 / v800, App만):** App을 `app`으로 배포했다(Release 41115623163, PR #536
  squash `23f29283`, App `b8dc4281` → `e3457d38`, checkpoint artifact 13005387697). PRO room은 R4의 `e7657f88`(`683074bc`,
  아래 항목)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API
  `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: PRO 시스템 오디오 LAN-direct의 두 끝이 (로컬 host, 상대 prflx)
  원래 쌍을 통계에서 이 경로에 더한 mDNS host 후보로 정제된 host→host 쌍으로만 증명하고 그 전에는 기존 증명 창 안에서
  pending으로 둔다(Standard 방의 정제 검사를 옮긴 `src/network/ice-selected-pair.ts`). 두 끝의 쌍 확인 줄과 SFU 청취자의
  구독 단계 줄이 info로 는다(IP, 포트, mDNS 이름, 전체 id 없음). 한 끝이 LAN 후보 없이 ICE 수집을 끝낸 경로는 그때
  끝난다(`no-lan-candidate`, 기존 close 'fallback' 신호, 새 타이머 없음). 휴대폰·태블릿 채팅 시트의 Tab 순환이 숨은 고정
  공지를 건너뛰고, 숨거나 지워지는 채팅 내용의 포커스가 `#chat-drawer`에 남는다. 화면, 계약 표지, forward floor, 새 바닥,
  D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 신호와 중계 프레임 모양, 의존성은 바꾸지 않았다. 이
  항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. App 9.0.28 열차가 9.0.28 / v801로(2026-10-31
    11:29 KST), 글꼴 전환이 9.0.29 / v802로(같은 날 23:39 KST), Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST) 이미 나갔으므로(위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그
    전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 iPhone Safari
    청취자는 다시 정제되지 않은 host→prflx 쌍을 첫 판독에서 거절해 SFU로 가고, LAN 후보 없이 수집을 끝낸 경로는 다시 공유자의
    증명 창까지 기다리며, 새 진단 줄이 없어지고, 채팅 포커스는 9.0.26 동작으로 돌아온다. 9.0.27과 되돌린 빌드 사이의
    LAN-direct는 보고서의 섞인 버전대로 가고, 어느 쪽이든 SFU가 안전한 끝이다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint App(artifact 13005387697, 9.0.26 / v799 `cbbc56d9`의 App
    `b8dc4281`, 빌드 799)으로 할 수 있다(9.0.28, 9.0.29의 글꼴 전환, 9.0.30의 6A, 9.0.31의 굽기와 탭 제목, 9.0.32의 6B, 9.0.33의 한글 면, 9.0.34의 6C와 라이트 두 증분, 9.0.35의 6D, 9.0.36의 공개 페이지 글꼴 열차, 9.0.37의 7A·아이폰 복귀·입력칸 열차, 9.0.38의 오너의 UI 정리 열차, 9.0.39의 7B·숫자 고정폭·데모 단계 버튼 열차, 9.0.40의 공개 페이지 한국어 자간·데모 단계 라벨 열차, 9.0.41의 7C 열차도 함께 빠지고 낮은 epoch v799가 돌아오므로 위 현재 경계
    줄 (5)대로 명시적으로 검토한 CLI 되돌리기로만, 위 9.0.29 항목). 저장 최소 빌드 795 이상이라 `lower`가 필요 없고 PRO는
    그대로 둔다(그 App도
    schemaVersion 2만 읽음). 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을
    더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)).
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는
    HTTP만 보고 시스템 오디오 공유나 채팅 포커스를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다.
    그때는 [보고서의 실패 처리](../design/app-9-0-27-train-2026-10-30.md#실패하면-배포-직후-확인)대로 위 급할 때의
    되돌리기를 손으로 한다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 그 결함을 처음 볼 블라인드
    배포 직후 확인은 오너가 자고 있어 아침으로 미뤘다(§2 9.0.27 절, 9.0.35의 배포 기록까지도 아직).
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.27도 schemaVersion 1을 읽지 않으므로 PRO를
    `ef882f7c` 아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스
    checkpoint의 9.0.24 `dd820d37`이다(이 릴리스 checkpoint의 9.0.26은 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 화면은 그대로다. 같은 Wi-Fi의 iPhone Safari 청취자는 정제가 공유자의 증명 시한 안에 오면
    LAN-direct로 갈 수 있고(운영 미확인), LAN-direct가 되지 않을 때는 SFU 대체가 최대 약 1초 늦어질 수 있으며(오너가
    받아들임), 한 끝이 LAN 후보를 하나도 보내지 못하면 수집이 끝나는 순간 SFU로 간다. 키보드와 화면 낭독기의 포커스가
    채팅 안에 남는다. 업데이트 창이 한 번 뜬다.
    [보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
    [섞인 버전](../design/app-9-0-27-train-2026-10-30.md#섞인-버전),
    [QA 라운드 6](../design/app-9-0-27-train-2026-10-30.md#6-버전-올리기-로컬-전체-검사-pr-ci-자동-코드-리뷰-exact-main-ci-배포와-공개-확인-2026-10-31)
- **9.0.25 뒤의 PRO 전용 정리 릴리스(2026-10-30 배포 뒤, PRO 방 Worker만, App 9.0.26 / v799 그대로):** App 9.0.26의
  배포·기록 뒤에 PRO room만 `pro-room`으로 배포했다(Release 41044220520, PR #537 squash `683074bc`, PRO room `ef882f7c` →
  `e7657f88`(그 뒤 위 9.0.845 열차가 `6ec2b944`로 다시 배포했다), checkpoint artifact 12971063046). App은 9.0.26의 `b8dc4281`이었고(그 뒤 위 App 9.0.27 열차가 `e3457d38`로,
  App 9.0.28 열차가 `89ad188d`로, 글꼴 전환 9.0.29가 `f9c684cb`로, Phase 6 6A 9.0.30이 `50e0527d`로, 굽기와 탭 제목 9.0.31이 `dff554a2`로, Phase 6 6B 9.0.32가 `e19b7085`로, 앱 한글 Pretendard 9.0.33이 `047e6f68`로, 6C와 라이트 두 증분 9.0.34가 `b5278b0b`로, Phase 6 6D 9.0.35가 `6bba4c8e`로 다시 배포했다) remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 바뀐 것: PRO Worker가
  PRO 스냅샷 schemaVersion 2를 처음 보내는 PRO Worker 앞의 Worker가 `timingMode` 없이 저장한 대기 전환의 2999 ms 마감을
  zero-start로 읽지 않고, 그런 전환을 그대로 불러와 700 ms 앞섬의 예약 제어로 커밋한다(그 COMMIT이 scheduled-control을 적음).
  운영에서 닿는 변화는 그 COMMIT의 종류뿐이다: 남아 있을 수 있는 그런 전환은 마감이 이미 지나 prune이 모든 처리기 앞에서
  커밋하므로, 그 전환의 PREPARE 재전송이나 중복 ENDED 합치기에는 닿지 않는다(시험에서만 마감 전 그 기록이 PREPARE에
  scheduled-control을 적고 중복 ENDED를 합치지 않음). PRO CORS 허용
  목록이 `x-mxqr-pro-entry-policy`와 `x-mxqr-pro-playlist-slots`를 적지 않는다. 앱 SemVer, SW 캐시, 계약 표지, forward floor, 바닥,
  PRO 최소 빌드 요구 값, D1, 비밀, 바인딩, Wrangler 설정, 쓰는 저장 모양(대기 전환과 outbox 기록, LAN-direct의 null)은 바꾸지
  않는다. 불러올 때 숫자 LAN-direct `liveExpiresAt`을 null로 바꾸는 변환은 남긴다. 이 항목은 위 현재 경계 줄을 따르고 새 경계를
  더하지 않는다.
  - 기본은 런타임 변경(`cloudflare/pro-room-worker.ts`)을 되돌려 `pro-room`으로 다시 내는 코드 되돌리기다. SemVer와 SW 캐시를
    올리지 않는다.
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint(artifact 12971063046, dispatch 때 live였던 PRO Worker: PRO 스냅샷
    schemaVersion 2를 처음 보내는 PRO Worker, 머지 `0e5a9b87`, PRO 버전 `ef882f7c`)로 할 수 있다. App이 그대로라 `lower`가 필요 없다. 그 Worker는 이
    Worker가 쓴 기록을 그대로 읽고(같은 바이트, 고정 v2 기록 행이 그 Worker 코드와 이 Worker 양쪽에서 통과) 2999 ms도 읽으며 두
    머리글 이름을 허용한다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.pro-room.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한
    줄을 더한다. 그 버전은 git 출처가 없으므로 다음 App 릴리스는 부분 게이트가 PRO에서 막고 다음 수리 릴리스는 `all`이다
    ([운영](../hotfix-procedure.md#normal-hotfix)). 그 `all`은 출처 없는 PRO 때문에 PRO, Signaling, App의 자동 복구가 없으므로 손
    되돌리기를 준비한 뒤에 dispatch한다.
  - 실패한 `pro-room` 실행의 자동 복구: PRO 방 배포 뒤 단계(PRO 방 smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 PRO room을 되돌린다. 위와 같은 이유로 안전하다. PRO 방 smoke는 bootstrap 카나리아 둘과
    익명 스냅샷 401만 보므로 CORS preflight와 저장 전환 종류의 결함은 커밋 표지까지 가고 이 복구는 돌지 않는다. 그때는 위 급할
    때의 되돌리기를 손으로 한다. 평가 단계가 실패해 대비 목록이 PRO를 건너뛰면 이 Worker가 실패 표시인 채 남는다. 쓰는 모양이 같아
    안전하고 앞으로 고친다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 그 결함을 처음 볼 배포 직후 확인은
    오너가 자고 있어 다음 날 아침의 늦은 확인으로 미뤘다(§2 R4 항목).
  - 그 PRO Worker 아래로는 위 현재 경계 줄 (8)대로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내린다. 이 릴리스가
    그 둘을 바꾸지 않는다(현재 경계 줄 (5)).
  - 사용자가 알아챌 변화: 없다. 업데이트 창도 없다. 남아 있을 가능성이 낮은 그 앞 Worker의 대기 전환 하나는 그 한 번만 배운
    시작 앞섬 없이 시작한다. 9.0.24 이하 로컬 개발 빌드로 운영 PRO API를 부르는 개발자만 preflight 실패를 본다.
    [보고서의 되돌리기](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#되돌리기),
    [혼합 버전](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#혼합-버전),
    [QA 라운드 5](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#5-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포와-공개-확인-2026-10-30)
- **App 9.0.26 열차(2026-10-30 배포 뒤, 9.0.26 / v799, App만):** App을 `app`으로 배포했다(Release 41001009672, PR #534
  squash `cbbc56d9`, App `b4e8fc56` → `b8dc4281`, checkpoint artifact 12953960262). PRO room은 R2의 `ef882f7c`(`0e5a9b87`.
  그 뒤 위 PRO 전용 정리 릴리스가 `e7657f88`로 다시 배포했다)이고,
  remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22
  `71f5b96c`의 버전 그대로다. 바뀐 것: PRO 시스템 오디오 LAN-direct가 경로마다 제안 하나로 협상하고(탐색 채널과 트랙 없는
  오디오 송신기, 응답 2초와 그 뒤 양쪽 증명 1초, 공유자는 양쪽 증명 뒤에만 `replaceTrack`으로 소리를 붙이고 수신자는
  `publisher-track-attached` 뒤에만 재생), 휴대폰·태블릿 채팅 시트의 보이는 닫기(X)와 42개 언어의 `chat.close`가 없다.
  계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 중계 프레임
  모양은 바꾸지 않았다. 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. App 9.0.27 열차가 9.0.27 / v800으로(2026-10-31
    04:31 KST), App 9.0.28 열차가 9.0.28 / v801로(같은 날 11:29 KST), 글꼴 전환이 9.0.29 / v802로(같은 날 23:39 KST), Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST) 이미 나갔으므로(위
    항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 LAN-direct는 9.0.25의 두 왕복(탐색 뒤 미디어 재제안, 시도 전체 2초 마감)으로, 채팅 시트에는 X가
    돌아온다. 그 사이 9.0.26과
    되돌린 빌드 사이의 LAN-direct는 경로 없이 SFU로 간다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint App(artifact 12953960262, 9.0.25 / v798 `b8ae59e7`의 App
    `b4e8fc56`, 빌드 798)으로 할 수 있다. 저장 최소 빌드 795 이상이라 `lower`가 필요 없고 PRO는 그대로 둔다(그 App도
    schemaVersion 2만 읽음). 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고
    (`--config cloudflare/wrangler.app.toml`, message는 `Rollback: <이유>`), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을
    더한다. 그 App 버전은 git 출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)).
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 공개 경계, Standard HTTPS)는
    HTTP만 보고 시스템 오디오 공유나 채팅 시트를 거치지 않으므로 그 결함은 커밋 표지를 지나고 이 복구는 돌지 않는다.
    그때는 [보고서의 실패 처리](../design/app-9-0-26-train-2026-10-30.md#실패하면-배포-직후-확인)대로 위 급할 때의
    되돌리기를 손으로 한다. 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 배포 직후 확인(보고서 QA
    라운드 5)에서 공유가 모두 SFU로 소리를 냈고(기준상 안전한 끝) 채팅 시트가 통과해 손 되돌리기도 하지 않았다.
  - PRO와 9.0.22 아래 App: 위 현재 경계 줄 (5), (8), (9)대로다. 9.0.26도 schemaVersion 1을 읽지 않으므로 PRO를
    `ef882f7c` 아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친 순서로만 내리며, 그 (a)의 App은 9.0.25 릴리스
    checkpoint의 9.0.24 `dd820d37`이다(이 릴리스 checkpoint의 9.0.25는 schemaVersion 1을 읽지 않음).
  - 사용자가 알아챌 변화: 같은 Wi-Fi의 PRO 시스템 오디오가 LAN-direct로 갈 수 있게 했지만 배포 직후 확인에서 iPhone
    Safari 청취자는 여전히 SFU였다(§2 LAN-direct 항목). 휴대폰·태블릿 채팅 시트 왼쪽 위의 X가 없다. 업데이트 창이 한 번
    뜬다.
    [보고서의 되돌리기](../design/app-9-0-26-train-2026-10-30.md#되돌리기),
    [섞인 버전](../design/app-9-0-26-train-2026-10-30.md#섞인-버전),
    [QA 라운드 5](../design/app-9-0-26-train-2026-10-30.md#5-버전-올리기-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30)
- **PRO 스냅샷 schemaVersion 1 받기를 그만둔 App 9.0.25(2026-10-30 배포 뒤, 9.0.25 / v798, App만):** 위 현재 경계 줄
  (6)의 PRO Worker가 배포·기록된 뒤에 App을 `app`으로 배포했다(Release 40964572017, PR #532 squash `b8ae59e7`, App
  `dd820d37` → `b4e8fc56`, checkpoint artifact 12938145012). PRO room은 R2의 `ef882f7c`(`0e5a9b87`. 그 뒤 위 PRO 전용 정리
  릴리스가 `e7657f88`로 다시 배포했다)이고, remote-share
  `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`은 9.0.22 `71f5b96c`의 버전
  그대로다. 바뀐 것: App이 PRO 스냅샷 schemaVersion 1을 거절하고 모든 스냅샷 답에 `passwordRequired`와
  `playlistSlots`를 요구한다. 관리자 목록 답은 `{ administrators }`만 받고, bootstrap은 모든 상태에서
  `passwordRequired`를 요구한다. 시작 종류는 COMMIT의 `timingMode`로만 읽어 종류를 싣지 않은 transition COMMIT은 699 ms
  앞섬이어도 예약 제어로 시작하고, 하트비트 스냅샷이나 재조정이 COMMIT보다 먼저 준비된 checkpoint를 내려놓으면 그
  PREPARE의 종류로 시작한다(의도한 동작 변화). live LAN-direct의 숫자 `liveExpiresAt`을 거절해 그것을 실은 하트비트,
  `/system-audio` 상태, commit, lease 하트비트 답은 `INVALID_RESPONSE`다. PRO 요청에 opt-in 머리글 둘
  (`X-MXQR-Pro-Entry-Policy`, `X-MXQR-Pro-Playlist-Slots`)을 보내지 않는다. 일반방 게스트는 SESSION_FULL과
  OPERATOR_TOAST를 `i18nKey`로만 읽는다. 전송 계층은 은퇴한 PRO 개발자 신호 프레임을 읽지 않는다. Production Release의
  PRO 최소 빌드 요구 값을 다시 비웠다(§3). 받는 쪽만 좁혀 새 바닥은 없다: 상대는 (6)의 PRO Worker와, `i18nKey`를 싣는
  바닥 795 이상의 일반방 방장이다. Worker, 계약 표지, forward floor, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 모양은
  바꾸지 않는다(App Worker는 주석 하나).
  - 기본은 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. App 9.0.26 열차가 9.0.26 / v799로(같은 날 13:08 KST), App
    9.0.27 열차가 9.0.27 / v800으로(2026-10-31 04:31 KST), App 9.0.28 열차가 9.0.28 / v801로(같은 날 11:29 KST), 글꼴 전환이 9.0.29 / v802로(같은 날
    23:39 KST), Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST) 이미 나갔으므로(위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호).
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint App(artifact 12938145012, 9.0.24 / v797 `78ec56f5`의 App
    `dd820d37`. 9.0.22 이상이라 두 스키마를 모두 읽음)으로 할 수 있다. 바닥 795 이상이라 `lower`가 필요 없다. 이미 열린 9.0.25 탭은 새로 고칠 때까지 남는다.
  - 실패한 `app` 실행의 자동 복구: App을 checkpoint로 되돌린다. 위와 같은 이유로 안전하다. Worker 호환 바닥 평가가 실패하면
    대비 목록이 App을 건너뛰어 9.0.25 App이 실패 표시인 채 live로 남는다. (6)의 PRO Worker와 짝이 맞는 의도한 상태라
    안전하고 앞으로 고친다. 다만 `app`의 배포 뒤 smoke(App generation, 익명 계정 경계, PRO 방 smoke의 health·bootstrap
    카나리아 둘·익명 스냅샷 401, Standard HTTPS)는 HTTP만 보고 9.0.25 파서로 PRO 답을 읽지 않으므로, 9.0.25가 실제
    schemaVersion 2 스냅샷, 하트비트, 관리자, 시스템 오디오 답을 거절하는 결함(9.0.25 탭의 모든 PRO 방이 깨짐)은 커밋
    표지까지 가고 이 복구는 돌지 않는다. 그 결함은 배포 직후 확인이 처음 보고, 그때는
    [그 실패 처리](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#실패하면-배포-직후-확인)대로 위 급할 때의 Cloudflare
    되돌리기를 손으로 하고(저장 바닥이 795인 동안 `lower` 없음) PRO Worker는 그대로 두며, §1을 덮어쓰고 이력에 한 줄을
    더한다. 그 App 버전은 `Rollback:` 메시지라 git 출처가 없으므로 다음 수리 릴리스는 `all`이다
    ([운영](../hotfix-procedure.md#normal-hotfix)). 이 릴리스는 성공해 그 복구는 돌지 않았고(recovery job skipped), 배포
    직후 확인(보고서 QA 라운드 5)에 실패가 없어 손 되돌리기도 하지 않았다.
  - PRO Worker는 위 현재 경계 줄 (8)대로 (6)의 PRO Worker 아래로 손으로 되돌리지 않고, App을 795 아래로는 (9)의 합친
    순서로만 내린다. (6)의 PRO Worker가 불러올 때 숫자 LAN-direct를 null로 바꾸는 변환은 뒤의 PRO 정리에서도 지우지
    않는다. 그 뒤 한 번도 불러오지 않은 방은 숫자를 저장한 채 남고, 변환을 지우면 9.0.25 탭이 그 방의 하트비트 답 전체를
    버린다.
  - 사용자가 알아챌 변화: 하트비트 스냅샷이 COMMIT 프레임보다 먼저 온 기기의 zero-start가 다른 기기처럼 zero-start로
    시작한다(배운 시작 앞섬 적용). 나머지는 지금 운영의 PRO Worker와 바닥 위 방장이 보내지 않는 모양만 거절한다.
    [보고서의 되돌리기](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#되돌리기),
    [혼합 버전](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#혼합-버전),
    [QA 라운드 5](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30)
- **번역 페이지 입구 열차 9.0.24(2026-10-30 배포 뒤, 9.0.24 / v797, App만):** App을 `app`으로 배포했다(Release 40929481142,
  PR #530 squash `78ec56f5`, App `dddfabe3` → `dd820d37`, checkpoint artifact 12921334051). PRO room은 R2의
  `ef882f7c`(`0e5a9b87`)이고, remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer
  API `2c275ad3`은 9.0.22 `71f5b96c`의 버전 그대로다. 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정,
  CORS, 저장 데이터 모양, 저장 키, 일반방 P2P 메시지와 App·Worker 사이의 요청·응답 모양은 바꾸지 않았다. 바뀐 것은 공개
  `/translate` 페이지(언어 기본값과 주소·로그인 복귀의 언어·문구, 지연 애널리틱스 로더, 로그인 취소·실패 한 줄), App 언어
  창의 번역 참여 링크 `href`, App과 페이지가 함께 쓰는 언어 맞추기 모듈(App의 동작은 그대로)뿐이다. 이 항목은 위 현재 경계
  줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기(forward revert)다. Phase 5.5 R3가 9.0.25 /
    v798로, App 9.0.26 열차가 9.0.26 / v799로, App 9.0.27 열차가 9.0.27 / v800으로, App 9.0.28 열차가 9.0.28 / v801로, 글꼴 전환이
    9.0.29 / v802로, Phase 6 6A가 9.0.30 / v803으로, 굽기와 탭 제목이 9.0.31 / v804로, Phase 6 6B가 9.0.32 / v805로, 앱 한글 Pretendard가 9.0.33 / v806으로, 6C와 라이트 두 증분이 9.0.34 / v807로, Phase 6 6D가 9.0.35 / v808로, 공개 페이지 글꼴 열차가 9.0.36 / v809로, 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로, 오너의 UI 정리 열차가 9.0.38 / v811로, 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로, 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로, 7C 열차가 9.0.41 / v814로 이미 나갔으므로(2026-10-30 07:18 KST와 13:08 KST, 2026-10-31 04:31 KST, 11:29 KST와 23:39 KST, 2026-11-01 05:17 KST와 23:17 KST, 2026-11-02 05:34 KST, 13:12 KST와 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST, 위 항목) 그
    릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 번역 페이지가 포르투갈어(브라질) 고정, 로더 없음,
    로그인 결과에 말이 없음으로 돌아가고 App 링크는 다시 늘 `/translate`다. 9.0.23과 9.0.24는 같은 방에서 그대로 함께 쓴다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12921334051, 9.0.23 / v796 `5a5afb0e`의 App
    `dddfabe3`)로 할 수 있고, 9.0.23 / v796(빌드 796)은 저장 최소 빌드(F2 뒤 795) 이상이라 `lower`와 PRO 단계 없이
    된다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 되돌린 이유), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다.
  - 바닥에 기대는 것은 없다. 9.0.24는 계약 표지와 forward floor를 더하지 않았고 최소 빌드 795를 바꾸지 않았다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다(recovery job skipped).
  - Worker 쪽: 이 릴리스는 Worker를 바꾸지 않았다. PRO room의 바로 앞 기준은 아래 R2 항목의 checkpoint(artifact
    12909218206, 9.0.22 PRO Worker `6abc7131`)이고 위 줄 (7)이 그 아래를 막는다. 다른 넷의 바로 앞 기준은 아래 9.0.22의
    checkpoint(artifact 12886313200)다. App을 9.0.23 아래로 내리면 위 현재 경계 줄과 아래 9.0.23, 9.0.22의 경계를 함께
    따른다.
    [보고서의 되돌리기](../design/translate-entry-2026-10-29.md#되돌리기),
    [QA 라운드 9](../design/translate-entry-2026-10-29.md#9-pr-ci-자동-리뷰-exact-main-ci-릴리스-공개-확인과-운영-translate-확인-2026-10-30)
- **PRO 스냅샷 schemaVersion 2를 처음 보내는 PRO Worker(2026-10-30 배포 뒤, PRO 방 Worker만, App 9.0.23 / v796 그대로):**
  9.0.22의 배포·기록과 바닥 795(Phase 5.5 F2: 같은 값 `set` 789, `set` 795, `status`, 신호 입장 smoke, 2026-10-30 00:10 ~
  00:14 KST) 뒤에 PRO room만 `pro-room`으로 배포했다(Release 40901986997, PR #528 squash `0e5a9b87`, PRO room `6abc7131` →
  `ef882f7c`, checkpoint artifact 12909218206. 그 PRO Worker는 2026-10-30 19:56 KST 위 PRO 전용 정리 릴리스가 `e7657f88`로
  바꿀 때까지 live였고, 그 릴리스의 checkpoint이자 복구 대상이다). App은 9.0.23의 `dddfabe3`이었고(그 뒤 위 9.0.24 항목이 `dd820d37`로 다시
  배포했다) remote-share, signaling, Developer API
  facade, Developer API는 9.0.22 `71f5b96c`의 버전 그대로다. 바뀌는 것: 모든 스냅샷 답이 schemaVersion 2(`presence.coordinatorParticipantId`, `viewer.coordinatorEligible`, `memberIdentityVersion`,
  `authorityVersion` 없음)이고 관리자 목록 답은 `{ administrators }`뿐이다. 모든 PREPARE와 transition COMMIT이 시작 종류
  `timingMode`를 싣고 두 종류 모두 전환 마감 3000 ms와 COMMIT 앞섬 700 ms를 쓴다(zero-start의 699 ms 앞섬과 2999 ms
  마감 인코딩은 쓰지 않고, 그 앞 Worker가 저장한 2999 ms 전환만 읽는다). live LAN-direct의 `liveExpiresAt`은 저장과
  모든 답에서 null이고 그 앞 Worker가 저장한 숫자는 불러올 때 null로 바꿔 저장한다. App SemVer, SW 캐시, 계약 표지,
  forward floor, D1, 비밀, 바인딩, Wrangler 설정, CORS는 바꾸지 않는다. 저장 모양에서 바뀌는 것은 대기 transition과
  outbox 기록의 선택 키 `timingMode`와 LAN-direct의 null뿐이다. 9.0.22 앞 빌드(795 미만)는 이 셋을 모두 정확한 키로
  거절하므로 바닥 795가 먼저다.
  - 기본은 런타임 변경(`cloudflare/pro-room-worker.ts`)을 되돌려 `pro-room`으로 다시 내는 코드 되돌리기다. SemVer와 SW
    캐시를 올리지 않는다. 되돌린 Worker는 9.0.22의 PRO Worker와 같은 코드라 이 Worker가 저장한 모양을 읽는다. 9.0.25가
    배포된 뒤에는 이 항목의 되돌리기 모두를 위 현재 경계 줄 (8), (9)가 대신한다: 이 변경만 되돌리면 PRO가 schemaVersion
    1을 보내 9.0.25 App의 PRO 방이 모두 깨진다.
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint(artifact 12909218206, 9.0.22의 PRO Worker: 9.0.22 / v795,
    머지 `71f5b96c`, PRO 버전 `6abc7131`)로 할 수 있다. App이 그대로라 `lower`가 필요 없다. 그 Worker는 이 Worker가 쓴 대기 transition과
    outbox 기록을 종류와 함께 불러와 차례로 배달하고 커밋하며(고정 v2 기록 행이 9.0.22의 PRO Worker 코드에서 통과), null
    LAN-direct를 같은 live 공유로 읽어 숫자 호환값으로 답하므로 795 앞 App으로 내려도 그 공유의 하트비트가 무효가 되지
    않는다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.pro-room.toml`,
    message는 되돌린 이유), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. 그 버전은 `Rollback:` 메시지라 git
    출처가 없으므로 다음 수리 릴리스는 `all`이다([운영](../hotfix-procedure.md#normal-hotfix)). App 릴리스는 부분 게이트가
    출처 없는 PRO에서 막는다. 그 `all`은 출처 없는 PRO 때문에 forward repair 판정이 참이 되어 PRO, Signaling, App의 자동
    복구가 없다. 실패하면 그 셋은 그 후보에 남아 앞으로 고치므로, 손 되돌리기를 준비한 뒤에 dispatch한다.
  - 실패한 `pro-room` 실행의 자동 복구: PRO 방 배포 뒤 단계(PRO 방 smoke, 소유권 확인)가 실패하면 'Restore
    release-owned Workers after a failed release'가 checkpoint의 PRO room(9.0.22)을 되돌린다. 위와 같은 이유로 안전하다.
    PRO 방 smoke는 bootstrap 카나리아 둘과 익명 스냅샷 401만 보므로 schemaVersion 2 스냅샷, `timingMode`, null
    LAN-direct의 결함은 커밋 표지까지 가고 이 복구는 돌지 않는다. 그때는 위 Cloudflare 되돌리기를 손으로 한다. Cloudflare
    R2 정책 평가나 Worker 호환 바닥 평가가 실패하면 대비 목록이 PRO를 건너뛰어 이 Worker가 실패 표시인 채 live로 남는다.
    바닥이 795라 새로 들어오는 App은 모두 schemaVersion 2를 읽으므로 안전하고 앞으로 고친다. 이 릴리스는 성공해 그
    복구는 돌지 않았다(recovery job skipped).
  - main에 9.0.25의 변경(schemaVersion 1 받기 중단)이 없을 때 위 현재 경계 줄 (6)으로 App을 795 아래로 내린 뒤의 수리(그
    변경이 main에 있으면 9.0.25가 live로 남았는지와 관계없이 (9)의 수리): 그 `all` 수리 릴리스는 PRO 최소 빌드 사전
    검사(요구 값 795)에서 멈춘다. 기본은 수리 PR이 이 변경(schemaVersion 2 보내기)을 되돌리며 요구 값을 함께 지우고(낮은 바닥과 schemaVersion 1 보내기가 맞음), 그 뒤 바닥을 795로 다시 올려 이 변경을
    다시 낸다. 대안은 수리 PR이 요구 값을 그때의 저장 바닥으로 낮추는 것이다. 그러면 수리 릴리스가 schemaVersion 2를
    다시 보내 그 사이 연 795 앞 탭은 PRO 방에서 `INVALID_RESPONSE`를 보므로, 수리 직후 바닥을 795로 다시 올리고 값을
    되돌린다. 요구 값만 지우고 schemaVersion 2를 남기는 수리는 하지 않는다. App 보고가 멈추거나 공개 status를 읽지 못해
    이 검사가 멈추면 [운영](../hotfix-procedure.md#app-build-floor)의 출구를 따른다.
  - 바닥 795 전에 들어와 전경에 남은 795 앞 탭은 revision이 같은 동안 compact 하트비트로 돌다가 다음 전체 스냅샷부터
    `INVALID_RESPONSE`를 받고, `timingMode`가 든 PREPARE를 버려 READY를 보내지 않는다. 그 탭이 presence와 READY 대상에
    남으므로 그 탭이 닫히거나 새로 고칠 때까지 그 방의 모든 시작이 3초 마감까지 늦는다(상한 없음, 피해는 그 방의 9.0.22
    이상 사용자, 오너 수용 2026-10-28). 그 탭이 진행 중 LAN-direct 공유자이면 60초 뒤 발행이 멈춘다.
  - 9.0.22의 PRO Worker 아래로는 위 현재 경계 줄 (7)대로 되돌리지 않는다. App과 나머지 넷은 이 릴리스가 바꾸지 않았고,
    그 되돌리기 기준은 아래 9.0.22 항목과 App의 위 9.0.24 항목(그 앞은 아래 9.0.23 항목)이다.
    [보고서의 되돌리기](../design/phase5-5-r2-v2-send-2026-10-29.md#되돌리기),
    [배포 조건과 순서](../design/phase5-5-r2-v2-send-2026-10-29.md#배포-조건과-순서),
    [QA 라운드 5](../design/phase5-5-r2-v2-send-2026-10-29.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포와-공개-확인-2026-10-30)
- **UI 오너 결정 열차 9.0.23(2026-10-29 배포 뒤, 9.0.23 / v796, App만):** App을 `app`으로 배포했다(Release 40872467902,
  PR #526 squash `5a5afb0e`, App `dddfabe3`. App은 그 뒤 9.0.24가 `dd820d37`로 다시 배포했다). 다른 다섯 Worker는 9.0.22
  `71f5b96c`의 버전 그대로였다(PRO room `6abc7131`,
  remote-share `1ea9191a`, signaling `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`. PRO room은 그 뒤
  위 항목이 `ef882f7c`로 다시 배포했다). 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 일반방 P2P 메시지와 App·Worker
  사이의 요청·응답 모양은 바꾸지 않았다. 바뀐 것은 화면 글자(새 키 `dialog.session_lost_guest_msg`와 값 여섯), CSS, 로컬
  대화상자 배선(세션 나가기 확인 하나와 위험 색조)과 설정 화면의 로컬 복구(PRO 새로고침 필요 뒤의 뒤로)뿐이다. 이 항목은
  위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기(forward revert)다. 9.0.24 / v797, 9.0.25 /
    v798, 9.0.26 / v799, 9.0.27 / v800, 9.0.28 / v801, 9.0.29 / v802, 9.0.30 / v803, 9.0.31 / v804, 9.0.32 / v805, 9.0.33 / v806, 9.0.34 / v807, 9.0.35 / v808, 9.0.36 / v809, 9.0.37 / v810, 9.0.38 / v811, 9.0.39 / v812, 9.0.40 / v813, 9.0.41 / v814가 이미 나갔으므로(2026-10-30 03:20, 07:18, 13:08 KST와
    2026-10-31 04:31, 11:29, 23:39 KST, 2026-11-01 05:17, 23:17 KST, 2026-11-02 05:34, 13:12, 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST와 11:55 KST, 위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면
    세션 나가기 확인과
    위험 색조, 게스트 연결 끊김 본문,
    PRO 새로고침 필요 뒤의 뒤로, ja·zh 제목 줄바꿈과 제목 넘침 규칙, 데모 4단계와 머리글, 수동 싱크 배치, 바꾼 글자가
    9.0.22로 돌아온다. 9.0.22와 9.0.23은 같은 방에서 그대로 함께 쓴다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12897175278, 9.0.22 / v795 `71f5b96c`의 App
    `e8966418`)로 할 수 있고, 9.0.22 / v795(빌드 795)는 저장 최소 빌드(F2 뒤 795) 이상이라 `lower`와 PRO 단계 없이
    된다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`,
    message는 되돌린 이유), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다.
  - 바닥에 기대는 것은 없다. 9.0.23은 계약 표지와 forward floor를 더하지 않았고 최소 빌드 789를 바꾸지 않았다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다(recovery job skipped).
  - Worker 쪽: 이 릴리스는 Worker를 바꾸지 않았다. 다섯 Worker의 바로 앞 기준은 아래 9.0.22의 checkpoint(artifact
    12886313200)다(PRO room은 그 뒤 위 항목이 바꿨고, 그 바로 앞 기준은 그 checkpoint의 `6abc7131`이며 위 줄 (7)이 그
    아래를 막는다). App을 9.0.22 아래로 내리면 위 현재 경계 줄((6)의 PRO 단계 먼저)과 아래 9.0.22, 9.0.21의 경계를
    함께 따른다.
    [보고서의 되돌리기](../design/ui-owner-923-2026-10-29.md#되돌리기),
    [QA 라운드 4](../design/ui-owner-923-2026-10-29.md#4-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29)
- **구버전 제거 열차 3과 PRO 스냅샷 v2 받기 9.0.22(2026-10-29 배포 뒤, 9.0.22 / v795, target `all`):** 여섯 Worker를
  `all`로 배포했다(Release 40850068382, PR #524 squash `71f5b96c`: PRO room `6abc7131`, remote-share `1ea9191a`, signaling
  `36579bdf`, Developer API facade `7ca55caa`, Developer API `2c275ad3`, App `e8966418`. App은 그 뒤 9.0.23이 `dddfabe3`로,
  9.0.24가 `dd820d37`로,
  PRO room은 PRO 스냅샷 schemaVersion 2를 처음 보내는 PRO Worker가 `ef882f7c`(`0e5a9b87`)로 다시 배포했다). 배포 전 Phase 5.5 F1이 최소 앱 빌드를 789로 올렸다. App, PRO room, signaling의 런타임이 바뀌었고,
  remote-share, Developer API facade, Developer API는 같은 런타임을 새 버전으로 다시 배포했다. 계약 표지, forward floor,
  D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키는 바꾸지 않았다(PRO Worker는 저장된 `timingMode`와 null
  LAN-direct 마감을 읽을 뿐 쓰지 않음). 이 항목은 위 현재 경계 줄을 따른다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기(forward revert)다. 9.0.23 / v796, 9.0.24 / v797,
    9.0.25 / v798, 9.0.26 / v799, 9.0.27 / v800, 9.0.28 / v801, 9.0.29 / v802, 9.0.30 / v803, 9.0.31 / v804, 9.0.32 / v805, 9.0.33 / v806, 9.0.34 / v807, 9.0.35 / v808, 9.0.36 / v809, 9.0.37 / v810, 9.0.38 / v811, 9.0.39 / v812, 9.0.40 / v813, 9.0.41 / v814가 이미 나갔으므로(2026-10-29 21:22 KST, 2026-10-30
    03:20, 07:18, 13:08 KST와 2026-10-31 04:31, 11:29, 23:39 KST, 2026-11-01 05:17, 23:17 KST, 2026-11-02 05:34, 13:12, 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST와 11:55 KST, 위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가
    나가면 그다음 번호). 되돌리면 지운 보내기(SESSION_FULL `message`, OPERATOR_TOAST
    `text`, 게스트의 SFU 능력 표지와 그 종류, 첫 SDP `iceRestartVersion`, peer-open 표지 넷, presence/close 세 필드)가
    돌아오고 v2 받기와 공유 시간 집이 빠진다. 바닥 789 이상의 받는 쪽은 두 모양을 받는다. PRO 스냅샷 schemaVersion 2를
    처음 보내는 PRO Worker가 2026-10-30에 배포됐으므로 그 경계는 위 현재 경계 줄 (6), (7)과 그 항목이다. 그 PRO Worker가
    live인 동안 v2 받기를 뺀 App은 795 앞 빌드처럼 schemaVersion 2를 모두 거절하므로(바닥은 빌드 번호만 봄), 이 되돌리기는
    그 PRO 변경을 먼저 되돌린 뒤에만 한다. 그때도 PRO Worker는 위 현재 경계 줄 (7)대로 9.0.22의 읽는 쪽 이상에 두므로, 이
    되돌리기는 App과 보내는 쪽만 되돌리고 PRO Worker의 R1-9와 `cloudflare/pro-room-playback-timing.ts`는 남긴다.
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint(artifact 12886313200)로 할 수 있다: App `06e79397`(9.0.21 /
    v794 `3bfdffcb`), PRO room `35d4e294`, remote-share `734a1296`, signaling `d212819f`, Developer API facade `aa374039`,
    Developer API `8e5395c5`(다섯 모두 9.0.20 `226219c5`). App만 9.0.21(빌드 794)로 되돌리는 일은 저장 최소 빌드(F2 뒤 795) 아래이고 PRO 스냅샷 schemaVersion 2를 처음 보내는 PRO Worker가 live라 위 줄 (6)의 순서(PRO를 `6abc7131`로,
    `lower 794`와 그 실행의 성공 확인, App)로만 하고, 되돌린 App은 지운 필드를 다시 보낼 뿐이다(789 이상 받는 쪽은 두
    모양을 받음). signaling을 `d212819f`로 되돌리면 peer-open 표지를 다시 광고할 뿐이다(9.0.15 이상 App은 읽지 않음).
    PRO room은 그 PRO Worker가 v2 기록을 쓰기 시작했으므로(2026-10-30) `35d4e294`로 되돌리지 않는다(위 줄 (7), R1-9 부모
    실행이 보인 R1 앞 PRO의 동작). 수동
    CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(Worker마다 그 `--config`, message는 되돌린 이유), 뒤에
    §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다. App을 9.0.15 아래로 내릴 때는 위 줄 (2)의 순서(Signaling, `lower`,
    App)를 따른다.
  - 실패한 `all` 실행의 자동 복구: 릴리스는 PRO room, remote-share, signaling, Developer API facade, Developer API, App
    순서로 배포하므로, 그 뒤 단계가 실패하면 방 코드 재사용 표지를 `disabled`로 두고 'Restore release-owned Workers
    after a failed release'가 배포된 Worker를 checkpoint의 직전 버전으로 되돌린다. 이 릴리스는 계약 표지와 forward
    floor를 더하지 않아 그 복구를 막지 않고, 그 되돌림은 안전하다(v2를 쓰는 곳이 없고, 되돌린 App과 signaling은 지운
    필드와 표지를 다시 보낼 뿐). 다만 실패한 `all`은 방 코드 재사용 표지를 다음에 성공한 `all`까지 `disabled`로 남겨
    해지된 방 코드의 다시 등록이 `PRO_ROOM_GENERATION_CUTOVER_NOT_READY` 503이다. 이 릴리스는 성공해 그 복구는 돌지
    않았다(recovery job skipped, 표지는 18:34:53 KST에 `ready`).
  - signaling: 이 릴리스의 signaling 배포(18:32 KST)는 Durable Object를 다시 시작해 모든 Standard 방의 소켓을 다시
    잇게 했고, 이때 최소 앱 빌드 789 아래 방장은 재연결에서 거절된다(운영에서 관찰하지 않음). 릴리스 안 신호 smoke의
    `refusedBelowAppBuildFloor` 789가 그 무렵 유효 바닥의 근거다. checkpoint(`d212819f`)로 되돌리거나 다시 배포할 때는
    그때의 저장 최소 빌드(F2 뒤 795) 아래 방장이 거절된다.
  - PRO: 9.0.22 App이 live가 됐으므로 PRO를 릴리스 W 앞으로 손으로 되돌리지 않는다(위 줄 (3)). PRO 스냅샷
    schemaVersion 2를 처음 보내는 PRO Worker가 2026-10-30에 배포됐으므로 이 릴리스의 PRO Worker(`6abc7131`)가 되돌리기
    바닥이고 그 Worker 앞의 checkpoint PRO(`35d4e294`)로 되돌리지 않는다(위 줄 (7),
    [운영](../hotfix-procedure.md#app-build-floor)).
  - App을 9.0.21 아래로, 다섯 Worker를 9.0.20 아래로 내리면 아래 9.0.21, 9.0.20, 열차 A, 9.0.19의 경계를 함께 따른다.
    [보고서의 되돌리기](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#되돌리기),
    [QA 라운드 7](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#7-pr-ci-자동-코드-리뷰-exact-main-ci-배포와-공개-확인-2026-10-29)
- **UI 후속 열차 9.0.21(2026-10-29 배포 뒤, 9.0.21 / v794, App만):** App을 `app`으로 배포했다(Release 40828643393,
  `3bfdffcb`, App `06e79397`). 다른 다섯 Worker는 9.0.20 `226219c5`의 버전 그대로였다(PRO room `35d4e294`,
  remote-share `734a1296`, signaling `d212819f`, Developer API facade `aa374039`, Developer API `8e5395c5`. 그 뒤
  9.0.22가 여섯 모두를, 9.0.23과 9.0.24가 App만 다시 배포했다). 계약
  표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키, 일반방 P2P 메시지와
  App·Worker 사이의 요청·응답 모양은 바꾸지 않았다. 바뀐 것은 화면(굵기, 칩 문구, 역할 칩, 도움말 역할 이름, 데모 역할
  아이콘 문턱), 지운 문구 키 넷(`role.*`), 계정 창의 DOM 표지 하나와 미디어 고르기 창의 로컬 포커스 조건 하나뿐이다
  (Node 고정값과 개발 의존성은 런타임 밖).
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기(forward revert)다. 9.0.22 / v795, 9.0.23 /
    v796, 9.0.24 / v797, 9.0.25 / v798, 9.0.26 / v799, 9.0.27 / v800, 9.0.28 / v801, 9.0.29 / v802, 9.0.30 / v803, 9.0.31 / v804, 9.0.32 / v805, 9.0.33 / v806, 9.0.34 / v807, 9.0.35 / v808, 9.0.36 / v809, 9.0.37 / v810, 9.0.38 / v811, 9.0.39 / v812, 9.0.40 / v813, 9.0.41 / v814가 이미 나갔으므로(2026-10-29
    18:35 KST와 21:22 KST, 2026-10-30 03:20, 07:18, 13:08 KST, 2026-10-31 04:31, 11:29, 23:39 KST, 2026-11-01 05:17, 23:17 KST, 2026-11-02 05:34, 13:12, 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST, 위 항목) 그 릴리스는 §1의 다음
    번호 이상이다(그
    전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 굵기, 칩 문구, 역할 칩, 도움말 역할
    이름, 데모 역할 아이콘 문턱, 미디어
    고르기 창의 포커스 조건이 9.0.20으로 돌아온다. 9.0.20과 9.0.21은 같은 방에서 그대로 함께 쓴다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12877807019, 9.0.20 / v793 `226219c5`의 App
    `50d6557f`)로 할 수 있다. 다만 9.0.20 / v793은 저장 최소 빌드(F2 뒤 795) 아래이고 PRO 스냅샷 schemaVersion 2를 처음
    보내는 PRO Worker가 live라 위 현재 경계 줄 (6)의 순서(PRO를 `6abc7131`로, `lower 793`과 그 실행의 성공 확인, App)로만
    되돌린다. 수동 CLI 되돌리기는
    `versions deploy`로 그 버전을 100% 되돌리고(`--config cloudflare/wrangler.app.toml`, message는 되돌린 이유), 뒤에
    §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다.
  - 바닥에 기대는 것은 없다. 9.0.21은 계약 표지와 forward floor를 더하지 않았고 최소 빌드 787을 바꾸지 않았다. Phase
    5.5 F1이 2026-10-29 18:16 KST에 바닥을 789로, F2가 2026-10-30 00:12 KST에 795로 올렸으므로 9.0.20 / v793(빌드
    793)은 이제 그 아래다.
  - 실패한 `app` 실행의 자동 복구: App 배포 뒤 단계(App smoke, 소유권 확인)가 실패하면 'Restore release-owned Workers
    after a failed release'가 checkpoint의 App을 되돌린다. 이 릴리스는 계약 표지와 forward floor를 더하지 않아 그
    되돌림을 막지 않는다. 이 릴리스는 성공해 그 복구는 돌지 않았다(recovery job skipped).
  - Worker 쪽: 이 릴리스는 Worker를 바꾸지 않았다. 다섯 Worker의 바로 앞 기준은 아래 9.0.20의 checkpoint(artifact
    12850153307)다(9.0.22가 여섯 모두를 다시 배포한 뒤로는 위 9.0.22 checkpoint가 그 다섯의 9.0.20 버전을 담음). 9.0.20
    아래로 내리면 아래 9.0.20, 열차 A, 9.0.19의 경계를 함께 따른다.
    [보고서의 되돌리기](../design/ui-followup-921-2026-10-29.md#되돌리기),
    [QA 라운드 6](../design/ui-followup-921-2026-10-29.md#6-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29)
- **UI 후속 열차 9.0.20(2026-10-29 배포 뒤, 9.0.20 / v793, target `all`):** 여섯 Worker를 `all`로 배포했다(Release
  40766362722, `226219c5`: PRO room `35d4e294`, remote-share `734a1296`, signaling `d212819f`, Developer API facade
  `aa374039`, Developer API `8e5395c5`, App `50d6557f`. App은 그 뒤 9.0.21이 `06e79397`로, 여섯 모두는 9.0.22가 다시
  배포했고, App은 다시 9.0.23이 `dddfabe3`로, 9.0.24가 `dd820d37`로 배포했다). App,
  PRO room(B2), signaling(공유 진단 파일만, signaling 동작
  변화 없음)의 런타임이 바뀌었고, remote-share, Developer API facade, Developer API는 같은 런타임을 새 버전으로 다시
  배포했다. 계약 표지, forward floor, 새 바닥, D1, 비밀, 바인딩, Wrangler 설정, CORS, 저장 데이터 모양, 저장 키는 바꾸지
  않았다. App과 Worker 사이의 답에서 바뀐 것은 브라우저 경로의 재생목록 바이트 한도 코드(`PLAYLIST_CAPACITY_EXCEEDED`)
  하나다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. 9.0.21 / v794, 9.0.22 / v795, 9.0.23 / v796,
    9.0.24 / v797, 9.0.25 / v798, 9.0.26 / v799, 9.0.27 / v800, 9.0.28 / v801, 9.0.29 / v802, 9.0.30 / v803, 9.0.31 / v804, 9.0.32 / v805, 9.0.33 / v806, 9.0.34 / v807, 9.0.35 / v808, 9.0.36 / v809, 9.0.37 / v810, 9.0.38 / v811, 9.0.39 / v812, 9.0.40 / v813, 9.0.41 / v814가 이미 나갔으므로(2026-10-29
    15:23, 18:35, 21:22 KST, 2026-10-30 03:20, 07:18, 13:08 KST, 2026-10-31 04:31, 11:29, 23:39 KST, 2026-11-01 05:17, 23:17 KST, 2026-11-02 05:34, 13:12, 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST, 위 항목) 그 릴리스는 §1의 다음
    번호 이상이다(그
    전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 B1
    안내, V1 ~ V5, 등록 라벨, 대화상자 나가기, 굵기 역할과 제목 자간, 머리글 로딩 줄이 9.0.19로 돌아온다(머리글 로딩
    줄은 9.0.19도 600). 9.0.19와 9.0.20은 같은 방에서 그대로 함께 쓴다.
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint(artifact 12850153307)로 할 수 있다: App `5a4284d6`(9.0.19 /
    v792 `1a99fe49`), PRO room `a04acac1`(열차 A `7824d301`), remote-share `1056e44d`, signaling `60343a64`, Developer
    API facade `f54a224b`, Developer API `51ca7da5`(넷 모두 9.0.18 `53a4f397`). PRO room, remote-share, signaling의
    checkpoint 배포 ID는 앞선 실패 실행의 되돌리기 배포(`0688bb19`, `b8aa5d0c`, `7a066fec`)이고 버전과 message는 9.0.20
    전과 같다. App만 9.0.19(빌드 792)로 되돌리는 일은 저장 최소 빌드(F2 뒤 795) 아래라 위 현재 경계 줄 (6)의 순서(PRO를
    `6abc7131`로, `lower 792`와 그 실행의 성공 확인, App)로만 하고, 그러면 B1 안내와 화면이 9.0.19로 돌아온다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100% 되돌리고(Worker마다 그 `--config`, message는 되돌린
    이유), 뒤에 §1을 덮어쓰고 이력에 CLI rollback 한 줄을 더한다.
  - PRO room만 열차 A(`a04acac1`)로: 브라우저 경로의 재생목록 한도가 다시 '잠시 후' 문구가 되고 진단 이유가 `core`로
    돌아간다. B2는 저장 모양과 저장 값을 바꾸지 않는다(이유는 오류 객체와 진단 로그에만 있음). 그래서 커밋한 되돌리기
    시험은 두지 않았다. 열차 A 아래로 내리면 아래 열차 A, 9.0.18 경계를 함께 따른다.
  - 실패한 `all` 실행의 자동 복구: 릴리스는 PRO room, remote-share, signaling, Developer API facade, Developer API, App
    순서로 배포하므로, 그 뒤 단계가 실패하면 방 코드 재사용 표지를 `disabled`로 두고 'Restore release-owned Workers after
    a failed release'가 배포된 Worker를 checkpoint의 직전 버전으로 되돌린다. 이 열차는 계약 표지, forward floor, 바닥을
    더하지 않아 그 복구를 막지 않는다. 이 SHA의 앞선 두 실행(40763682462, 40765051286)이 signaling smoke 실패 뒤 실제로
    이 복구를 거쳤다: PRO room, remote-share, signaling을 각 실행의 checkpoint 버전(위와 같은 버전)으로 되돌리고 signaling
    Custom Domain 기준을 복원했으며(변경 없음), R2 정책 셋이 baseline-active, Worker floor 평가가
    `rollback-compatible`(앞으로 고칠 대상 없음)였고, 독립 recovery job이 이미 되돌려져 있음을 다시 확인했다(§1 복구).
    방 코드 재사용 표지는 다음 성공한 `all` 실행이 `ready`로 되돌릴 때까지 `disabled`로 남는다. 선례: 8.11.33, 9.0.5,
    9.0.20은 실패와 자동 복구 뒤 같은 후보로 새 실행을 dispatch해 성공했다. 재시도 여부와 절차는
    [hotfix-procedure.md](../hotfix-procedure.md)와 오너 결정을 따른다.
  - signaling을 되돌리거나 다시 배포하면 Standard 방이 다시 연결된다(그때의 저장 최소 빌드, F2 뒤 795 아래 방장은
    재연결에서 거절).
  - 9.0.19 아래로 내리면 아래 열차 A, 9.0.19, 9.0.18의 경계를 함께 따른다. 성공한 실행에서는 실패 자동 복구가 돌지
    않았다(recovery job skipped).
    [보고서의 되돌리기](../design/ui-followup-920-2026-10-29.md#되돌리기),
    [QA 라운드 5](../design/ui-followup-920-2026-10-29.md#5-pr-ci-자동-리뷰-exact-main-ci-세-번의-릴리스와-공개-확인-2026-10-29)
- **PRO 영수증 후속 열차 A(2026-10-28 배포 뒤, PRO 방 Worker만, App 9.0.19 / v792 그대로):** PRO room만 `pro-room`으로
  배포했다(Release 40692809244, `7824d301`, PRO room `a04acac1`). App은 9.0.19의 `5a4284d6`이고, remote-share,
  signaling, Developer API facade, Developer API는 9.0.18 `53a4f397`의 버전 그대로다. 앱 SemVer, SW 캐시, 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, CORS, 저장 데이터 모양(영수증 모양과 `kind`, 원장 한도 256 포함), App과 PRO
  Worker 사이의 요청·응답 모양은 바꾸지 않았다. 바뀐 것은 끝난 삭제가 영수증을 남기지 않고 예약 영수증이 일찍 풀리는
  것뿐이고, 답이 바뀌는 것은 앱이 보내지 않는 같은 key 재전송뿐이다.
  - 기본은 런타임 변경(`cloudflare/pro-room-worker.ts`)을 되돌려 `pro-room`으로 다시 내는 코드 되돌리기다. Worker만이라
    SemVer와 SW 캐시를 올리지 않는다. 9.0.20이 main에 있고 배포됐으므로 그 위의 앞으로 수정이 낫다(9.0.20도 같은 파일을
    고침).
  - 급할 때의 Cloudflare 되돌리기는 이 릴리스의 checkpoint(artifact 12817777570, 9.0.18 `53a4f397`의 PRO room
    `61e60919`, deployment `1d5b5cab`)로 할 수 있다. 수동 CLI 되돌리기는 `versions deploy`로 그 버전을 100%
    되돌리고(`--config cloudflare/wrangler.pro-room.toml`, message는 되돌린 이유), 뒤에 §1을 덮어쓰고 이력에 CLI rollback
    한 줄을 더한다. App이 그대로라 최소 빌드 `lower`가 필요 없다.
  - 실패한 `pro-room` 실행의 자동 복구: PRO 방 배포 뒤 단계(PRO 방 smoke, 소유권 확인)가 실패하면 'Restore
    release-owned Workers after a failed release'가 checkpoint의 PRO room을 되돌린다. 이 릴리스는 계약 표지와 forward
    floor를 더하지 않으므로 이 되돌림을 막지 않는다.
  - 9.0.18 PRO Worker가 열차 A의 상태를 불러오기: 새 `kind`와 새 필드가 없고 영수증이 줄기만 하므로 그대로
    불러온다(원장 256개 이하). 열차 A가 남긴 진행 중 삭제(같은 표지와 영수증 모양)는 9.0.18의 alarm이 마치고 2분짜리 최종
    영수증을 쓴다. 끝난 삭제의 같은 key 재전송은 9.0.18에서도 404이고, 일찍 놓은 예약 영수증은 9.0.18이 2분 뒤에 하던
    것과 같다. 이 불러오기는 `53a4f397` Worker 코드로 한 번 확인했다(커밋한 회귀 테스트는 아님). 운영 PRO Worker를 실제로
    되돌려 보지는 않았다.
  - 되돌린 동안은 9.0.18의 용량으로 돌아가 일괄 삭제와 작은 파일 일괄 업로드가 다시 최대 2분 원장을 채울 수 있고, 잃는
    데이터는 없다. 다시 앞으로 배포하면 9.0.18이 쓴 최종 삭제 영수증은 2분 안에 만료되고(더 길면 첫 prune이 자름), 끝난
    asset의 예약 영수증은 첫 prune에서 풀린다.
  - 9.0.18 PRO Worker 아래로 내리면 아래 9.0.18(9.0.17 PRO Worker `30535561`)과 9.0.17의 경계를 함께 따른다. App과
    나머지 넷은 이 릴리스가 바꾸지 않았고, 그 되돌리기 기준은 아래 9.0.19(App)와 9.0.18(넷) 항목이다. 그 뒤 9.0.20(target
    `all`)이 여섯 모두를 다시 배포했고, 그 checkpoint(artifact 12850153307)가 이 PRO room `a04acac1`을 직전 버전으로
    보존한다(위 9.0.20 항목).
  - 이 릴리스는 성공해 실패 자동 복구(PRO room만 checkpoint로 되돌림)는 돌지 않았다(recovery job skipped).
    [보고서의 되돌리기](../design/pro-receipt-followup-a-2026-10-28.md#되돌리기),
    [9.0.18 Worker 코드로 한 번 확인](../design/pro-receipt-followup-a-2026-10-28.md#9018-worker-코드로-한-번-확인)
- **UI 묶음 9.0.19(2026-10-28 배포 뒤, 9.0.19 / v792, App만):** App을 `app`으로 배포했다(Release 40670881163,
  `1a99fe49`). 다른 다섯 Worker는 9.0.18 `53a4f397`의 버전 그대로였다(PRO room `61e60919`, remote-share `1056e44d`,
  signaling `60343a64`, Developer API facade `f54a224b`, Developer API `51ca7da5`. 그 뒤 열차 A가 PRO room만
  `a04acac1`로, 9.0.20이 여섯 모두를 다시 배포했다). 계약 표지, forward floor, 새 바닥,
  D1, 비밀, 바인딩, 저장 데이터 모양, 저장 키, 일반방 P2P 메시지와 App·Worker 사이의 요청·응답 모양은 바꾸지 않았다.
  바뀐 것은 화면(버튼 라벨 역할표, 알약 간격, 호버 관문, 빨강 역할, 재생목록 − 아이콘)과 접근성 이름·힌트 문구뿐이다.
  - 기본은 hotfix 절차대로 더 높은 SemVer와 캐시 epoch로 9.0.18 코드를 다시 내는 것이고, 9.0.20 / v793, 9.0.21 /
    v794, 9.0.22 / v795, 9.0.23 / v796, 9.0.24 / v797, 9.0.25 / v798, 9.0.26 / v799, 9.0.27 / v800, 9.0.28 / v801, 9.0.29 / v802, 9.0.30 / v803, 9.0.31 / v804, 9.0.32 / v805, 9.0.33 / v806, 9.0.34 / v807, 9.0.35 / v808, 9.0.36 / v809, 9.0.37 / v810, 9.0.38 / v811, 9.0.39 / v812, 9.0.40 / v813, 9.0.41 / v814가
    이미 나갔으므로(2026-10-29 05:52, 15:23, 18:35, 21:22 KST, 2026-10-30 03:20, 07:18, 13:08 KST, 2026-10-31 04:31, 11:29, 23:39
    KST, 2026-11-01 05:17, 23:17 KST, 2026-11-02 05:34, 13:12, 21:20 KST, 2026-11-03 16:40 KST와 22:22 KST, 2026-11-04 13:51 KST, 2026-11-05 06:14 KST와 21:22 KST, 2026-11-06 14:53 KST, 2026-11-11 01:14 KST와 11:55 KST, 위 항목) 그 릴리스는 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호).
    되돌리면 버튼 글자 양식과 간격, 호버 규칙(9.0.18의
    `@media (hover: hover)`), 빨강, − 아이콘, 이름·힌트 문구가 9.0.18로 돌아올 뿐이다. 9.0.18과 9.0.19는 같은 방에서
    그대로 함께 쓴다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12807743924, 9.0.18 / v791 `53a4f397`의 App
    `c7a0d90f`)로 할 수 있다. 다만 9.0.18 / v791은 저장 최소 빌드(F2 뒤 795) 아래라 위 현재 경계 줄 (6)의 순서(PRO를
    `6abc7131`로, `lower 791`과 그 실행의 성공 확인, App)로만 되돌린다. 호버 관문은 런타임 속성 `data-hover-pointer`라
    되돌려도 남는 것이 없다. 9.0.18 아래로 내리면 아래 9.0.18, 9.0.17, 5B, 릴리스 A, '9.0.14 최소 앱 빌드'의 경계를 함께
    따른다(F2가 바닥을 795로 올렸으므로 9.0.22 아래로 내리기 전에는 PRO 단계 뒤 바닥을 먼저 내린다, 위 현재 경계 줄 (1),
    (6)).
  - 바닥에 기대는 것은 없다. 9.0.19는 계약 표지와 forward floor를 더하지 않았다.
  - Worker 쪽: 이 릴리스는 Worker를 바꾸지 않았다. 다섯 Worker의 바로 앞 기준은 아래 9.0.18 checkpoint(여섯 모두 9.0.17
    `53a66d65`)이고, 그 앞은 9.0.17과 릴리스 W의 checkpoint다. PRO room은 그 뒤 열차 A가 바꿨고 그 되돌리기는 위 열차 A
    항목이다. 이 App이 기대는 Worker 쪽 경계(9.0.14 이상 App이 live인
    동안 Signaling을 9.0.14 아래로 되돌리지 않음 등)는 아래 릴리스 A와 같다.
  - 이 릴리스는 성공해 실패 자동 복구(App만 checkpoint로 되돌림)는 돌지 않았다(recovery job skipped).
    [보고서의 되돌리기](../design/ui-bundle-2026-10-27.md#되돌리기)
- **PRO 방 영수증 보관 시간 9.0.18(2026-10-27 배포 뒤, 9.0.18 / v791, target `all`):** 여섯 Worker를 `all`로
  배포했다(Release 40478660296, `53a4f397`, 그 뒤 9.0.19가 App만, 열차 A가 PRO room만, 9.0.20이 여섯 모두를, 9.0.21이
  App만, 9.0.22가 여섯 모두를, 9.0.23과 9.0.24가 App만 다시 배포했다). App과 PRO room의 런타임이 바뀌었고, remote-share,
  signaling, Developer API facade, Developer API는 9.0.17과 같은 런타임을 새 버전으로 다시 배포했다. 계약 표지, forward floor, 새 바닥, D1, 비밀,
  바인딩, CORS, 저장 데이터 모양(영수증 모양과 원장 한도 256 포함), App과 PRO Worker 사이의 요청·응답 모양은 바꾸지
  않았고, 브라우저 영수증의 만료만 짧아졌다.
  - 기본은 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. UI 묶음이 9.0.19 / v792로(2026-10-28 19:19 KST, 위 항목), UI
    후속 열차가 9.0.20 / v793과 9.0.21 / v794로(2026-10-29 05:52 KST와 15:23 KST, 위 항목), 구버전 제거 열차 3이
    9.0.22 / v795로(같은 날 18:35 KST, 위 항목), UI 오너 결정 열차가 9.0.23 / v796으로(같은 날 21:22 KST, 위 항목),
    번역 페이지 입구 열차가 9.0.24 / v797로(2026-10-30 03:20 KST, 위 항목), Phase 5.5 R3가 9.0.25 / v798로(같은 날 07:18
    KST, 위 항목), App 9.0.26 열차가 9.0.26 / v799로(같은 날 13:08 KST, 위 항목), App 9.0.27 열차가 9.0.27 / v800으로
    (2026-10-31 04:31 KST, 위 항목), App 9.0.28 열차가 9.0.28 / v801로(같은 날 11:29 KST, 위 항목), 글꼴 전환이 9.0.29 / v802로(같은
    날 23:39 KST, 위 항목), Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST, 위 항목), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST, 위 항목), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST, 위 항목), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목), 소리 복구 고침 열차가 9.0.42 / v815로(2026-11-11 11:55 KST, 위 항목) 나갔으므로 그 릴리스는 hotfix 절차대로 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면
    브라우저 영수증이 다시
    24시간(재생 명령 10분, 예약 15분) 남아 바쁜 방의 원장이 하루 안에 찰 수 있고, 원장이 찬 재생목록 작업에는 옛 토스트가 돌아온다.
  - 실패한 `all` 실행의 자동 복구: 릴리스는 PRO Worker를 가장 먼저 배포하므로, 그 뒤
    단계(remote-share·signaling·Developer API smoke, App 배포, App smoke)가 실패하면 'Restore release-owned Workers
    after a failed release'가 이 릴리스의 checkpoint(artifact 12720784792)에 든 9.0.17 PRO Worker(`30535561`,
    `53a66d65`)를 자동으로 되돌린다. 이 릴리스는 forward floor나 계약 표지를 더하지 않으므로 이 되돌림을 막지 않고,
    그대로 받아들인다.
  - 9.0.17 PRO Worker가 새 원장을 불러오기: 새 영수증은 9.0.17이 아는 모양만 쓴다(새 `kind` 없음, 스냅숏 영수증은 본문
    없음, 재생 영수증의 `playback-authority` 표지 그대로, 유한한 절대 만료, 원장 256개 이하). 9.0.17은 읽을 때 만료를 다시
    계산하지 않으므로 짧은 만료를 그대로 지키고, 일찍 해제한 완료 영수증은 만료된 것과 같으며 앱은 이름이 붙은 뒤 완료를
    다시 보내지 않는다. 이 불러오기는 `53a66d65` Worker 코드로 한 번 확인했다(`94cb1a0b`, 커밋한 회귀 테스트는 아님).
    자동 복구나 수동 CLI 롤백으로 9.0.17에 있는 동안에는 다시 24시간 영수증이 쌓여 예전처럼 원장이 찰 수 있고, 다시
    앞으로 배포하면 첫 prune이 그것들을 자른다. 운영 PRO Worker를 실제로 되돌려 보지는 않았다.
  - App만 되돌릴 때: checkpoint의 App(9.0.17 / v790, `b851d58c`)은 저장 바닥(F2 뒤 795) 아래라 위 현재 경계 줄 (6)의
    순서(PRO를 `6abc7131`로, `lower 790`과 그 실행의 성공 확인, App)로만 되돌린다. 그동안 원장이 찬 재생목록 편집·전환·이동/복사에는 옛 "재생목록이 변경됐어요"가, 끌어 옮기기에는 "트랙
    위치를 바꾸지 못했어요"가 돌아올 뿐이다(App과 PRO Worker 사이의 통신 모양은 바뀌지 않음). 9.0.17 아래로 내리면 아래
    9.0.17, 5B, 릴리스 A, '9.0.14 최소 앱 빌드'의 경계를 함께 따른다.
  - signaling: 이 릴리스의 signaling 재배포(18:12 KST, 런타임 변화 없음)는 Durable Object를 다시 시작해 모든 Standard
    방의 소켓을 다시 잇게 했고, 이때 최소 앱 빌드 787 아래 방장은 재연결에서 거절된다(운영에서 관찰하지 않음).
    checkpoint(`2ba5a053`, 9.0.17)로 되돌리거나 다시 배포할 때는 그때의 저장 최소 빌드(F2 뒤 795) 아래 방장이 거절된다.
  - remote-share, signaling, Developer API facade, Developer API는 9.0.17 `53a66d65`와 런타임 경로가 같으므로, checkpoint
    버전(`5a94401f`, `2ba5a053`, `e6c6fbc7`, `f56aa410`)으로 되돌려도 동작은 같다. 그 앞 기준은 아래 9.0.17의
    checkpoint다.
  - 이 릴리스는 성공해 실패 자동 복구는 돌지 않았다(recovery job skipped).
    [보고서의 되돌리기](../design/pro-receipt-retention-2026-10-27.md#되돌리기),
    [9.0.17 Worker 코드로 한 번 확인](../design/pro-receipt-retention-2026-10-27.md#9017-worker-코드로-한-번-확인)
- **PRO 업로드 신뢰성 9.0.17(2026-10-27 배포 뒤, 9.0.17 / v790, target `all`):** 여섯 Worker를 `all`로 배포했다(Release
  40450793853, `53a66d65`, 그 뒤 9.0.18이 여섯 Worker를 모두 다시 배포했다). App, PRO room, signaling(공유 진단 모듈만, signaling 동작 변화 없음)의 런타임이 바뀌었고,
  remote-share, Developer API facade, Developer API는 릴리스 W와 같은 런타임을 새 버전으로 다시 배포했다. 계약 표지,
  forward floor, 새 바닥, D1, 비밀, 바인딩, CORS는 바꾸지 않았다. 저장 데이터에는 선택 필드 둘(asset의
  `completionSourceEtag`, tombstone의 `finalObjectKey`)과 최종 객체 메타데이터 `mxqr-copy-source-etag`가 더해졌다.
  - 기본은 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. 그 릴리스는 hotfix 절차대로 운영보다 높은 번호다. 9.0.18 /
    v791은 영수증 보관 시간 열차가 썼고(2026-10-27 18:14 KST 배포, 위 항목), UI 묶음이 9.0.19 / v792로(2026-10-28 19:19
    KST, 위 항목), UI 후속 열차가 9.0.20 / v793과 9.0.21 / v794로(2026-10-29 05:52 KST와 15:23 KST, 위 항목),
    구버전 제거 열차 3이 9.0.22 / v795로(같은 날 18:35 KST, 위 항목), UI 오너 결정 열차가 9.0.23 / v796으로(같은 날
    21:22 KST, 위 항목), 번역 페이지 입구 열차가 9.0.24 / v797로(2026-10-30 03:20 KST, 위 항목), Phase 5.5 R3가 9.0.25 /
    v798로(같은 날 07:18 KST, 위 항목), App 9.0.26 열차가 9.0.26 / v799로(같은 날 13:08 KST, 위 항목), App 9.0.27 열차가
    9.0.27 / v800으로(2026-10-31 04:31 KST, 위 항목), App 9.0.28 열차가 9.0.28 / v801로(같은 날 11:29 KST, 위 항목),
    글꼴 전환이 9.0.29 / v802로(같은 날 23:39 KST, 위 항목), Phase 6 6A가 9.0.30 / v803으로(2026-11-01 05:17 KST, 위 항목), 굽기와 탭 제목이 9.0.31 / v804로(같은 날 23:17 KST, 위 항목), Phase 6 6B가 9.0.32 / v805로(2026-11-02 05:34 KST, 위 항목), 앱 한글 Pretendard가 9.0.33 / v806으로(같은 날 13:12 KST, 위 항목), 6C와 라이트 두 증분이 9.0.34 / v807로(같은 날 21:20 KST, 위 항목), Phase 6 6D가 9.0.35 / v808로(2026-11-03 16:40 KST, 위 항목), 공개 페이지 글꼴 열차가 9.0.36 / v809로(같은 날 22:22 KST, 위 항목), 7A·아이폰 복귀·입력칸 열차가 9.0.37 / v810으로(2026-11-04 13:51 KST, 위 항목), 오너의 UI 정리 열차가 9.0.38 / v811로(2026-11-05 06:14 KST, 위 항목), 7B·숫자 고정폭·데모 단계 버튼 열차가 9.0.39 / v812로(2026-11-05 21:22 KST, 위 항목), 공개 페이지 한국어 자간·데모 단계 라벨 열차가 9.0.40 / v813으로(2026-11-06 14:53 KST, 위 항목), 7C 열차가 9.0.41 / v814로(2026-11-11 01:14 KST, 위 항목), 소리 복구 고침 열차가 9.0.42 / v815로(2026-11-11 11:55 KST, 위 항목) 나갔으므로 §1의 다음 번호 이상이다(그 전에 다른 앱 업데이트가 나가면 그다음 번호). 되돌리면 R2 내부 복사, 완료 재시도, 실패 안내와 권한 확인 중 안내가 9.0.16 동작으로 돌아오고, 이미 쓴 선택 필드는 옛 코드가 읽되 쓰지 않는다.
  - 실패한 `all` 실행의 자동 복구: 릴리스는 PRO Worker를 가장 먼저 배포하므로, 그 뒤
    단계(remote-share·signaling·Developer API smoke, App 배포, App smoke)가 실패하면 'Restore release-owned Workers
    after a failed release'가 이 릴리스의 checkpoint(artifact 12709897585)에 든 9.0.16 PRO Worker(`319f6e8f`, 릴리스 W
    `a3893f04`)를 자동으로 되돌린다. 이 릴리스는 forward floor나 계약 표지를 더하지 않으므로 이 되돌림을 막지 않고,
    그대로 받아들인다. 복사의 서명 URL은 8초 뒤 만료되므로 되돌림이 도는 몇 분 뒤에 새로 시작되는 복사는 없다. 옛 PRO
    Worker는 새 필드가 든 저장 상태를 그대로 읽고(`completionSourceEtag`와 `finalObjectKey`는 읽히되 쓰이지 않음), 최종
    객체의 `mxqr-copy-source-etag`도 옛 예약 검사를 막지 않으며, 공개 응답에는 핀이 나가지 않는다. 되돌린 동안 잃는 것은
    둘이다. 원본 ETag가 고정된 예약도 핀 검사 없이 9.0.16의 바인딩 복사로 완료된다. 그리고 시간 초과된 복사가 예약이나
    asset을 지운 뒤 늦게 커밋한 최종 객체는 R2에 고아로 남는다(옛 tombstone 정리는 staging 키만 보고 조용한 창 뒤
    tombstone을 지우기 때문이다. 이 고아는 용량 집계 밖이고, 개수는 그 창의 시간 초과 복사 수를 넘지 않는다). 같은 릴리스를 다시 돌리면 새 PRO Worker가 남은 핀과
    `finalObjectKey`를 다시 지키고, 옛 Worker가 이미 지운 tombstone은 되살리지 않는다.
  - 수동 CLI 롤백: PRO Worker를 9.0.16(checkpoint의 `319f6e8f`)으로 되돌려도 잃는 것은 위와 같다. 되돌리기 전에 PRO
    Worker 로그의 최근 `media_copy`에 `timeout`·`network` 이유가 있었는지(늦게 커밋될 수 있는 복사) 보고, 있었다면
    forward fix를 우선한다. 그래도 되돌린다면 그 뒤 지운 업로드의 최종 객체가 R2에 남을 수 있음을 받아들인다. 객체 키가
    그대로라는 것만으로는 되돌림이 안전하다는 근거가 되지 않는다.
  - App만 되돌릴 때: checkpoint의 App(9.0.16 / v789, `317f176f`)은 저장 바닥(F2 뒤 795) 아래라 위 현재 경계 줄 (6)의
    순서(PRO를 `6abc7131`로, `lower 789`와 그 실행의 성공 확인, App)로만 되돌린다. 되돌린 동안 옛 App facade의 5초 제어 기한이 9.0.17 PRO 복사 경로(8초 기한) 앞에 서므로 배포 창과
    같은 일이 그동안 계속된다. 5초를 넘는 완료(복사와 대체 경로)는 facade 시간 초과로 보이고, 아직 열린 9.0.17 탭은 같은
    키 재시도로, 9.0.16 탭은 파일 전체를 다시 올려 회복하며, 남은 예약과 asset은 기존 서버 고아 정리가 치운다. ready
    미디어는 바뀌지 않는다. 9.0.16 아래로 내리면 아래 5B, 릴리스 A, '9.0.14 최소 앱 빌드'의 경계를 함께 따른다.
  - signaling: 이 릴리스의 signaling 재배포(13:40 KST)는 Durable Object를 다시 시작해 모든 Standard 방의 소켓을 다시
    잇게 했고, 이때 최소 앱 빌드 787 아래 방장은 재연결에서 거절된다(운영에서 관찰하지 않음). signaling을
    checkpoint(`2407c10c`, 릴리스 W)로 되돌리거나 다시 배포할 때는 그때의 저장 최소 빌드(F2 뒤 795) 아래 방장이
    거절된다. 그 버전은 9.0.14 이상이라 아래 '9.0.14 최소 앱
    빌드'의 Signaling 규칙 안이다.
  - remote-share, Developer API facade, Developer API는 릴리스 W `a3893f04`와 런타임 경로가 같으므로, checkpoint
    버전(`8018b4ff`, `19f49fa0`, `55c07e48`)으로 되돌려도 동작은 같다. 그 앞 기준은 아래 릴리스 W의 checkpoint다.
  - 이 릴리스는 성공해 실패 자동 복구는 돌지 않았다(recovery job skipped).
    [보고서의 Release and recovery](../design/pro-upload-reliability-2026-10-27.md#release-and-recovery),
    [복사 안전장치](../design/pro-upload-reliability-2026-10-27.md#복사-안전장치-바인딩-대체-경로와-복사-진단)
- **구조 개선 Phase 5 5B(2026-10-27 배포 뒤, 9.0.16 / v789, App만):** App을 `app`으로 배포했다(Release 40431540366,
  `a930030a`). 다른 다섯 Worker는 릴리스 W의 `a3893f04` 그대로였다(9.0.17이 여섯 Worker를 모두 다시 배포했다). 계약 표지(시스템 오디오
  `single-stereo-v3+heartbeat-state-v1`, PRO 입장 정책 표지 9.0.4), 새 바닥, D1, 비밀, 바인딩, 저장 데이터 모양은 바꾸지
  않았다.
  - 기본은 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. 되돌리면 고친 틈(G1~G6, C4-13)과 지운 옛 버전 항목(OV-A04,
    OV-B05, OV-B06, OV-A08의 시스템 오디오 부분, 코디네이터 잔재, SA-9)이 돌아올 뿐이다. 되돌린 9.0.15와 이 빌드가 한
    방에서 만나는 경우는 보고서의 '호환과 혼합 버전'과 같고, 두 빌드는 서로의 모든 시스템 오디오 프레임을 받는다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12701439839, 9.0.15 / v788 `5dd7cc1f`의 App
    `389fef92`)로 할 수 있다. 다만 9.0.15 / v788은 Phase 5.5 F2(2026-10-30) 뒤 저장 최소 빌드 795 아래이고 PRO 스냅샷
    schemaVersion 2를 처음 보내는 PRO Worker가 live라, 위 현재 경계 줄 (6)의 순서(PRO를 `6abc7131`로, App Build Floor
    workflow `lower 788`과 그 실행의 성공 확인, App)로만 되돌린다(위 현재 경계 줄 (1)). 9.0.16 아래로 내리는 App rollback은
    아래 '9.0.14 최소 앱 빌드'의 바닥 규칙을 따른다: F1과 F2가 바닥을 795로 올렸으므로 9.0.22 아래로 내리기 전에는 늘
    (PRO 단계 뒤) 바닥을 그 빌드로(9.0.13 이하면 0) 먼저 내린다. 같은
    PRO 입장 정책 표지를 가진 9.0.5 이상으로만 되돌린다(9.0.4 아래는 불가). 9.0.15 아래로 내리면 아래 릴리스 A의 경계도
    함께 따른다.
  - 바닥에 기대는 것: OV-A08(START `surface`와 SFU_READY `audience` 필수), OV-B05(방장이 게스트의 SFU 능력 표지를 읽지
    않음), OV-B06(직접 경로가 실패한 원격 피어에 READY `audience: 'remote'`)이 잃게 하는 것은 바닥 787 아래
    클라이언트(8.4.29 전 방장, 8.4.37 이하 LAN 게스트, 8.4.38~8.4.39 원격 게스트)에만 닿는다. 9.0.16 이상이 live인 동안
    바닥을 787 아래로 내리면 그 클라이언트가 다시 들어와 보고서 '호환과 혼합 버전'의 '잃는 것'을 겪을 수 있다. G1~G6,
    C4-13, SA-9, OV-A04, 코디네이터 잔재는 바닥에 기대지 않는다.
  - Worker 쪽: 이 릴리스는 Worker를 바꾸지 않았다. 지금 App은 9.0.19, PRO room은 열차 A, 나머지 넷은 9.0.18의 버전이다.
    PRO room의 바로 앞 기준은 위 열차 A checkpoint(9.0.18 `61e60919`)이고, 나머지 넷의 바로 앞 기준은 위 9.0.18
    checkpoint(여섯 모두 9.0.17 `53a66d65`), 그 앞은 9.0.17 checkpoint(다섯은 릴리스 W `a3893f04`), 그 앞은 릴리스 W의
    checkpoint다. 이 App이 기대는 Worker 쪽 경계(9.0.14 이상 App이 live인 동안 Signaling을 9.0.14 아래로 되돌리지 않음 등)는 아래 릴리스
    A와 같다.
  - 이 릴리스는 성공해 실패 자동 복구(App만 checkpoint로 되돌림)는 돌지 않았다(recovery job skipped).
    [보고서의 배포·회복](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#배포회복)
- **구버전 제거 열차 2 릴리스 A(2026-10-27 배포 뒤, 9.0.15 / v788, App만):** App을 `app`으로 배포했다(Release
  40403240275, `5dd7cc1f`). 다른 다섯 Worker는 릴리스 W의 `a3893f04` 그대로였다. 계약 표지, 새 바닥, D1, 비밀, 바인딩,
  저장 데이터 모양은 바꾸지 않았다.
  - 기본은 더 높은 SemVer와 캐시 epoch의 코드 되돌리기다. 되돌리면 지운 허용과 대체가 돌아올 뿐이고, 되돌린 빌드와
    9.0.15가 한 방에서 만나는 경우는 보고서의 혼합 버전 표와 같다.
  - 급할 때의 Cloudflare App 되돌리기는 이 릴리스의 checkpoint(artifact 12689676929, 9.0.14 / v787 `a3893f04`의 App
    `c1538002`)로 할 수 있다. 다만 9.0.14 / v787은 Phase 5.5 F2(2026-10-30) 뒤 저장 최소 빌드 795 아래이고 9.0.15
    아래라, 위 현재 경계 줄 (6)의 순서(PRO를 `6abc7131`로, (2)의 Signaling을 표지를 광고하는 `d212819f`로, `lower 787`과
    그 실행의 성공 확인, App)로만 되돌린다. 9.0.15 아래로 내리는 App rollback은 아래 '9.0.14 최소 앱 빌드'의 바닥 규칙을
    따른다: F1과 F2가 바닥을 릴리스 A 빌드(788) 위인 795로 올렸으므로 9.0.15 아래로 내리기 전에는 늘 바닥을 그 빌드로(9.0.13
    이하면 0) 먼저 내린다. 같은 PRO
    입장 정책 표지를 가진 9.0.5 이상으로만 되돌린다(9.0.4 아래는 불가).
  - A-1(C5-12 Inc 3)의 방장 규칙(ICE 복구 뒤 본 레인이 같은 짝을 잡으면 미리받기가 경로와 관계없이 물러남)은 게스트가
    9.0.14 이상이라 본 레인 머리를 어느 경로에서든 받는다는 데(Inc 1) 기대고, 바닥 787이 그것을 보장한다. 9.0.15 이상이
    live인 동안 바닥을 787 아래로 내리면 그 아래 게스트가 다시 들어와 미리받기 뒤 '파일 요청 중'에 멈출 수 있다(A-2,
    A-4의 '잃는 것'도 같다. 보고서의 '바닥이 거르지 못하는 곳'). A-1만 되돌리면 방장의 경로 허락 기계가 돌아올
    뿐이다(통신·저장 모양 변화 없음).
  - 이 App이 기대는 Worker 쪽 경계: 9.0.14 이상 App이 live인 동안 Signaling을 9.0.14 아래로 되돌리지 않는다(아래 '9.0.14
    최소 앱 빌드'). 그 밖으로 신호를 8.10.0 아래로 되돌리면 옛 Worker가 참여자 선택이 든 PIN 프레임을 버린다
    (known-accepted #12, 아래 '일반방 방장 암호'). PRO를 9.0.4 표지 아래로 되돌리는 것은 절차가 막고, 손으로 되돌리면
    길이를 실은 READY와 업로드 완료가 재시도 없이 오류로 끝나고 그대로 두기 거절은 일반 오류다(A-5의 '잃는 것').
    remote-share를 `optional` 설정 Worker로 되돌리면 업로드가 닫힌 쪽으로 실패한다(운영 값은 `required`).
  - 릴리스 W를 되돌려도 이 App은 PRO opt-in 머리글, presence/close의 세 필드, `host-auth`의 PIN 두 필드를 계속 보내 W 앞
    Worker와 같은 답을 받는다. 아래 릴리스 W와 '9.0.14 최소 앱 빌드'의 경계는 그대로다.
  - A-6을 되돌리면 루트 매니페스트와 옛 runtime 캐시 청소가 돌아온다.
  - 이 릴리스는 성공해 실패 자동 복구(App만 checkpoint로 되돌림)는 돌지 않았다(recovery job skipped).
    [보고서의 배포·회복](../design/old-version-removal-2a-app-2026-10-26.md#배포회복)
- **구버전 제거 열차 2 릴리스 W(2026-10-27 배포 뒤, Worker만, 앱 9.0.14 / v787 그대로):** 여섯 Worker를 `all`로
  배포했다(Release 40378059253, `a3893f04`). 계약 표지, 새 바닥, D1, 비밀, 바인딩은 바꾸지 않았다.
  - 코드 되돌리기가 기본이다. Worker만 바뀐 revert는 SemVer와 SW 캐시를 올리지 않아도 된다. 급할 때의 Cloudflare
    되돌리기는 이 릴리스의 checkpoint(artifact 12676946405, 9.0.14 `dd9c9d4d`의 여섯 Worker)로 할 수 있고, 증분마다의
    경계는 보고서 각 표의 '되돌리기' 행과 같다(W-1·W-3·W-4 앞 Worker는 9.0.14 이상 App의 요청을 그대로 받는다). 다만
    9.0.22(구버전 제거 열차 3) 이상 App이 한 번이라도 live가 된 뒤에는 이 checkpoint의 PRO Worker로 되돌리지 않는다
    (App을 먼저 되돌려도 같다, 아래 'PRO를 W-2 앞으로' 항목).
  - 한 Worker만 되돌릴 때의 예외: PRO만 W-2 앞으로 되돌리고 App Worker를 W-4에 두면 소유권 이전 링크의 답에
    `passwordRequired`와 `playlistSlots`가 빠진다. 9.0.24까지의 App 파서는 둘을 선택으로 받고 방 암호는 commit한 대로
    꺼져 있지만, 새 소유자 설정은 다음 스냅샷 revision까지 암호를 켜짐으로 보일 수 있다. 둘을 함께 되돌리거나 앞으로
    고친다. 9.0.25부터 App은 둘을 요구하고 그 Worker가 보내는 PRO 스냅샷 schemaVersion 1도 거절하지만, 9.0.22 이상 App이
    live가 된 뒤에는 PRO를 W-2 앞으로 되돌리지 않으므로(아래 항목, 위 현재 경계 줄 (3)) 새로 생기는 길은 없다.
  - PRO를 W-2 앞으로 되돌리는 데 새 바닥은 필요 없다. 지운 저장 이주 셋의 대상 기록은 모두 만료됐고, 부모로 되돌리면
    그 이주가 돌아올 뿐이다. 다만 W-2 앞 PRO Worker는 presence/close의 세 필드(`baseRevision`, `currentQueueItemId`,
    `playback`)를 요구한다. 9.0.14~9.0.21 App은 보내지만 9.0.22(구버전 제거 열차 3)부터 App은 보내지 않으므로 그
    Worker는 그 close를 400 `INVALID_REQUEST`로 거절한다. 그래서 9.0.22 이상 App이 한 번이라도 live가 된 뒤에는 PRO를
    W-2 앞(위 checkpoint의 `dd9c9d4d` 버전 포함)으로 손으로 되돌리지 않는다. App을 되돌려도 9.0.22 이상으로 연 탭은
    새로 고칠 때까지 세 필드 없이 close를 보낸다. 되돌리면 그런 탭을 닫은 참가자가 presence 만료(45초)까지 목록에
    남고, 새로고침과 업데이트 적용이 조용한 재개 대신 '이전 연결이 남아 있어요' 넘김 대화상자를 띄우며, 마지막 참가자가
    그렇게 떠난 방은 그 만료 뒤에야 재생을 멈추고 `sleeping`이 된다. 명시적 나가기는 fenced session close로 끝난다.
    실패 자동 복구는 실패한 릴리스의 checkpoint만 되돌리고 W 뒤 checkpoint의 PRO는 모두 W 이상이라 이 선을 넘지
    않는다. 계약 표지는 바꾸지 않고 이 문장과 [hotfix-procedure](../hotfix-procedure.md#normal-hotfix)로만 둔다(표지는
    바꾼 그 릴리스의 자동 복구만 막는다).
  - Signaling을 9.0.14 아래로 되돌리면(이미 절차 밖, 아래 9.0.14 항목) release smoke와 floor 도구가 옛 모양으로 다시 해
    보지 않고 두 원인을 적은 채 즉시 실패한다(W-3가 옛 Signaling Worker 재시도 갈래를 지움).
  - 아래 '9.0.14 최소 앱 빌드'의 경계와 PRO 입장 정책 표지(PRO·App의 9.0.4 아래 자동 복구를 막음)는 그대로다.
  - 이 릴리스는 성공해 실패 자동 복구 창(App 먼저, PRO 마지막으로 되돌리며 옛 App Worker와 새 PRO, 또는 새 Signaling과
    옛 App Worker가 섞이는 창, 지금 클라이언트에 영향 없음)은 열리지 않았다.
    [보고서의 배포·회복](../design/old-version-removal-2w-workers-2026-10-26.md#배포회복)
- **9.0.14 최소 앱 빌드(2026-10-26 배포 뒤, 최소 빌드 787):** App·PRO·remote-share·signaling·Developer API
  facade·Developer API를 `all`로 배포했다(Release 40283632968). 정본은
  [hotfix-procedure의 App Build Floor](../hotfix-procedure.md#app-build-floor)다.
  - App을 저장 최소 빌드(지금 795, Phase 5.5 F2 뒤) 아래로 CLI로 되돌리기 전에 App Build Floor workflow `lower`를 그 빌드로(9.0.13
    이하면 0) 먼저 하고 그 실행의 성공을 확인한다(지금은 그 `lower` 앞에 위 현재 경계 줄 (6)의 PRO 단계가 있다). 하지
    않으면 그 빌드의 새 입장이 다음 App 보고까지(최대 1분,
    보고하지 않는 9.0.13 이하는 최대 5분) 거절된다. Cloudflare 대시보드 되돌리기는 막을 수 없고 보고가 같은 방식으로
    강제 값을 live App으로 묶으며, 매일 Drift Audit이 저장값이 live App보다 높으면 알린다.
  - 9.0.14 이상 App이 live인 동안 Signaling Worker를 9.0.14 아래로 되돌리지 않는다. 옛 Signaling의 정확한 키 검증이
    `appBuild`를 실은 모든 `host-auth`를 `HOST_AUTH_FIRST_FRAME_INVALID`로 거절해 9.0.14 방장이 방을 만들거나 다시
    붙지 못한다(게스트는 영향 없음, 옛 대기 게스트 검증은 다른 키를 무시). App을 먼저 되돌린다(자동 복구도 그 순서).
  - PRO Worker를 9.0.14 아래로 되돌리면 최소 빌드를 담은 service-control 객체(`MusixquareServiceControl`, PRO Worker
    스크립트에 있고 다른 Worker는 `script_name = "musixquare-pro-room"`으로 묶음)가 floor 경로에 404를 답해 Signaling을
    포함한 모든 Worker의 최소 빌드가 꺼진다(모든 소비자가 0으로 읽음). floor workflow와 관리자 화면도 PRO Worker를
    앞으로 배포할 때까지 최소 빌드를 읽지도 바꾸지도 못하고, 저장값은 남아 앞으로 배포하면 돌아온다.
  - 급히 내리기: App Build Floor workflow `lower`(0이면 끔, `gh workflow run app-build-floor.yml --ref main -f
action=lower -f min_app_build=<build> -f reason="<why>"`). Production Release가 같은 동시성 그룹을 잡고 있거나
    GitHub Actions를 쓸 수 없으면 오너가 관리자 대시보드(Maintenance, App build floor 판, 내리기만)에서 내린다.
  - 실패한 올리기의 복구: PRO 앞문이 목표 빌드를 거절하거나 Signaling이 잘못 동작하면(예: 신호 smoke가 방장을 거절)
    곧바로 `lower`한다. 첫 최소 빌드는 0으로, 이후 올리기(열차 3 등)는 0이 아니라 직전에 확인된 바닥(올리기 전 마지막
    성공 실행이 증명한 저장값, 보통 올리기 직전의 같은 값 `set`)으로 내린다. `lower`는 Signaling의 방장 입장을 증명하지
    않으므로, 성공하면 첫 최소 빌드의 신호 smoke를 다시 돌려 두 방의 방장·게스트 입장과
    `legacyCompatibility.refusedBelowAppBuildFloor` = 내린 바닥을 본다. 방장이 여전히 거절되거나 그 `lower`가 실패할
    때만 0으로 내린다. 방장은 들어가는데 그 값이 내린 바닥이 아니면(유효 바닥이 0인 창) 0으로 내리지 않고 상태와 smoke를
    다시 본다.
  - 새 D1 스키마·비밀·바인딩은 없다. 자동 실패 복구는 바꾸지 않았다(올리기는 커밋 표지 뒤나 같은 동시성 그룹의
    standalone workflow에서만 일어나므로, 자동 장치만으로는 저장값이 복구 checkpoint의 App 빌드를 넘지 않는다).
    [보고서의 배포·회복](../design/forced-update-9-0-14-2026-10-25.md#배포회복)
- **9.0.0(배포 뒤):** App·PRO·remote-share·signaling·Developer API facade·Developer API를 `all`로 배포했다
  (Release 39686757595). 시스템 오디오 계약 표지가 `single-stereo-v3+heartbeat-state-v1`로 바뀌어, 그 후보가 한
  부분이라도 올라간 뒤에는 PRO·signaling·App을 표지 이전으로 부분 롤백하지 않고 앞으로 고친다. 9.0.0 앱은 시스템
  오디오 상태가 없는 하트비트 응답을 거부하고, 이전 앱은 새 응답을 거부한다. BOT 계획의 `playlist` 필드는 PRO room이
  받으므로 PRO만 되돌리면 BOT의 추가·재생 명령이 실패한다(데이터 손상 없음). App만 8.11.39로 되돌리면 꺼진 효과의
  상시 계산, 모노 왼쪽 재생, 가려진 화면의 다시 그리기, 60초 시스템 오디오 GET, PRO 재생목록 대상 결함이 돌아온다.
  새 비밀·바인딩·D1 스키마와 저장 데이터 마이그레이션은 없다. [보고서](../design/idle-compute-optimization-2026-10-22.md)
- **8.11.39(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·프로토콜·floor는 없다. 8.11.38로 되돌리면 재생 중인 줄의
  아이콘이 다시 1 px 아래로 밀리고, 삭제 때 묶인 블록이 줄마다 잘려 나가며, 남은 줄 이동과 빈 목록 안내가 나가는
  복사본과 겹친다. 저장 데이터 마이그레이션은 없다. [보고서](../design/icon-slot-cell-and-delete-sequence-2026-10-21.md)
- **8.11.38(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·프로토콜·floor는 없다. 8.11.37로 되돌리면 선택 모드를 끝낼 때
  여러 줄 블록이 pill로 갈라지며 사라지고, 선택 모드에서 누른 줄이 회색으로 남으며, 두 손가락 스크롤이 해제를 하지
  못하고, 다중 목록 창 부제가 이전 문구("곡 세트")로 돌아간다. 저장 데이터 마이그레이션은 없다.
  [보고서](../design/selection-clear-fade-press-tint-two-finger-2026-10-21.md)
- **8.11.37(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·프로토콜·floor는 없다. 직전 배포 8.11.35/v760으로
  되돌리면 우선순위 대기 중 끊긴 프리로드와 재개 후 반복 중단의 복구 공백, 원격 목록 재그리기 중 선택 pill의
  위치 오류가 돌아온다. 저장 데이터 마이그레이션은 없다. 기존 8.11.33 이하의 복구 제한은 유지한다.
  [보고서](../design/preload-recovery-and-db256-multi-2026-10-21.md#production-release-and-recovery)
- **8.11.35(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·floor는 없다. 8.11.34로 되돌리면 선택 블록이 행마다
  따로 모양을 바꾸며(해체 때 네모 모서리가 잠깐 보임), 머리글이 한 번에 바뀌고, 선택 막대가 화면 아래로 점프한 뒤
  사라지며, 아이콘이 이전 것으로 돌아간다. 저장 데이터 마이그레이션은 없다. [보고서](../design/playlist-selection-morph-and-header-crossfade-2026-10-21.md)

- **8.11.34(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·floor는 없다. 8.11.33으로 되돌리면 다중 목록·곡 이동 창의
  버튼이 다시 아래 끝에 붙고, 선택 블록은 즉시 붙으며, 삭제한 행은 연출 없이 사라진다. 저장 데이터 마이그레이션은 없다.
  [보고서](../design/playlist-dialog-inset-and-selection-motion-2026-10-21.md)

- **8.11.33 다중 재생목록(배포 뒤):** App·PRO·Developer API를 함께 `all`로 배포했다(Release 39525250036). PRO room
  Worker가 Developer API facade·공개 Worker보다 먼저 살아 있어야 새 경로가 400/503을 내지 않는다(기존 경로는 순서
  무관). 첫 실행 39524104567은 PRO room 배포 9초 뒤 remote-share smoke가 PRO Worker 안의 service-control 제한기에서
  503 `rate limit unavailable`을 받아 자동 복구됐다. remote-share·service-control 코드는 바뀌지 않아 배포 직후
  Durable Object 재시작과 겹친 것으로 보며 확정하지는 않았다. 같은 후보의 재시도는 통과했다. 되돌린 뒤 다시 배포할
  때도 같은 일이 생기면 새 실행으로 재시도한다.
  새 비밀·바인딩·D1 마이그레이션은 없고, PRO 저장소에 `pro-room:v2:slots`와 `pro-room:v2:slot-item:<id>` 키가
  더해진다(기존 활성 재생목록 배치는 그대로). **되돌리기는 파일에 대해 앞으로만 간다:** 이전 PRO Worker는 활성
  재생목록만 읽으므로 15분 유예 뒤 비활성 재생목록에만 있는 파일을 정리해 지운다. Worker를 되돌리면 그 파일 손실을
  감수하거나 앞으로 고친 배포를 해야 한다. 다음 정방향 배포는 자산이 사라진 비활성 항목을 불러올 때 지워 편집이
  막히지 않게 한다. 일반방은 호스트 메모리에만 있어 되돌려도 저장 데이터가 없다.
  [설계](../design/multi-playlist-2026-10-21.md), [PRO 구현](../design/multi-playlist-pro-2026-10-21.md)

- **8.11.32(배포 뒤):** App만 바뀌며 새 비밀·바인딩·D1·floor는 없다. 8.11.30 이하로 되돌리면 화면 보호기가
  날씨·공기·달 장면과 위치 요청으로 돌아가고(배경 이미지는 되돌린 App 산출물에 들어 있다), iPhone 길게 누르기
  글자 선택 회귀와 블로그 사진 404가 다시 나타나며, 재생목록 삭제는 예전 즉시 삭제 아이콘 pill로 돌아간다.
  저장 데이터 마이그레이션은 없다. [묶음 보고서](../design/playlist-and-platform-fixes-2026-10-20.md)

- **PRO 파일 길이 저장(8.9.6):** App·PRO 함께 `all`로 배포한다. 새 비밀·바인딩·D1
  마이그레이션·복구 floor는 없다. 기존 파일의 private asset metadata를 점진적으로
  보완하고 업로드나 재생목록을 초기화하지 않는다. 추가 길이 보고는 실패해도 재생을
  막지 않는다. 9.0.4의 PRO 입장 정책 표지 뒤로는 PRO를 이 변경 이전(8.9.5 이하)으로
  되돌리지 않는다(아래 'PRO 소유권 이전 입장 암호 끄기'). 그래서 구버전 호환 제거
  열차 2 릴리스 A부터 App은 업로드 완료가 400 `INVALID_REQUEST`를 받아도 길이
  필드를 빼고 다시 보내지 않으며, 길이 보고 경로의 404 `NOT_FOUND`도 보고를 끄지
  않고 다른 실패처럼 다음 준비 때 다시 보낸다. 그 전 App은 400이면 한 번 길이 없이
  재시도했고 404면 그 클라이언트 수명 동안 보고를 껐다.
  [상세](../design/pro-file-duration-registration-2026-10-12.md),
  [보고서](../design/old-version-removal-2a-app-2026-10-26.md)

- **PRO 자율 재생(8.9.5):** App과 PRO를 함께 배포(`all`)한다. 새
  `PRO_YOUTUBE_METADATA` 서비스 바인딩은 기존 App의 YouTube 키와 기존 공유
  assertion secret을 쓰며, 새 비밀·D1 마이그레이션·호환 floor는 없다. PRO를 먼저
  배포했을 때 이전 App의 내부 경로 404는 미확정으로 처리하고 재시도한다.
  9.0.4의 PRO 입장 정책 표지 뒤로는 PRO를 이 변경 이전으로 되돌리지 않는다. 그래서
  구버전 호환 제거 열차 2 릴리스 A부터 App은 파일 READY가 400 `INVALID_REQUEST`를
  받아도 길이 필드를 빼고 다시 보내지 않는다(그 전 App은 한 번 재시도했다). App만
  롤백해도 기존 파일 근거는 유지되지만 새 YouTube 길이 조회는 복구 전까지 미확정이
  된다.
  [상세](../design/pro-autonomous-playback-2026-10-12.md),
  [보고서](../design/old-version-removal-2a-app-2026-10-26.md)

- **PRO 선택형 입장 암호:** `passwordRequired: false` / `pin: null`이 저장될 수
  있는 배포 이후에는 이 계약을 모르는 구 PRO/App 조합으로 자동 복구하지 않는다.
  구 Worker는 공개방 입장을 막거나, PIN 변경 뒤에도 모르는 false 플래그를 남겨
  재업그레이드 때 방을 다시 공개할 수 있다. forward repair나 검증된 같은 시점
  코드·데이터 복구를 쓰고, 계약을 아는 이후 기준선(예: 8.8.x에서 8.8.0으로)으로는
  일반 rollback이 가능하다. 임의 PIN 주입이나 플래그 삭제로 우회하지 않는다.
  [계약](../design/pro-optional-entry-password-2026-10-10.md)
- **PRO 소유권 이전 입장 암호 끄기(9.0.4, 2026-10-24부터 적용):** PRO 입장 정책 계약 표지가
  `pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1`로 바뀌었다. 이 릴리스의
  PRO나 App 후보가 기준선을 대체한 뒤에는 release와 독립 recovery 워크플로가 둘을 표지
  아래로 되돌리지 않고 후보에 남긴다(`forward-repair-required`). 손으로도 되돌리지 말고
  target `all`로 앞으로 고친다. 옛 PRO는 `pin` 없는 대기 이전 레코드를 무효로 버려 진행 중인
  이전의 방을 `ownership_transfer_pending` 정지로 남기고 재시도·크론이 끝내지 못하며, 새 앱의
  `newPin` 없는 본문도 400 `INVALID_REQUEST`로 거절한다(링크는 소비되지 않음). 옛 App
  facade도 캐시된 새 앱의 본문을 400으로 거절한다. 후보가 올라가기 전에 실패한 릴리스와 이
  표지를 가진 이후 기준선으로는 일반 rollback이 된다. 이전으로 꺼진 방 상태 자체는 선택형
  입장 암호 계약의 모양이다.
  [호환성](../design/phase2-navigation-ui-shells-2026-10-23.md#호환성과-배포-순서)
- **쿠키 reader 호환:** 세션별 쿠키를 발급한 뒤 이전 App Worker로만 되돌리면 이전
  코드가 새 이름을 읽지 못해 사용자가 익명으로 보일 수 있다. 이 경계는 자동
  rollback marker로 보호되지 않는다. 지금은 8.8.0 floor가 그 이전 App으로의
  복구를 막고 있지만, floor가 바뀌면 다시 검토한다. 새 cookie reader를 유지하는
  forward fix나 선별 revert를 우선한다. 구 버전 전체 복구가 필요하면 재로그인
  영향과 남은 scoped 쿠키 처리를 함께 검토하고, 재로그인만으로 해결된다고 가정하지
  않는다. 이 문제를 D1 세션 데이터 유실과 혼동하지 않는다.
- **리버브 상한 일치:** App, PRO, API 중 일부만 복구해 서로 다른 리버브 상한이
  남지 않게 한다. 대상별 복구 순서를 새로 만들지 않고 정식 절차를 따른다.
- **PRO 공개방 입장 보호(배포되면 적용):** 이 변경 이전 PRO Worker로 되돌려도
  core의 `sessionCreateIdempotency`(입장 영수증 최대 256개, 약 108 KiB)와
  `presenceCloseIdempotency`(presence-close 영수증 최대 128개, 약 52 KiB)
  필드는 그대로 보존되지만, 이전 Worker는 둘 다 읽지도 정리하지도 alarm
  대상으로 삼지도 않는다. 되돌린 동안에는 방장 좌석 예약, 입장 throttle, 두
  전용 원장이 모두 적용되지 않는다. 8.8.0은 presence-close 영수증을 다시 공유
  participant 원장에 쓰므로, 그 원장이 차서 방장 큐·재생·미디어 제어가 막히는
  문제도 그동안은 다시 생길 수 있다. 다시 앞으로 배포하면 공유 원장의
  presence-close 영수증은 더 읽지 않고 만료(24시간) 뒤 보통의 prune이 푼다(로드할
  때 풀던 이주는 2026-10-27 배포된 구버전 제거 열차 2 릴리스 W의 W-2가 지웠다. 그래서
  공유 원장이 찬 문제는 그 영수증이 만료될 때까지 남을 수 있다, 추론). 전용 원장의
  만료됐거나 세션이 사라진 영수증은 정리된다. 그 사이 10분 안의 입장 재시도는 세션이 남아 있으면
  deterministic recovery로 같은 세션에 수렴하고, 이미 닫힌 세션이면 새 입장으로
  처리된다. 상대 Worker가 읽지 않는 원장에 영수증이 있는 presence close 재시도는
  상태 변화 없는 409를 받고, App은 이를 무시한다. 계약 marker는 없고 rollback
  floor도 바뀌지 않는다.
  [상세](../design/pro-room-admission-protection-2026-10-11.md)
- **PRO 암호 참여자 선택·퇴장 사유(배포되면 적용):** 9.0.4의 PRO 입장 정책 표지
  뒤로는 PRO를 이 변경 이전(8.9.0 전) Worker로 되돌리지 않는다. 그런 Worker는
  `existingParticipants`가 든 `POST /pin`을 400 `INVALID_REQUEST`로 거절한다.
  구버전 호환 제거 열차 2 릴리스 A부터 App은 그 거절을 다른 실패처럼 일반 오류로
  보이고("그대로 두기를 지금 쓸 수 없음" 안내는 없앴다), 모두를 내보내는 쪽으로
  대신 시도하지 않는 것은 그대로다([보고서](../design/old-version-removal-2a-app-2026-10-26.md)).
  "모두 재입장"(8.9.0은 "모두 다시 입장하게 하기")은 참여자 선택 없는 `{pin}`
  요청이다. core의
  `sessionRevocationNotices`(최대 256개, 약 36 KiB)는 이전 Worker가 그대로
  보존하지만 읽거나 정리하지 않으며, 그동안
  퇴장 사유는 붙지 않는다(코드는 계속 `SESSION_REQUIRED`). 다시 앞으로 배포하면
  인증 epoch·room generation이 맞지 않거나 만료된 항목은 첫 prune에서 정리된다.
  App만 이전으로 되돌리면 사유를 무시하고 예전처럼 동작한다. 계약 marker는 없고
  rollback floor도 바뀌지 않는다.
  [상세](../design/pro-pin-member-choice-2026-10-11.md)
- **일반방 방장 암호(8.10.0 배포 뒤):** 9.0.14 이상 App이 운영 중이면 시그널링을
  9.0.14 아래로 되돌리지 않는다. 그 아래 Worker는 `appBuild`가 든 `host-auth`를 모두
  거절한다([절차](../hotfix-procedure.md#app-build-floor)). 그래서 8.10.0 이전 Worker는
  App도 9.0.14 아래로 함께 되돌리고 최소 앱 빌드를 내린 비상 복구에서만 만난다. 이전
  Worker는 `standard-room-pin-membership-v1`과 `standard-room-pin-failures-v1`을 읽지
  않고 기능 플래그도 알리지 않아, 그 App(9.0.13 이하)은 암호만 보낸다. 그동안 "그대로
  두기"는 8.10.0 이전처럼 동작해 재연결 때 옛 암호를 다시 보내는 결함이 돌아오고,
  "모두 재입장"은 방장의 강퇴뿐이라 수정된 클라이언트는 시그널링에 남을 수 있다. 오답
  제한도 꺼지는데 방장이 고른 약한 암호는 계속 허용된다. 구버전 호환 제거 열차 2
  릴리스 A부터 App은 기능 플래그를 읽지 않고 참여자 선택을 늘 싣지만, 9.0.14 아래
  Worker에는 방장으로 들어가지 못해 그 프레임을 버리는 Worker와 만나지 않는다
  ([보고서](../design/old-version-removal-2a-app-2026-10-26.md)). 그래서 forward fix를
  우선하고, 되돌려야 하면 App도 함께 되돌린다(8.9.x의 무작위 암호로 돌아간다).
  되돌린 동안 같은 방에서 암호를 X→Y→X로 바꾸면, 다시 앞으로 배포했을 때 X 때의
  유지 목록이 되살아난다(그 기기도 자기 재연결 비밀이 있어야 한다). App만 8.10.0
  아래로 되돌리려면 먼저 최소 앱 빌드를 내려야 하고(위 '9.0.14 최소 앱 빌드'), 구버전
  제거 열차 2 릴리스 W(2026-10-27) 뒤의 시그널링은 PIN 두 필드(`desiredRoomPassword`,
  `pinMutationId`)가 없는 `host-auth`를 첫 프레임 무효로 거절한다. 되돌리기 전에 저장된 유지 목록은 방
  epoch와 verifier에 묶여 있어 그 경우 말고는 무시되고, 오답 기록은 10분 안에
  만료된다. 계약 marker는 없고 rollback floor도 바뀌지 않는다.
  [상세](../design/standard-room-owner-pin-2026-10-11.md),
  [운영](../../cloudflare/standard-room-pin-ops.md#rollback)
- **PRO 파일 길이 근거(8.10.1 배포 뒤):** PRO Worker를 8.10.0으로 되돌려도 floor는
  없다. 이전 Worker는 asset 길이 근거의 `reader`·`measuredSeconds`를 엄격히 검사하지
  않아 다시 쓸 때까지 그대로 두고, 큐 캐시에서는 지운다. 되돌린 동안에는 이전 판독기와
  업로드 길이가 다시 저장되어 이어 붙인 MP3·조각난 MP4가 짧게 읽힐 수 있다. 다시 앞으로
  배포하면 그 값들은 `reader: 2`가 없으므로 재생 때 다시 잰다. App만 되돌리면 업로드
  길이를 보내지만 새 Worker는 저장하지 않는다. 계약 marker는 없다.
  [상세](../design/pro-duration-hardening-2026-10-12.md#compatibility)
