# 닫은 항목의 근거 보관

[릴리스 기록](../release-record.md)에서 2026-12-30에 옮긴 릴리스 기록의 "최근 해결 근거" 절(2026-12-26까지 적은 것)이다.
글은 옮기기 전과 같고 링크만 이 폴더에 맞췄다. "위", "아래", "§1", "§2", "§4"와
"현재"는 옮기기 전의 릴리스 기록을 가리킨다.

닫은 근거는 이제 PR 설명에 남기고, 같은 기록 PR에서 새 [릴리스 이력](../release-history.md) 행을 더할 때만 그 행에도
적는다. 이 문서에는 더하지 않는다.

### 최근 해결 근거

9.0.832의 첫 Release 실행(44647634158)의 실패를 같은 커밋을 다시 낸 Release 44671941713으로 닫는다(9.0.832의 기록, 2026-11-20).
[Release 44647634158](https://github.com/hiefny/MUSIXQUARE/actions/runs/44647634158) attempt 1(target `app`, 09:39:47 KST 생성)에서 wrangler는 새 App
버전 `5d23f1ca`를 올려 100%로 배포하고(deployment `c088443a`, message `git:8fc3c7b7…`, created_on 09:42:06 KST) 'Current Version ID: 5d23f1ca-…'를
냈다(09:42:08 KST). 그런데 바로 뒤 배포 단계의 한 번뿐인 `wrangler deployments status --json` 읽기(09:42:08 ~ 09:42:10 KST)가 이전 배포
`0f29bc7e`(9.0.831 `046b29c6`)를 배포 전 파일과 바이트까지 같게 돌려받아, 기록 단계가 'app production version 046b29c6-… -> 046b29c6-…'를 찍고
'app deploy did not create a new 100% production version.'으로 멈췄다(`scripts/release-deployment-state.mts:1058`). 원인은 읽기 시차다: Cloudflare의
배포 목록이 배포 뒤 약 1분 동안 옛 답과 새 답을 번갈아 냈고(새 배포가 생긴 뒤의 App 읽기 여덟 번이 옛, 옛, 옛 아님[추론], 옛, 새, 옛, 옛
아님[추론], 옛. 마지막 옛 답은 wrangler 배포가 끝나고 54.7 ~ 56.5초 뒤의 요청), 기록 도구는 기다림도 다시 읽기도 없이 한 번 받은 답을 최종으로
믿었다(`.github/workflows/release.yml` 1383 ~ 1400줄, `scripts/release-deployment-state.mts` 1040 ~ 1064줄, 이 읽기에는 재시도가 없다. 되돌리기 판정,
소유 확인, 경계 확인의 읽기도 한 번 읽고 그 재시도 `QUERY_RETRY`는 명령이 오류로 끝날 때만이며, 되돌리기 명령 뒤의 확인만 버전이 어긋나면 여섯 번까지
읽는다(`VERIFY_RETRY`)). 다른 원인(100% 배포 없이 버전만 올라감, 나눠 배포, 다른 스크립트나 계정, 누가 따로 되돌림, 기록 논리 오류, R2·D1)은
증거로 배제된다. 같은 실패가 8.10.9(Release 38426762796, 2026-10-14)에도 있었다. 실패 자동 복구는 두 번 모두 아무것도 되돌리지 않았지만 그것은
우연이다: 배포 job의 되돌리기 판정은 첫 읽기가 옛 답이라 `already-restored`였고, 독립 recovery job은 첫 읽기가 새 배포를 보아 9.0.831로 되돌리기로
판정했다가 바로 뒤 소유 확인 읽기가 옛 답이라 멈췄다. 그 확인도 새 답이었다면 `wrangler rollback`이 9.0.831(`046b29c6`)을 되살렸다. 그래서
9.0.832가 운영에 남았지만 그 실행에는 커밋 표지가 없고, 릴리스 smoke 넷과 최종 소유권 확인은 돌지 않았으며, 두 복구 보고의
`already-restored`·`verified-baseline`은 옛 답을 읽은 결과이고 두 job의 R2·Worker 짝 확인도 엇갈린 답에 실패했다(보고서 §11.3). 오너가 같은 날 같은 커밋을 한 번 더 배포하기로
했고(§2 9.0.832 절의 기댄 오너 결정), 릴리스 담당은 main 머리가 `8fc3c7b7`이고 다른 Production Release와 App Build Floor 실행이 없으며 후보 artifact
14589091292가 남아 있음을 보고, 열린 PR을 머지하지 않은 채 [Release 44671941713](https://github.com/hiefny/MUSIXQUARE/actions/runs/44671941713)을
띄웠다(workflow_dispatch, target `app`, Developer API D1 false, `raise_app_build_floor` false, 13:04:32 KST 생성). 배포 뒤 분석(보고서 §11.6의 (다))이
이 실패의 닫는 근거로 적은 것은 (1) 다음 초록 App 릴리스의 checkpoint `recovery-checkpoint.json`이 `beforeVersionId` `5d23f1ca`와 `beforeMessage`
`git:8fc3c7b7…`를 보임, 또는 (2) 오너가 Cloudflare 자격으로 몇 분 동안 읽어 새 배포만 답되는 것을 확인함이었고, 같은 커밋을 다시 낸 그 실행이 (1)을
채웠다((2)의 읽기는 하지 않음): attempt 1 success(Validate 13:04:36 ~ 13:04:45, Deploy 13:04:49 ~ 13:06:54 KST, 독립 recovery job skipped). 그
checkpoint(artifact 14600771841의 `recovery-checkpoint.json`, 13:05:45 ~ 13:05:46 KST)의 App은 `beforeVersionId` `5d23f1ca`, `beforeDeploymentId` `c088443a`,
`beforeMessage` `git:8fc3c7b7…`, 곧 첫 실행이 남긴 9.0.832였으므로 걱정했던 위험(checkpoint가 옛 답 `046b29c6`을 받으면 승인 뒤의 실패나 취소가 9.0.831로 되돌림)은 일어나지 않았다(이 실행이 실패했어도
같은 코드로만 되돌아갈 수 있었음). 배포 단계의 기록은 'Current Version ID: d8f27952-…'(13:06:30 KST) 뒤 약 1.3초 안의 한 번 읽기에서 이미 새 배포
`a7b2e737`(`d8f27952` 100%, created_on 13:06:25 KST)을 보아 'app production version 5d23f1ca-… -> d8f27952-…'(13:06:31 KST)를
찍었고(`deployments/app-state.json`의 changed true, ownedByRelease true), 릴리스 smoke 넷이 통과했으며, 최종 소유권 확인(`final-verification-report.json`,
13:06:47 ~ 13:06:48 KST)이 verified였고, 커밋 표지 artifact 14599793742(`production-commit-…-44671941713-1`의 `production-committed.json`)가 남았다.
이 실행은 한 번 읽기가 이번에는 새 답을 받아 성공한 것이고, 도구의 한 번 읽기는 그대로다(§2 9.0.832 절의 릴리스 도구 항목).
[실패한 릴리스 실행](../design/app-9-0-832-train-2026-11-20.md#11-실패한-릴리스-실행).

§2 9.0.831 절의 'Full E2E 44467012706 attempt 1의 세션 초기화 화면 불투명도' 항목을 닫는다(9.0.832의 기록, 2026-11-20). 그 항목은 #616 뒤 main
`771af223`의 Full E2E 44467012706에서 `webkit-mobile` attempt 1이 `e2e/boot-splash.test.ts:266`('session reset screen › shows the splash's wordmark
and loader without text, and the page it opens continues them')의 마지막 단언에서 실패한 것이다: 페이지가 떠날 때 잰 초기화 화면의 불투명도가 0.948692로
기준 0.95 이상에 못 미쳤다(그 job만 다시 돌린 attempt 2는 통과). 그 항목이 적은 닫는 근거는 '이 단언을 기계 속도에 덜 기대게 고친 시험만의 변경이
머지된 뒤 Full E2E가 attempt 1에서 통과'였고, 9.0.832 절(배포 전)은 '배포 뒤 Full E2E의 `webkit-mobile`이 attempt 1에 통과하면 배포 기록 PR이 그
실행으로 닫는다'고 적었다. 9.0.832 열차(#618, squash `8fc3c7b7`, 2026-11-20 09:28:51 KST 머지)는 릴리스 담당의 시험만의 커밋 셋(나가기 행이 떠난 때를
재설정이 페이드인에서 잡은 기한과 견줌)과 앱 고침(보이는 페이지는 첫 프레임을 0.8초까지 기다리고, 첫 프레임이 대비 타이머를 그 프레임부터 다시 걸며
페이드인의 남은 시간을 그 전환의 시계로 읽음)을 싣고, 그 행을 다시 엄격하게 했다(프레임이 하나라도 왔으면 페이드인 끝 전에 떠날 때 실패). 그래서
적힌 닫는 근거와 다른 점은 머지된 변경이 시험만의 변경이 아니라 앱 고침을 함께 실었다는 것이다. 그 머지 뒤
main `8fc3c7b7`(운영 App 9.0.832의 메시지와 같은 커밋)의 Full E2E [44648826932](https://github.com/hiefny/MUSIXQUARE/actions/runs/44648826932)(workflow_dispatch,
2026-11-20 09:48:53 KST 생성)이 attempt 1에 통과했다: 운영 large-room R2 smoke(09:48:56 ~ 09:50:19 KST) 1 passed, `webkit-mobile`(Linux WebKit iPhone,
09:48:56 ~ 09:57:03 KST) 213 passed·10 skipped와 운영 빌드 SW 시험 1 passed, `e2e`(Linux Chromium, 09:48:56 ~ 11:17:16 KST) 1170 passed. 그 세션 초기화
행은 이제 `e2e/boot-splash.test.ts:352`에 있고(제목 그대로) 실패가 없었다. 44467012706의 값이 판독의 차이였는지 앱의 일찍 떠나기였는지는 여전히
모른다[추론]. 실제 아이폰과 아이패드에서는 보지 않았다(§2 9.0.832 절의 블라인드 기기 후보).
[9.0.832 열차 보고서의 릴리스 라운드](../design/app-9-0-832-train-2026-11-20.md#611-머지-뒤-릴리스-라운드).

§2 9.0.831 절의 '머지 뒤 Full E2E의 WebKit 설치 앱 띠 색' 항목을 닫는다(2026-11-19). 9.0.831의 머지 뒤 Full E2E 44368926825에서 `webkit-mobile`이
다시 돌려도 실패했다: `e2e/boot-splash.test.ts`의 설치 앱 띠 색에서 화면이 커지는 행이 띠 색이 0.3초 동안 오르는 사이의 중간색 프레임을 2개만 잡았다(기준 3개
이상). 그 수는 페이지보다 기계의 속도를 잰다: 로컬 Windows WebKit에서 같은 행은 6 ~ 10개(프레임 간격 약 20 ~ 60 ms, 앱이 풀린 직후의 작업과 겹침)를 잡고,
띠 색이 오르는 동안 주 스레드를 막는 흉내(프레임마다 130 ms, 또는 한 번에 400 ms)에서는 옛 시험이 두 엔진에서 CI처럼 0 ~ 2개로 실패한다(프레임마다 막을
때 1 ~ 2개). 닫는 근거는 그 항목의 (나)다: 오너가 시험만 고치기를 골랐고(2026-11-19), #616(squash `771af223`)이 프레임 수 규칙을 지우고 붙잡기가 끝나는
순간의 두 오르기를 애니메이션 시계로 읽는다(붙잡기가 끝난 순간 루트·body·로딩 화면이 정확히 띠 색, 두 오르기를 10 ~ 290 ms에서 10 ms마다 같은 시점으로
맞춰 읽고 되돌림, 같은 시작, 페이드가 끝나는 순간 정확히 앱 바탕, 엔진의 시작 0·끝 300 기록. 나머지 검사와 제목은 그대로). 그 PR의 로컬 증명: 같은
흉내(설정 둘, 네 행 × 세 번)에서 새 시험은 엔진마다 24/24(합쳐 48/48) 통과, 고장 내지 않은 페이지의 네 행 ×20은 엔진마다 80/80, 일부러 고장 낸 페이지
변형 27개 가운데 25개를 잡음(나머지 둘은 전부터의 빈틈이고 단위 시험이 잡음). #616이 2026-11-19 14:42 KST에 머지된 뒤 main `771af223`(`0889df09`
뒤로는 문서와 `e2e/boot-splash.test.ts`뿐이라 런타임은 운영 9.0.831과 같음)의 Full E2E [44467012706](https://github.com/hiefny/MUSIXQUARE/actions/runs/44467012706)(workflow_dispatch,
2026-11-19 14:42:35 KST 생성)이 통과했다: 운영 large-room R2 smoke(14:42:37 ~ 14:43:50 KST) 1 passed, `e2e`(Linux Chromium, 14:42:38 ~ 16:01:40 KST)
1170 passed, `webkit-mobile`(Linux WebKit iPhone)은 attempt 1(14:42:37 ~ 14:50:18 KST) 212 passed·1 failed·10 skipped(운영 빌드 SW 시험은 돌지 않음)였고
실패한 job만 다시 돌린 attempt 2(16:03:33 ~ 16:11:25 KST)가 213 passed·10 skipped와 운영 빌드 SW 시험 1 passed로 통과했다. 고친 네 행은 두 attempt
모두 통과했다. attempt 1의 실패는 다른 시험(`e2e/boot-splash.test.ts:266`, 세션 초기화 화면)으로, 페이지가 떠날 때 잰 초기화 화면의 불투명도가
0.948692로 기준 0.95 이상(0.2초 페이드인이 끝난 뒤에야 떠남)에 못 미쳤다(§2 9.0.831 절의 열린 항목이었고, 위 문단이 닫음). 실제 아이폰에서 오르는 모습은 보지 않았다.
[9.0.830 열차 보고서의 릴리스 라운드](../design/app-9-0-830-train-2026-11-17.md#185-머지-뒤-릴리스-라운드).

§2 9.0.27 절의 'iPhone 청취자의 LAN-direct 쌍 판정과 진단 줄, `no-lan-candidate`' 항목을 닫는다(9.0.831의 기록, 2026-11-19). 그 항목은 App 9.0.27 /
v800(2026-10-31 04:31 KST, Release 41115623163, PR #536 squash `23f29283`, App `e3457d38`)이 실은 LAN-direct 증분이다. 9.0.26 배포 직후 확인에서 iPhone
Safari 청취자의 쌍 증명이 막혀(공유자 줄 `receiver-fallback`) 공유가 SFU로 갔고, 원인(소스 읽기와 Chromium 재현, 기기 측정 아님)은 ICE-controlled 응답자인
iOS Safari가 mDNS 이름을 풀기 전에 공유자의 연결 확인을 받아 상대 후보를 prflx로 두고, PRO 규칙이 host가 아닌 형을 첫 판독에서 non-local로 끝낸
것이었다. 9.0.27은 정제 검사를 잎 모듈 `src/network/ice-selected-pair.ts`로 옮겨 PRO의 두 끝이 같은 규칙(`refined-host`, `native-host`,
`stats-host`)으로 쌍을 증명하게 하고, 두 끝의 진단 줄과 한 끝이 LAN 후보 없이 ICE 수집을 끝내면 그 경로를 그때 끝내는 `no-lan-candidate`(오너 답
2026-10-31의 첫 단계)를 더했다. 그 항목이 적은 닫는 근거는 이랬다: '배포 뒤 같은 구성(오너의 Edge 공유와 iPhone Safari 청취, 같은 Wi-Fi,
`?mxqrLog=info`)의 공유 다섯 번이 모두 열차 보고서 판정 기준의 통과(공유자의 `Publisher pair check … proven`과 `LAN route to … proven`, 그 공유 뒤 SFU
게시 없음, 청취자의 `Receiver pair check proven … by refined-host`, `by native-host` 또는 `by stats-host`와 `Receiver LAN pair proven`, 끊김 없는 소리)다.
판정은 그 보고서의 블라인드 절차로 하고 판정 기준은 확인하는 사람에게 건네지 않는다.' 2026-11-03 저녁의 공유
셋(9.0.35 위)은 모두 SFU로 끝나 그때는 열어 두었다(§2 9.0.27 절의 배포 직후 확인). 2026-11-17 23:06 ~ 23:07 KST에 오너가 운영 9.0.829(App `79634692`)의
PRO 방에서 Windows Edge(새로 연 페이지, info 기록)로 공유하고 같은 와이파이의 아이폰 홈 화면 앱(Safari 설치 앱, `/debug console`의 INFO 줄)으로 들으며 공유
다섯 번(세대 47, 49, 53, 55, 57. 줄이 없는 세대 51은 취소한 선택 창으로 본다[추론])의 두 기기 기록을 보냈다. 공유자는 다섯 번 모두
`Publisher pair check to … proven after … ms by native-host`(181 / 129 / 182 / 208 / 232 ms)와 `LAN route to … proven in … ms`(1,043 / 1,204 / 1,112 / 969 / 1,050 ms, 응답
759 / 839 / 878 / 735 / 793 ms)를 남겼고, 공유마다 `Closed unused SFU fallback for generation … (before it was prepared, …)`가 있었으며 SFU 발행 줄이
없었다. 청취자는 다섯 번 모두 `Receiver pair check proven after 569 / 565 / 542 / 541 / 570 ms by native-host (native host/mdns to host/mdns)`와
`Receiver LAN pair proven`을 남겼다. 오너는 23:2x KST에 다섯 번 모두 소리가 잘 들렸다고 알렸다(뜻만 적음). 판정은 릴리스 담당이 받은 줄을 보고서의 판정
기준과 견줘 했다. 보고서의 블라인드 나눠 줄 절차가 아니라 오너가 스스로 한 공유와 기록이다. 그래서 적힌 닫는 근거와 다른 점이 둘이다: 청취자가
Safari 탭이 아니라 아이폰 홈 화면 앱(Safari 설치 앱, info 기록은 `/debug console`의 INFO 줄)이었고, 판정이 블라인드 절차가 아니었다(오너가 스스로
공유하고 두 기기의 줄과 소리를 알렸고, 판정은 릴리스 담당이 그 줄로 함). 이 기록은 홈 화면 앱이 Safari 탭과 같은 WebKit의 WebRTC·mDNS 경로를 쓴다고
보고 같은 구성으로 받아 항목을 닫는다[추론: Safari 탭 청취로는 보지 않음]. 이 항목 밖으로 남는 것: 쌍 줄이 모두 `native-host`라 9.0.27의
정제 경로(`refined-host`)는 기기에서 보지 않았다. 다섯 번의 청취자 증명은 응답 뒤 233 ~ 363 ms로 그때의 1초 창에 637 ~ 767 ms를 남겼고, 그 앞에 한 번 한
공유는 응답 뒤 932 ms로 68 ms만 남겨, 오너가 공유자의 증명 창(`DIRECT_PAIR_PROOF_TIMEOUT_MS`, RO-20)을 2초로 늘리기로 했다(9.0.830 E, 9.0.831 /
v831로 2026-11-19 03:20 KST에 나감, §2 9.0.831 절). 아이폰은 공유마다 `WebRTC audio decoder primer blocked: AbortError` 경고 한 줄을 남겼다(숨은 음소거
primer 요소의 재생이 중단된 것. primer는 받은 트랙을 음소거로 두는 Chromium 빌드를 위한 것이고 들리는 소리는 MediaStreamAudioSourceNode가 내므로 치명적이지
않다[추론: 소스 읽기], 소리는 정상). 그 항목이 적었던 'LAN-direct에 기대는 운영 확인(R2의 null `liveExpiresAt`, 9.0.25의 숫자 거절, R2 후보 PLE-03,
§2 9.0.25 후보 2)이 iPhone Safari 청취자 구성에서는 무효가 되기 쉽다'는 이제 같은 구성에서 직결로 갈 수 있다[추론: 그 확인들은 이 다섯 번에서 보지 않았고, 다섯 번의 청취자는 Safari 탭이 아니라
홈 화면 앱].
§2 9.0.28 절의 SFU 대체 항목(닫는 근거 (2)의 Wi-Fi 밖 공유)과 §2 9.0.27 절 배포 직후 확인의 나머지는 열린 채다.
[9.0.27 열차 보고서](../design/app-9-0-27-train-2026-10-30.md),
[5. 오너 답과 no-lan-candidate](../design/app-9-0-27-train-2026-10-30.md#5-오너-답과-no-lan-candidate-2026-10-31),
[증분 노트](../design/pro-lan-direct-ios-listener-2026-10-30.md),
[9.0.830 열차 보고서의 오너 결정 E](../design/app-9-0-830-train-2026-11-17.md#1-오너-결정).

§2 9.0.41 절의 '머지 뒤 Full E2E attempt 1의 CI 복구 명세 실패' 항목을 닫는다. 그 항목은 9.0.41의 머지 뒤 Full E2E
[42852713897](https://github.com/hiefny/MUSIXQUARE/actions/runs/42852713897)의 attempt 1에서 `e2e/demo-output-recovery.test.ts:191` 'guest automatic
resume failure offers a trusted local recovery without stopping the host'가 213줄에서 재합류를 15초 기다리다 시간 초과한 것이고(실패한 job만 다시 돌린
attempt 2는 통과), 그 원인을 처음 '탭의 native 재개가 창의 1초 기다림 뒤에 닿음'으로 적었다. 9.0.42 열차의 다시 가르기가 그 원인을 바로잡았다: 부하 아래
실패 11번 모두 돌아올 때의 복원 창이 떠 있는 사이 게스트의 방 재생 하나가 실패해 같은 글자의 '실패한 재생' 창으로 바꾼 경합이었고, 탭의 재개는 50 ~
339 ms였다([9.0.42 열차 보고서 §8](../design/app-9-0-42-train-2026-11-11.md#8-머지-뒤-full-e2e의-ci-복구-명세-실패-다시-가르기와-처분)). 오너 결정
(2026-11-11)대로 9.0.42가 그 명세를 안정화하고(`e8c2454c`, 같은 부하 20 / 20) 관찰되지 않은 늦은 재개도 앱에서 대비했다. 닫는 근거로 적은 둘을 이 기록이
채웠다: 9.0.42의 배포(Release 42948976516, 2026-11-11 11:55 KST, 위 §1)와 그 머지 뒤 Full E2E [42949289047](https://github.com/hiefny/MUSIXQUARE/actions/runs/42949289047)(workflow_dispatch, main `808d0d9d`, attempt 1)
success. 그 실행의 `e2e` job(Linux Chromium, 11:55:36 ~ 13:18:43 KST)은 970 passed였고 로그에 실패, 불안정, 재시도 줄이 없으며, 고친 행
(`e2e/demo-output-recovery.test.ts:216`)은 298 / 970번째로 돌아 통과했다. Linux CI에서 한 번 통과한 기록이고 부하 아래 안정은 로컬 근거다(20 / 20). 다시
실패하면 같은 원인인지부터 본다.
[9.0.42 열차 보고서의 릴리스 라운드](../design/app-9-0-42-train-2026-11-11.md#163-머지-뒤-릴리스-라운드-2026-11-11).

§2 9.0.39 절의 '머지 뒤 Full E2E attempt 1의 채팅 시험 실패' 항목을 닫는다. 그 항목은 9.0.39의 머지 뒤 Full E2E
[42026749799](https://github.com/hiefny/MUSIXQUARE/actions/runs/42026749799)의 attempt 1에서 그 열차가 바꾸지 않은
`e2e/chat-commands.test.ts:541` '/freeze + late-join guest cannot chat'이 늦게 들어온 게스트 쪽의 `network.chatFrozen`을 15초 기다리다 시간
초과한 것이고(실패한 job만 다시 돌린 attempt 2는 935행 모두 통과), 닫는 근거를 다음 정기 Full E2E나 다음 머지 뒤 Full E2E에서 그 행이 attempt 1에
실패하지 않은 기록, 또는 그 시험을 고친 시험만 PR의 머지와 그 뒤 Full E2E의 통과로 적었다. 앞의 것을 9.0.40의 머지 뒤 Full E2E가 채웠다:
[Full E2E 42171101581](https://github.com/hiefny/MUSIXQUARE/actions/runs/42171101581)(workflow_dispatch, main `b44cbbfb`, 2026-11-06 14:53:45 KST
생성, attempt 1) success. 그 실행의 `e2e` job(Linux Chromium, 14:53:48 ~ 16:11:54 KST)은 970 passed였고 로그에 실패, 불안정, 재시도 줄이 없으며,
그 행은 215 / 970번째로 돌아 통과했다(15:09:41 KST). `5b3cfcb0`과 `b44cbbfb` 사이에서 `e2e/chat-commands.test.ts`와 채팅 코드(`src/chat/`)는
바뀌지 않았다(이 기록의 git 대조). 이것은 그 행이 첫 시도에 한 번 통과한 기록일 뿐 원인을 찾거나 고친 것이 아니다(시간에 걸린 불안정이라는 읽기는
여전히 추론). 다시 실패하면 앞선 Full E2E 실패를 고친 시험만 #554, #561처럼 시험만 PR로 다룬다.
[9.0.39 열차 보고서의 라운드 6](../design/app-9-0-39-train-2026-11-05.md#147-라운드-6-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포와-smoke-공개-확인-운영-chromium-확인-drift-audit과-머지-뒤-full-e2e-2026-11-05--11-06),
[9.0.40 열차 보고서의 라운드 5](../design/app-9-0-40-train-2026-11-06.md#137-라운드-5-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포와-smoke-공개-확인-운영-chromium-확인-drift-audit과-머지-뒤-full-e2e-2026-11-06).

'후속 작업과 유지 결정'의 채팅 시트 Tab 순환 항목(App 9.0.27 / v800 열차가 고친 휴대폰·태블릿 채팅 시트의 Tab 후보, 숨는 고정
공지와 지워지는 메시지의 포커스)을 닫는다. 그 항목의 닫는 근거는 둘이었다: 운영 App이 9.0.27 열차의 SHA라는 배포 기록과, 그
런타임을 담은 main SHA에서 이 행들이 든 `e2e/ui-comprehensive.test.ts`가 통과한 전체 E2E 실행(정기나 손 dispatch, Linux Chromium).
앞의 것은 9.0.27의 기록이 채웠다(배포 main `23f29283`, App `e3457d38`, 2026-10-31 04:31 KST
[Release 41115623163](https://github.com/hiefny/MUSIXQUARE/actions/runs/41115623163)). 뒤의 것은 9.0.29의 머지 뒤 Full E2E다:
[Full E2E 41229806902](https://github.com/hiefny/MUSIXQUARE/actions/runs/41229806902)(workflow_dispatch, main `e51dd292`, 2026-11-01
03:31 ~ 04:43 KST, attempt 1) success. `e51dd292`는 9.0.29 머지 `c4667abc` 위에 그 배포 기록(#549, 문서만)을 더한 main이고, 고친
App 런타임 넷(`src/ui/chat.ts`, `src/ui/chat-render.ts`, `src/ui/focus-target.ts`, `src/ui/manual-sync-overlay-runtime.ts`)과
`e2e/ui-comprehensive.test.ts`는 `23f29283`과 `e51dd292` 사이에서 바뀌지 않았다(6A도
바꾸지 않음). 그 실행의 `e2e` job(Ubuntu 러너, Playwright Chromium, 03:31:17 ~ 04:43:23 KST)은 787 passed였고 실패와 불안정
표시는 없었으며, 그 가운데 `e2e/ui-comprehensive.test.ts` 28행이 모두 통과했다. 고침을 덮는 다섯 행('chat sheet Tab and Shift+Tab
reach only the controls it shows', 'chat sheet keeps focus when a pinned notice is withdrawn under it', 'chat sheet keeps focus when the
message under it is cleared or pruned', 'Enter on the pinned notice X leaves focus in the chat panel', 'a message cleared or pruned under
focus leaves focus in the chat panel')이 그 안에 있다. 같은 실행의 `webkit-mobile`(94 passed·5 skipped와 운영 빌드 SW 시험 1
passed)과 운영 large-room R2 smoke(1 passed)도 통과했다. 이 실행은 6A의 PR을 열기 전에 끝나 6A의 배포 조건(앞 열차의 머지 뒤 Full
E2E, 계획 §1.4)도 채웠다(§2 6A 절). 이 항목 밖으로 남는 것: 실기기와 화면 낭독기, 9.0.27 열차 보고서의 오너 기기 확인 목록
2와 3(§2 9.0.27 절의 배포 직후 확인 항목), WebKit의 채팅 포커스 행(`webkit-mobile` 레인은 이 파일을 돌리지 않음).
[포커스 노트](../design/chat-keyboard-focus-2026-10-30.md),
[9.0.27 열차 보고서](../design/app-9-0-27-train-2026-10-30.md),
[Phase 6 6A 보고서 QA 라운드 9](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#9-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포-공개-확인과-drift-audit-2026-11-01).

9.0.20 항목의 '오너가 정할 것과 오너 단계'에서 2026-10-29 오후 오너 결정대로 UI 오너 결정 열차 9.0.23이 구현한 몫을
닫는다: 9.0.20 보고서 오너 항목 1의 등록 라벨 시험 기준과 ru 16자(1a, 22자 규칙 대신 42개 언어의 짝 배치 측정),
6(740x361 사이드바 시험을 마지막 탭 알약 기준으로), 7(ja 시작 화면 대기 알약 '準備中...'), 8(방 코드가 있는 게스트의 연결
끊김 본문), 9·12(세션 나가기 확인 하나 [남아있기 \| 나가기]와 첫 프레임부터의 위험 색조, 데모를 끝낼 수 없는 게스트도 같은
창), 10(PRO 새로고침 필요 뒤의 뒤로), 11(수동 싱크 [초기화 \| 완료], '완료'는 그대로), 13·19의 ja·zh 제목 낱말과 제목
넘침(ja `auto-phrase`, zh `keep-all`, 모든 제목 `overflow-wrap: anywhere`, ta 방장 응답 없음 제목 문구), 17의 데모 마무리
쌍(아이콘 20px, ta·ml `demo.exit`, nb·sv `demo.track_info`), 18(데모 머리글 나가기 삭제와 짧은 트랙 이름). PR #526(squash
`5a5afb0e`)이 2026-10-29 21:22 KST
[Release 40872467902](https://github.com/hiefny/MUSIXQUARE/actions/runs/40872467902)(target `app`, attempt 1 성공)로
배포됐다(운영 App `dddfabe3`, message `git:5a5afb0e…`, 최종 소유권 21:22:49 KST verified). 근거: 증분마다 테스트 먼저
커밋이 있고(9.0.23 보고서의 증분별 기록, sv 한 쌍은 QA 라운드 4), exact-main CI 40871276120이 단위 705 files / 16,710과
기존 1 skip을 통과했다. 그 가운데 이 열차의 시험은 `leave-session-confirmation.test.ts` 8, `dialog.test.ts` 69,
`keep-open-notice.test.ts` 15, `page-navigation-harness-parity.test.ts` 5, `button-label-contract.test.ts` 19,
`session-lost-copy.test.ts` 2, `peer-init-cancellation.test.ts` 54, `setup-guest-recovery.test.ts` 43,
`title-tracking-contract.test.ts` 8, `layout-fit-copy.test.ts` 5(ja 알약, ta 제목, ta·ml 나가기, nb와 sv 트랙 정보),
`exit-markup.test.ts` 5, `action-rhythm-contract.test.ts` 16, `window-exit-guard.test.ts` 3,
`pro-activation-account-copy.test.ts` 3이다. 같은 실행의 Linux Chromium critical E2E 100도 통과했다: 수동 싱크 [초기화 \|
완료] 짝(360·390·1440px), PRO 등록 라벨(42개 언어, 320 ~ 420px), 데모 마무리 쌍이 9.0.18보다 나쁘지 않음(320·340·360px.
첫 PR CI 40865852264에서는 sv 320px 하나가 실패), 나가기 확인의 첫 프레임 위험 색조, 뒤로가기 열하나. 최종 head의 자동 코드
리뷰는 없었다(§1 검증 범위). 실기기, iOS Safari, 운영 화면, 원어민 검토는 보지 않았다(§2 맨 위 9.0.23 항목, 보고서의 오너
기기 확인 목록). 9.0.20 항목에는 1b, 2, 3, 5, 14, 15, 16, 13의 제목 자간·이름표 600 줄 수, 17의 다른 9.0.19 이어진 항목이
열린 채 남고, 13·19의 남은 끊김은 §2 맨 위 9.0.23 항목에 있다.
[9.0.23 보고서의 오너 결정](../design/ui-owner-923-2026-10-29.md#오너-결정-2026-10-29),
[QA 라운드 4](../design/ui-owner-923-2026-10-29.md#4-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29).

Phase 5.5 F1(최소 앱 빌드 787 → 789)을 적고, 구버전 호환 코드 제거 열차 2 릴리스 A 항목의 배포 뒤 실기기 확인에서
'9.0.14 기기와의 혼합 방 두 방향'을 닫는다. 9.0.21 기록(#523)이 main에 들어간 뒤, 릴리스가 돌지 않을 때 App Build
Floor workflow(`main`)를 차례로 dispatch하고 각 결론과 로그를 읽었다(로그의 UTC를 KST로 바꿈).
[status 40848023346](https://github.com/hiefny/MUSIXQUARE/actions/runs/40848023346)(18:14:01 ~ 18:14:27 KST, success):
`App build floor: stored 787, effective 787, revision 1, updated 2026-10-26T07:15:03.890Z; live App 794, reported 794 at 2026-10-29T09:13:47.383Z; client read 787`.
[set 40848126333](https://github.com/hiefny/MUSIXQUARE/actions/runs/40848126333)(같은 값 `min_app_build=787`,
18:14:49 ~ 18:15:53 KST, success): `[app-build-floor] the stored floor is already 787; verifying it`와 같은 저장값의 요약
줄(revision 1, live App 794는 18:15:47 KST 보고, client read 787). 저장값이 같아 상태를 바꾸지 않고 확인만 돌았다.
[set 40848295981](https://github.com/hiefny/MUSIXQUARE/actions/runs/40848295981)(`min_app_build=789`, 18:16:05 ~
18:16:56 KST, success): `[app-build-floor] set to 789: changed (revision 1 before)`, 요약 줄은
`App build floor: stored 789, effective 789, revision 2, updated 2026-10-29T09:16:30.968Z; live App 794, reported 794 at 2026-10-29T09:16:47.454Z; client read 789`이다.
[status 40848436128](https://github.com/hiefny/MUSIXQUARE/actions/runs/40848436128)(18:17:11 ~ 18:17:37 KST, success): 같은
저장·유효 789, revision 2, client read 789. 네 실행의 로그에 경고나 실패 줄은 없었다. 바로 뒤 공개 상태(18:17:48 KST
생성)는 `minAppBuild` 789, `effectiveMinAppBuild` 789, revision 2, `liveAppBuild` 794, state `valid`였다. 그 직후 main
`096da175` 체크아웃(Node 24.22.2, `MXQR_EXPECTED_SIGNALING_VERSION` 없음, 그때 운영 signaling은 9.0.20 `d212819f`)에서
돌린 신호 입장 smoke는 `ok` true, `appBuild.build` 794로 두 신호 호스트를 엇갈려 쓴 두 방(암호 없는 방과 보호된
방)에서 방장·게스트 입장, 재접속 비밀 검사, 방장 재접속, offer·answer 중계, 보호된 방의 틀린 암호 거절을 통과했고
`legacyCompatibility.refusedBelowAppBuildFloor`가 789였다(방 코드는 적지 않음). 다시 돌리거나 `lower`한 일은 없다. 그래서
9.0.14(787)와 9.0.15(788)는 새 입장과 재접속에서 거절된다. 바닥은 입장 때 검사하므로 F1 전에 맺어진 P2P 세션은 그대로
계속된다(§1 '의존성·호환'). 그 밖에 9.0.14 기기와의 혼합 방은 바닥 읽기가 실패하거나 App 보고가 5분 넘게 멈춰 유효
바닥이 0인 창, 또는 바닥을 788 아래로 내린 동안에만 새로 생긴다(오너 정책상 그 창의 손실은 수용). 릴리스
A 항목의 그 기기 확인(로컬 파일 재생과 미리받기, 데모 시작, 방 가득 참, 관리자 알림, 보조 경로 재시작)은 운영에서 할 수
없게 됐으므로 닫는다. 9.0.22의 릴리스 안 신호 smoke(18:32:57 ~ 18:33:20 KST)도 새 signaling `36579bdf`에서 빌드 없는
방장을 789로 거절했고, 배포 뒤 Drift Audit 40850884347의 App build floor 행은 'Stored floor 789 (enforced 789) is within
the live App build 795 reported 34 s ago.'로 PASS였다. 이력 행은 따로 더하지 않았다(바닥 `set`은 Production Release가
아니고 9.0.22 행이 F1을 적음, 첫 최소 빌드와 W-verify의 선례).
[R1 보고서 QA 라운드 6](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#6-운영-전제-p2-smoke-f1-f1-신호-입장-smoke-2026-10-29),
[운영](../hotfix-procedure.md#app-build-floor).

9.0.20 기록이 열어 둔 '다음 App 릴리스의 런타임 고침: 미디어 고르기 창의 포커스 경쟁'을 닫는다. #518이 main Full E2E의
기존 실패를 조사하다 찾은 드문 경쟁으로, 키보드로 연 미디어 고르기 창에서 0초 `media-source-focus` 타이머가 아주 빠른
Tab 뒤 약 2 ms에 포커스를 첫 선택지로 되돌릴 수 있었다(WebKit, 따로 돌린 실행에서 약 10번에 1번, CI에서는 통과). UI
후속 열차 9.0.21(PR #522, squash `3bfdffcb`)이 A5(테스트 `357111fc` → 구현 `75099d8f`)로 고쳤다: 키보드로 연 창에서는
창 안의 컨트롤(창 자체는 아님)이 이미 포커스를 갖고 있으면 타이머가 포커스를 옮기지 않고, 포인터로 연 창은 지금처럼 창
표면으로 옮긴다. 근거: 2026-10-29 15:23 KST
[Release 40828643393](https://github.com/hiefny/MUSIXQUARE/actions/runs/40828643393)(target `app`, attempt 1 성공)로
배포됐고 운영 App은 이 SHA의 `06e79397`이다(message `git:3bfdffcb…`, 최종 소유권 15:23:00 KST verified). exact-main CI
40827745219에서 `player-controls.test.ts` 216개가 통과했고(A5의 'media picker initial focus' 넷 포함, 그 가운데 하나는
부모 코드에서 실패), Linux Chromium critical 98도 통과했다. 로컬 라운드 5의 탐침에서 Tab이 타이머보다 먼저 들어가면
고침을 뺀 빌드는 WebKit과 Chromium 모두 20 / 20 첫 선택지로 되돌아갔고 고친 빌드는 20 / 20 둘째 선택지에 남았다. 실제
키 입력으로는 그 기기의 WebKit에서도 경쟁이 나지 않았고(고침을 뺀 빌드도 `component-cascade` 50번 통과), 실기기와
하드웨어 키보드는 보지 않았다(§2 맨 위 9.0.21 항목, 보고서의 오너 기기 확인 9).
[9.0.21 보고서의 A5](../design/ui-followup-921-2026-10-29.md#a5-미디어-고르기-창의-포커스-경쟁-9020-기록의-다음-app-릴리스-고침),
[QA 라운드 6](../design/ui-followup-921-2026-10-29.md#6-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29).

9.0.20 항목의 '오너가 정할 것과 오너 단계'에서 배포 뒤 더한 오너 결정과 그 칩 계획이 다루는 경우를 닫는다. 오너
결정(2026-10-29 오전)은 토스트 글자를 9.0.19의 이름표 600으로 되돌리고, 잠깐 뜨는 글자와 빨간 오류 줄은 600이고 늘
있는 글은 본문 400이라는 규칙을 앱과 `/events`에 두며, 화면 보호기 트랙 제목을 600으로 올리고, 칩은 고른 700에서 한
줄에 들도록 짧은 문구와 가드 시험으로 지키며 설정·시작 화면 역할 칩은 데모의 짧은 역할 단어를 쓰는 것이다. 그 칩
계획이 다루는 경우는 9.0.20 보고서의 오너 항목 4(영어 360px 'Center Speaker' 칩), 오너 항목 13의 고른 700 몫(설정
칩, 데모 효과 칩, ml 320px 아래 탭 '설정', 데모 단계 알약의 말줄임), 로컬 WebKit 탐침(9.0.20 보고서 QA 라운드 6)이
찾은 고른 설정 칩의 두 줄(ar 320x568, ml 390x844)이다. UI 후속 열차 9.0.21(PR #522, squash `3bfdffcb`)이 W1 ~ W4와
C1 ~ C5로 구현했고 2026-10-29 15:23 KST에 Release 40828643393으로 배포됐다(운영 App `06e79397`). 근거: exact-main CI
40827745219에서 굵기 역할 계약(`weight-role-contract.test.ts` 11, 이름표 600 행 포함), 칩 폭 가드
(`chip-label-width.test.ts`, 14묶음 × 42개 언어의 고른 700 글자가 가장 좁은 상자에 4px 여유로 들고 받아들인 14개는
글자와 폭을 적음), 데모 역할 아이콘 문턱(`demo-role-icon.test.ts`), 도움말 역할 이름(`help-role-names.test.ts`)이
통과했다. 로컬 라운드 3(조립 전 `986f0c35`, main 9.0.20 런타임과 견줌)은 계산된 굵기 211쌍이 Chromium과 WebKit에서
기대대로였고, 42개 언어의 가드 묶음을 두 엔진에서 17,052번 읽어 고른 글자가 모두 700, 한 줄, 잘림 없음, 데모 단계
말줄임 0이었다. 운영에서 바뀐 화면과 실기기는 보지 않았다(9.0.21 보고서의 오너 기기 확인 목록). 제목 자간과 이름표
600 쪽의 줄 수는 9.0.20 항목에 그대로 열려 있다.
[9.0.21 보고서의 오너 지시와 결정](../design/ui-followup-921-2026-10-29.md#오너-지시와-결정),
[오너 항목 8](../design/ui-followup-921-2026-10-29.md#바꾸지-않은-것과-오너가-정할-것),
[QA 라운드 6](../design/ui-followup-921-2026-10-29.md#6-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29).

9.0.20 항목이 열어 둔 main Full E2E의 기존 실패를 닫는다. 9.0.19 배포 뒤 main `c37220df`(런타임은 9.0.19와
열차 A)에서 손으로 돌린 Full E2E [40708045873](https://github.com/hiefny/MUSIXQUARE/actions/runs/40708045873)의 실패
여섯 가운데 Chromium `complex-scenarios`의 'full session lifecycle'은 9.0.20의 `076ba95d`(시험만)가 고쳤다.
나머지 다섯은 원인을 찾아 시험만 고친 [#518](https://github.com/hiefny/MUSIXQUARE/pull/518)(squash `edd6ee94`,
2026-10-29 06:22 KST)이 고쳤다. Chromium `bootstrap-readiness-helper` 둘은 9.0.19 #510이 앱을 eager 54단계로 올린
뒤에도 도우미의 자체 시험이 53과 54를 따로 적어 두었기 때문이다(이제 도우미가 내보내는
`EXPECTED_BOOTSTRAP_STEP_COUNT`에서 끌어냄). WebKit iPhone `component-cascade`의 'action button labels share one
style across responsive layers' 세 경우(720x900 미디어 고르기 선택지 라벨이 15px 대신 14px)는 WebKit이
`setViewportSize` 뒤 다음 렌더링 갱신까지 이전 뷰포트의 cascade를 남길 수 있기 때문이다(이제 라벨 읽기가 애니메이션
프레임 둘을 먼저 기다림, 라벨 역할과 CSS는 그대로). 이 시험들은 PR과 main CI의 critical 묶음에 없고 Full E2E에서만
돈다. 근거: #518 이후 main의 Full E2E가 통과하면 닫는다는 조건대로 #518 뒤 main `edd6ee94`(런타임은 9.0.20
`226219c5`와 같음)에서 손으로 dispatch한 Full E2E
[40773241908](https://github.com/hiefny/MUSIXQUARE/actions/runs/40773241908)(2026-10-29 06:35 ~ 07:44 KST)이
success였다. `e2e`(Linux Chromium) 776 passed, `webkit-mobile`(Linux WebKit iPhone) 93 passed·5 skipped와 운영 빌드 SW
시험 1 passed, 운영 large-room R2 smoke 1 passed이고, 실패와 불안정 표시는 없다. 여섯 시험 모두 이 실행에서 돌아
통과했다. 같은 조사가 찾은 미디어 고르기 창의 포커스 경쟁은 고침이 아직 릴리스 전이라 다음 App 릴리스의 열린
항목으로 남겼다(9.0.21이 고쳐 닫음, 이 절 첫 문단).
[9.0.20 보고서의 기록](../design/ui-followup-920-2026-10-29.md#대화상자와-무관한-e2e-시험-고침).

'운영·보안'의 PRO 방 변경 영수증 원장 항목에서 (1) 원장이 찼을 때의 재생 조작 실패 안내와 (2) 같은 코드가 재생목록
바이트 예산에서 나오는 경우의 문구를 닫는다. 오너 결정(2026-10-28 아침)대로 UI 후속 열차 9.0.20(PR #516, squash
`226219c5`)이 B1(사람이 누른 PRO 재생 조작이 `ROOM_STATE_CAPACITY_EXCEEDED`로 거절되면 기존 토스트
`pro.room_state_limit`, App)과 B2(PRO 방 Worker가 용량 거절 이유를 원인별로 나누고 브라우저 경로의 재생목록 바이트
한도만 `PLAYLIST_CAPACITY_EXCEEDED`로 답함, Developer API와 BOT의 답은 그대로)로 구현했고, 2026-10-29 05:52 KST
[Release 40766362722](https://github.com/hiefny/MUSIXQUARE/actions/runs/40766362722)(target `all`, attempt 1 성공, 같은
SHA의 앞선 두 실행은 signaling smoke 실패 뒤 자동 복구)로 배포됐다. 근거: 운영 App은 이 SHA의 `50d6557f`, PRO room은
`35d4e294`다(message `git:226219c5…`, 최종 소유권 05:52:34 KST verified). exact-main CI 40762329260이 B1의 시험
19개(부모 런타임에서 11개 실패)와 B2의 Worker 시험(부모 런타임에서 9개, 검토 반영 1개 실패)을 담은 단위 696 files /
16,527과 기존 1 skip, Worker 68 files / 3,258을 통과했다. 배포 뒤 Drift Audit 40767274998은 32 pass / 0 fail / 5
manual-only였다. 원장을 채운 운영 PRO 방과 3 MiB 재생목록은 운영에서 일부러 만들지 않으므로 운영 화면의 안내는 보지
않았다(§2 맨 위 9.0.20 항목의 배포 뒤 확인).
[9.0.20 보고서의 B1](../design/ui-followup-920-2026-10-29.md#b1-pro-재생-조작-실패-안내-영수증-원장-결정-1),
[B2](../design/ui-followup-920-2026-10-29.md#b2-용량-거절-이유-나누기와-재생목록-한도-코드-영수증-원장-결정-2),
[QA 라운드 5](../design/ui-followup-920-2026-10-29.md#5-pr-ci-자동-리뷰-exact-main-ci-세-번의-릴리스와-공개-확인-2026-10-29).

UI 묶음(9.0.19) 항목의 오너 항목 셋을 닫는다: 잠긴 음향 설정 그룹의 이어 읽기(9.0.19 보고서 오너 항목 4), 숨은 설정
기기 목록 칸 삭제(오너 항목 5), 말라얄람어 수동 싱크 패널의 높이 360px 이하 압축(오너 항목 8). 9.0.20(PR #516, squash
`226219c5`)이 V2(잠긴 리버브·EQ·가상 효과 그룹의 숨은 사유를 문장 키로, 42개 언어 두 키), V1(마크업, 렌더러와 구독,
CSS, 키 둘 삭제), V3(높이 360px 이하 패널 여백, 350px 이하 44px 알약)로 고쳤고, 2026-10-29 05:52 KST Release
40766362722로 배포됐다(운영 App `50d6557f`). 근거: exact-main CI 40762329260이 V1 ~ V3의 단위 시험(부모 런타임에서 V1 5,
V2 12, V3 7 실패)과 Critical browser gate의 V3 패널 탐침('keeps the whole manual sync panel on the first screen of short
landscape phones', 42개 언어)을 Linux Chromium에서 통과했다. 9.0.20 보고서의 측정은 640x360 말라얄람어 패널이 화면 안에
다 보임을, 라운드 4의 전수 측정은 설정 오디오 상태에서 V1 탓으로 나빠진 줄이 없음을 봤다. 화면 낭독기로 V2를 듣는 것과
실기기의 짧은 가로 화면은 확인하지 않았다(§2 맨 위 9.0.20 항목).
[9.0.20 보고서의 V1](../design/ui-followup-920-2026-10-29.md#v1-숨은-설정-기기-목록-삭제),
[V2](../design/ui-followup-920-2026-10-29.md#v2-잠긴-음향-설정-그룹의-설명-문장),
[V3](../design/ui-followup-920-2026-10-29.md#v3-수동-싱크-패널의-짧은-화면과-사이드바-로고-문턱-360px).

'운영·보안'의 PRO 방 변경 영수증 원장 항목에서 (3) 파일 수백 개 일괄 삭제와 아주 작은 파일의 큰 일괄 업로드가 2분 안에
원장을 채우는 경우를 닫는다. 오너 결정(2026-10-28 아침)대로 PRO 영수증 후속 열차 A(PR #512, squash `7824d301`)가 고쳤고,
2026-10-28 22:03 KST [Release 40692809244](https://github.com/hiefny/MUSIXQUARE/actions/runs/40692809244)(target `pro-room`,
attempt 1 성공)로 배포됐다. 근거: 운영 PRO room은 이 SHA의 `a04acac1`이다(message `git:7824d301…`, 최종 소유권 22:03:50 KST
verified). PRO room smoke가 첫 시도에 새 버전을 읽었다. exact-main CI 40691518768이 이 열차의 테스트(한 창 안에서 파일 300개
삭제와 작은 파일 200개 업로드가 원장을 채우지 않음, 커밋된 삭제는 영수증을 남기지 않음, 예약 영수증은 asset이 예약 상태를
벗어나면 풀림 등, 9.0.18 PRO 방 런타임에서 제목 열둘이 실패하던 것)를 담은 Worker 68 files / 3,243을 통과했다. 배포 뒤
Drift Audit 40693134645는 32 pass / 0 fail / 5 manual-only였다. 운영 방에서 일괄 삭제가 원장을 채우지 않는 모습은 운영
원장 상태를 바깥에서 읽을 수 없어 보지 않았으므로, 그 확인은 §2 열차 A 항목의 배포 뒤 확인과 '운영·보안' 항목에
열어 둔다. R2 장애 중의 일괄 삭제는 지금처럼 원장을 채울 수 있다(보고서 '한계').
[열차 A 보고서의 QA 라운드 3](../design/pro-receipt-followup-a-2026-10-28.md#qa-라운드-3pr-ci-자동-리뷰-exact-main-ci-배포와-공개-확인).

'운영·보안'의 PRO 방 변경 영수증 원장 항목에서 (4) BOT 재생 명령의 24시간 울타리를 닫는다. 오너 결정(2026-10-28 아침):
추천대로 울타리를 두지 않고 근거만 적는다. BOT의 24시간 Developer 변경 영수증도 그대로 둔다. 근거는 RO-53의 BOT 문단(열차 A
커밋 `e7a4f572`, 리베이스 전 `5c65dacf`)에 있다. 같은 `requestId`를 다시 보내는 곳이 없다. 채팅은 메시지마다 새 `requestId`를 만들고
(`src/ui/chat.ts`의 `createProRoomIdempotencyKey()`, 1220~1223행), App Worker는 BOT 컨텍스트와 실행을 한 번씩만 부른다
(`cloudflare/pro-bot.ts` 2212~2221행, 2284~2293행). 손본 클라이언트가 일부러 다시 보내도 새 `requestId`와 같은 권한 검사와
같은 BOT 한도(멤버마다 분당 3회, 방마다 시간당 100회)를 받으므로 울타리가 더 막는 것이 없고, 울타리를 두면 BOT 추가와 공개
API가 함께 쓰는 Developer 변경 원장을 쓴다. 런타임 변경은 없다.
[열차 A 보고서의 4번의 근거](../design/pro-receipt-followup-a-2026-10-28.md#4번의-근거).

구버전 호환 코드 제거 열차 2 릴리스 W의 '배포 직후 floor 도구 운영 확인(W-verify)' 항목을 닫는다. 2026-10-27 03:34 KST
릴리스 W 배포([Release 40378059253](https://github.com/hiefny/MUSIXQUARE/actions/runs/40378059253), target `all`, smoke와
공개 자산 확인)가 끝나고 같은 동시성 그룹에 돌거나 기다리는 실행이 없을 때 App Build Floor workflow를 `set`,
`min_app_build=787`(같은 값, 이유 'W-verify: same-value check after release W (old-version removal train 2)')로 dispatch했다.
[set 40379025557](https://github.com/hiefny/MUSIXQUARE/actions/runs/40379025557)(03:35~03:36 KST, attempt 1, success)의 로그는
`[app-build-floor] the stored floor is already 787; verifying it`와
`App build floor: stored 787, effective 787, revision 1, updated 2026-10-26T07:15:03.890Z; live App 787, reported 787 at 2026-10-26T18:35:47.831Z; client read 787`
두 줄이다. 저장값이 같아 상태를 바꾸지 않았고(revision 1 그대로) `verifyFloor`만 돌았다: opt-in 머리글을 보낸 PRO 카나리아
쌍(가짜 방 000001, 빌드 786 거절과 787 입장), PIN 두 필드를 실은 Signaling 탐침의 786 거절(close 1008
`APP_UPDATE_REQUIRED`), 그 확인보다 새 매분 보고, 페이지 읽기 787. Signaling 탐침은 실패한 시도마다 줄을 남기므로
(`scripts/app-build-floor.mts`의 `verifySignalingGate`) 첫 시도에 통과했다. PRO 쌍(`verifyProGate`)은 일시적인 답(429, 5xx,
답 없음)일 때만 줄을 남기므로, 로그는 그런 답이 없었다는 것만 보여 주고 일시적이지 않은 어긋남을 3초 간격으로 조용히 다시
물었는지는 보여 주지 않는다. 실행이 성공했으므로 PRO 쌍도 통과했다. 그래서 W-2·W-3에서 고친
floor 증명이 운영 Worker 위에서 통과했고, 열차 3의 바닥 올리기 조건이 채워졌다. 같은 릴리스의 신호 smoke는 바닥 787에서
빌드 787 방장·게스트 입장과 빌드 없는 방장의 정확한 거절을 처음 봤다(위 강제 업데이트 항목). W-verify는 상태를 바꾸지
않은 확인이라 이력 행을 따로 더하지 않았다(릴리스 행 하나).
[릴리스 W 보고서 QA 라운드 5](../design/old-version-removal-2w-workers-2026-10-26.md#5-pr-ci-codex-exact-main-ci-배포와-w-verify-2026-10-27),
[운영](../hotfix-procedure.md#app-build-floor).

강제 업데이트 열차의 '첫 최소 빌드' 항목(오너 결정 Q2)을 닫고 허용 위험 #13(버전 입장 제한 없음)을 은퇴한다.
2026-10-26 16:10 KST 9.0.14 / v787 배포([Release 40283632968](https://github.com/hiefny/MUSIXQUARE/actions/runs/40283632968),
target `all`, smoke와 공개 자산 확인) 뒤 App Build Floor workflow를 차례로 dispatch하고 각 결론을 읽었다.
[status 40284433812](https://github.com/hiefny/MUSIXQUARE/actions/runs/40284433812)(16:13 KST, success):
`App build floor: stored 0, effective 0, revision 0, updated never; live App 787, reported 787 at 2026-10-26T07:12:51.567Z; client read 0`.
[check 40284513979](https://github.com/hiefny/MUSIXQUARE/actions/runs/40284513979)(16:14 KST, success):
`GitHub OIDC check passed for hiefny/MUSIXQUARE/.github/workflows/app-build-floor.yml@refs/heads/main`. Codex P1 수정
`66c90420`(`workflow_ref`) 뒤의 실제 토큰 첫 증명이다.
[set 40284593490](https://github.com/hiefny/MUSIXQUARE/actions/runs/40284593490)(16:15~16:16 KST, success, `-f
min_app_build=787`): `set to 787: changed (revision 0 before)`, 이어 공개 상태, PRO 앞문의 786 거절과 787 입장,
Signaling의 786 `host-auth` 거절, 그 변경보다 새 매분 보고, 페이지 읽기 787을 확인했다. 요약 줄은
`App build floor: stored 787, effective 787, revision 1, updated 2026-10-26T07:15:03.890Z; live App 787, reported 787 at 2026-10-26T07:16:24.985Z; client read 787`이다.
독립 확인(16:22 KST): 공개 상태 `minAppBuild` 787·`effectiveMinAppBuild` 787·revision 1·
`liveAppBuild` 787, 페이지 읽기 `{"effectiveMinAppBuild":787}`, 가짜 방 000001의 PRO bootstrap은 `X-MXQR-App-Build`
786과 헤더 없음에 426 `{"error":"APP_UPDATE_REQUIRED","minAppBuild":787}`, 787에 200 `pin_required`.
[Drift Audit 40285137773](https://github.com/hiefny/MUSIXQUARE/actions/runs/40285137773)의 App build floor 행 PASS.
그래서 버전 입장 제한이 운영에서 켜졌고 #13은 은퇴했다([은퇴 기록](../known-accepted.md#retired-risks)). 이력 행은
더하지 않았다(배포 기록과 같은 PR). runbook의 `set` 직후 Signaling 787 입장 smoke 결과는 이 기록에 없다. 대신 오너가
16:33 KST에 9.0.14로 일반방을 만들고 정상으로 들어갔다(787 방장 입장). 방장과 게스트의 787 입장은 2026-10-27 릴리스 W의
신호 smoke가 운영에서 처음 함께 봤고(위 강제 업데이트 항목), 실제 옛 탭의 거절은 그 항목의 오너 확인으로 남는다.
[보고서 QA 라운드 7](../design/forced-update-9-0-14-2026-10-25.md#7-pr-ci-exact-main-ci-배포와-첫-최소-빌드-2026-10-26),
[운영](../hotfix-procedure.md#app-build-floor).

허용 위험 #18(일반방 격리 제어 경로가 망 전환에서 끝남)은 오너 실기기 확인(2026-10-25, 운영 9.0.10 / v783)으로
은퇴하고, 8.11.25 보조 연결 ICE restart 실기기 항목을 닫는다. 일반방에서 방장은 집 와이파이에 두고, 게스트는
오너 기기의 Safari 탭을 `?mxqrLog=info`로 열었다(기종은 적지 않음). 게스트가 같은 와이파이에서 현재 대기열
항목을 직접 받은 뒤(이 직접 전달이 격리 제어 경로를 만든다) 와이파이를 꺼 LTE로 옮겼다. 연결 끊김 창이 뜨지
않았고 소리가 이어졌으며, LTE에 있는 동안 방장의 일시정지와 재생이 기기에 바로 반영됐다. 게스트
`/debug console`(UTC, KST는 +9시간): 06:55:22.341 `[Peer] ICE (try 1): local=host, remote=host`, 06:55:22.342
`[Peer] Connection type: local`, 06:55:22.451
`[Guest] PLAY for current queue item with no buffer/pipeline; requesting file`, 와이파이 끔, 06:56:05.155
`[Transport] Restarting isolated control ICE (1/2)`, 06:56:05.378 `[HostPresence] ok -> unresponsive (host)`,
06:56:05.703 `[Transport] Restarting established Standard-room ICE within disconnect grace`, 06:56:08.356
`[Transport] Isolated control ICE recovered`, 06:56:08.565 `[Peer] ICE (try 8): local=relay, remote=srflx`,
06:56:09.389 `[HostPresence] unresponsive -> ok (host)`. 보조 경로는 재시작 시작 뒤 3.2초에 회복했고 원래 경로도
같은 유예 안에서 재시작해 relay 쌍으로 이어졌다. 닫는 조건(창·재접속 없이 재생과 조작이 이어지고 게스트 콘솔에
`Restarting isolated control ICE` 다음 `Isolated control ICE recovered`)을 채운다. 같은 세션의 앞선 시도는
트랙이 이미 재생 중일 때 다시 들어와 직접 전달이 없었고(보조 경로가 생기지 않음) 원래 경로의 재시작 줄만
남았으므로 근거에서 뺐다. 확인하지 않은 것: Android 폰, 방장 콘솔, 그리고 닫는 조건과 별도로 회귀로 보던
두 단계인 같은 공유기의 다른 SSID로 옮기는 IP 변경과 원격(LTE) 게스트가 와이파이로 오는 방향(기록에 이미
복구됨으로 적힌 방향). 다른 SSID 단계는 오너 결정 P4-D15 A대로 범위를 적고 닫는다. 이 회귀들은 따로 열린
항목을 두지 않고 Phase 4 기기 라운드(위 4A 배포 뒤 실기기 확인)의 단계로 남는다. 이 확인은 보조 경로의 기한과
재시작이 아직 제어 격리에 있던 9.0.10 코드에서 했다. 은퇴 기록(#491)은 C5-9를 결함이 나오지 않으면 하지
않는다고 적었지만(P4-D6 A), 같은 날 오너 결정(약 16:30 KST)으로 C5-9와 C5-10의 제어 격리 부분이 네 번째 앱 열차
4D로 갔고(9.0.11 / v784, 2026-10-25 21:30 KST 배포), 이 확인이 4D 기기 확인의 기준선이 된다(위 4D 항목,
[4D 보고서](../design/phase4-4d-side-route-owner-2026-10-25.md#오너-결정)).
[허용 위험 은퇴 기록](../known-accepted.md#retired-risks),
[독립 검증](../design/side-ice-restart-independent-verification-2026-10-20.md),
[통합 릴리스 검증](../design/transport-release-bundle-2026-10-19.md#남은-실기-확인).

App 9.0.8/v780의 두 수정은 오너 실기기 확인(2026-10-25, 오너 보고 "실기결과 완벽. 유튜브도 눈금선도",
기기·OS 목록은 받지 않음)으로 닫는다. 일반방 YouTube 첫 재생 뒤 방장 스피커 기준(PR
[#484](https://github.com/hiefny/MUSIXQUARE/pull/484))과 iOS 멈춤 화면 스펙트럼 눈금선 색(PR
[#483](https://github.com/hiefny/MUSIXQUARE/pull/483))은 exact-main `8c3fdcab`의
[CI 40122288691](https://github.com/hiefny/MUSIXQUARE/actions/runs/40122288691),
[Release 40123156024](https://github.com/hiefny/MUSIXQUARE/actions/runs/40123156024) attempt 1로 2026-10-25
04:00 KST에 배포했다(앞선 실행의 일시 브리지 502는 자동 복구, §1). 보고서에 적은 한계(게스트 시작 리드가 직전
방장 시작을 따라감, 게스트 fallback이 예정 시각을 노림, iOS 원인은 WebKit 소스 근거)는 그대로다.
[YouTube 근거](../design/youtube-host-speaker-reference-2026-10-25.md),
[눈금선 근거](../design/spectrum-grid-ios-color-2026-10-25.md).

App 8.11.37/v762의 두 프리로드 복구 결함은 PR [#436](https://github.com/hiefny/MUSIXQUARE/pull/436),
exact-main `56721c76`의 [CI 39580783569](https://github.com/hiefny/MUSIXQUARE/actions/runs/39580783569),
[Release 39581781117](https://github.com/hiefny/MUSIXQUARE/actions/runs/39581781117) attempt 1로 배포했다.
원본의 두 실패를 재현한 뒤 37개 복구 검사·관련 3,623개 검사와 native 4조건·8파일을 검증했고,
최종 로컬 단위 13,681 pass, main 단위 13,680 pass / 1 Windows-only skip, 브라우저 73 pass,
운영 smoke 4/4·최종 소유권·coherent marker·공개 7자산 해시·Drift 31 pass / 5 manual-only를 확인했다.
64 KiB 청크·로컬 기준 및 적응형 최대 256 KiB는 유지하며, 위 실기·대규모·실제 공급자 한계는 닫지 않는다.
[복구·다중 수신·배포·한계 근거](../design/preload-recovery-and-db256-multi-2026-10-21.md#production-release-and-recovery).

App 8.11.20/v723의 일반 직접 파일·프리로드 수신확인 제어는 PR
[#399](https://github.com/hiefny/MUSIXQUARE/pull/399), exact-main `416f5ee4`의
[CI 39081289549](https://github.com/hiefny/MUSIXQUARE/actions/runs/39081289549),
[Release 39081701815](https://github.com/hiefny/MUSIXQUARE/actions/runs/39081701815)
attempt 1의 운영 smoke 4종·최종 소유권·부분 릴리스 호환성·coherent marker,
공개 8 GET 후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포를
완료했다. 테스트 중 발견한 private hello의 입장 순서 결함도 재현·수정·재검증했다.
실제 Android 사건·고RTT 처리량·혼합 버전 성능 한계는 위 열린 항목에 유지한다.
[설계·실패 원인·검증·배포·복구](../design/receiver-credit-file-transfer-2026-10-18.md#release-and-recovery).

App 8.11.19/v721의 프리로드 64 KiB 최소 완화는 PR
[#397](https://github.com/hiefny/MUSIXQUARE/pull/397), exact-main `eea5a842`의
[CI 39074808159](https://github.com/hiefny/MUSIXQUARE/actions/runs/39074808159),
[Release 39075260878](https://github.com/hiefny/MUSIXQUARE/actions/runs/39075260878)
attempt 1의 운영 smoke 4종·최종 소유권·부분 릴리스 호환성·coherent marker,
공개 7 GET 후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비를
완료했다. 실제 Android 사건과 심한 느린 망 지연은 위 열린 항목에 유지한다.
[변경·검증·배포·복구](../design/preload-capacity-validation-2026-10-18.md#release-and-recovery).

App 8.11.18/v720의 시작 화면 버튼 전환 크로스페이드(오너 지적·결정 2026-10-18)는 PR
[#395](https://github.com/hiefny/MUSIXQUARE/pull/395), exact-main `06e26645`의
[CI 39067630261](https://github.com/hiefny/MUSIXQUARE/actions/runs/39067630261),
[Release 39068051083](https://github.com/hiefny/MUSIXQUARE/actions/runs/39068051083)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다. PR 자동 리뷰
지적은 없었다. 헤드리스 프레임 캡처와 단위·브라우저 테스트만 있으므로 실제 기기 확인은 아래
실기기 항목에 남긴다.
[원인·변경·검증·배포·복구](../design/setup-actions-transition-2026-10-18.md#release-and-recovery).

App 8.11.17/v719의 시작 화면 캐러셀 간격·다크 아이콘 원(오너 결정 2026-10-18)은 PR
[#393](https://github.com/hiefny/MUSIXQUARE/pull/393), exact-main `ee9cd197`의
[CI 39063986797](https://github.com/hiefny/MUSIXQUARE/actions/runs/39063986797),
[Release 39064457697](https://github.com/hiefny/MUSIXQUARE/actions/runs/39064457697)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다. PR 자동 리뷰
지적은 없었다. 스크린샷 픽셀 측정과 브라우저 테스트만 있으므로 실제 기기 확인은 아래 실기기 항목에
남긴다.
[요청·변경·검증·배포·복구](../design/setup-carousel-spacing-2026-10-18.md#release-and-recovery).

App 8.11.16/v718의 휴대폰 세로 시작 화면 보이는 기준 가운데 정렬(오너 지적 2026-10-18)은 PR
[#391](https://github.com/hiefny/MUSIXQUARE/pull/391), exact-main `6a934577`의
[CI 39056172118](https://github.com/hiefny/MUSIXQUARE/actions/runs/39056172118),
[Release 39056678732](https://github.com/hiefny/MUSIXQUARE/actions/runs/39056678732)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다. PR 자동 리뷰
지적은 없었다. 스크린샷 픽셀 측정과 브라우저 테스트만 있으므로 실제 기기 확인은 아래 실기기 항목에
남긴다.
[원인·변경·검증·배포·복구](../design/setup-mobile-visible-centering-2026-10-18.md#release-and-recovery).

App 8.11.15/v717의 휴대폰 세로 시작 화면 가운데 정렬(오너 요청 2026-10-18)은 PR
[#389](https://github.com/hiefny/MUSIXQUARE/pull/389), exact-main `d51eb367`의
[CI 39053792906](https://github.com/hiefny/MUSIXQUARE/actions/runs/39053792906),
[Release 39054268521](https://github.com/hiefny/MUSIXQUARE/actions/runs/39054268521)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다. PR 자동 리뷰
지적은 없었다. 헤드리스 Chromium 측정과 브라우저 테스트만 있으므로 실제 기기 확인은 아래 실기기
항목에 남긴다.
[변경·검증·배포·복구](../design/setup-mobile-centering-2026-10-18.md#release-and-recovery).

App 8.11.14/v716의 일반방 YouTube 지연 heartbeat 보정은 PR
[#387](https://github.com/hiefny/MUSIXQUARE/pull/387), exact-main `e47d0bb5`의
[CI 39038651880](https://github.com/hiefny/MUSIXQUARE/actions/runs/39038651880),
[Release 39039136092](https://github.com/hiefny/MUSIXQUARE/actions/runs/39039136092)
attempt 1 성공·운영 smoke 4종·공개 6 GET 후보 해시 일치·최종 소유권·Drift 31 pass로
배포 준비 항목을 닫았다. 실제 Android 프리로드 사건의 인과관계는 위 항목에 남긴다.
[수정·재현·배포 근거](../design/youtube-heartbeat-delay-fix-2026-10-17.md).

App 8.11.13/v714의 방 만들기 QR 깜빡임 수정(오너 요청 2026-10-17)은 PR
[#385](https://github.com/hiefny/MUSIXQUARE/pull/385), exact-main `600f6046`의
[CI 39033815131](https://github.com/hiefny/MUSIXQUARE/actions/runs/39033815131),
[Release 39034289195](https://github.com/hiefny/MUSIXQUARE/actions/runs/39034289195)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다.
Codex P2 1건(앞선 QR 라이브러리 로드 실패 시 재시도 없음)은 `f8548a9a`에서 고치고 회귀
테스트로 고정했다. 헤드리스 Chromium 프레임 확인과 단위·브라우저 테스트만 있으므로 실제 기기
확인은 아래 실기기 항목에 남긴다.
[변경·검증·배포·복구](../design/setup-qr-reveal-2026-10-17.md#release-and-recovery).

App 8.11.11/v711의 업데이트 대화상자 어디서나(오너 결정 2026-10-17)는 PR
[#381](https://github.com/hiefny/MUSIXQUARE/pull/381), exact-main `019d5101`의
[CI 39004078601](https://github.com/hiefny/MUSIXQUARE/actions/runs/39004078601),
[Release 39004520681](https://github.com/hiefny/MUSIXQUARE/actions/runs/39004520681)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다.
Codex P2 2건은 `d1a3995d`에서 고치고 회귀 테스트로 고정했다. 2026-10-11 방 안 안내와
8.11.6 재접속 적용의 실기기 항목은 그 동작이 사라져 같은 PR에서 8.11.11 항목으로
바꿨다. 로컬 데스크톱 Chromium 확인과 단위 테스트만 있으므로 실제 기기 확인은 아래
실기기 항목에 남긴다.
[변경·검증·배포·복구](../design/update-dialog-everywhere-2026-10-17.md#release-and-recovery).

App 8.11.10/v709의 설명 글로우·묶음 중앙 정렬(오너 결정 2026-10-17)은 PR
[#379](https://github.com/hiefny/MUSIXQUARE/pull/379), exact-main `68fb3f9c`의
[CI 38995509028](https://github.com/hiefny/MUSIXQUARE/actions/runs/38995509028),
[Release 38995961690](https://github.com/hiefny/MUSIXQUARE/actions/runs/38995961690)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker,
공개 19 GET의 후보 해시 일치로 배포 준비 항목을 닫았다. 자동 리뷰 P2 1건은
효과 전 글자 경계와 alpha 임곗값 경계가 다른 점을 독립 확인하고 테스트 기준을
교정해 처리했으며 제품 정렬을 다시 이동하지 않았다. 역사 진단은 원문을 보존했다.
기록 작성 시점인 11:46 KST에 로컬/원격 main은 `68fb3f9c`로 같고 checkout은 clean이다.
이 기록 병합 뒤 최종 fast-forward·diff 확인을 수행한다. 실제 iPhone·live 공급자·성능
한계는 유지한다. [변경·검증·배포·복구](../design/screensaver-caption-glow-centering-2026-10-17.md#release-and-recovery).

App 8.11.9/v708의 뒤로가기로 맨 위 창 닫기(오너 결정 2026-10-17)는 PR
[#377](https://github.com/hiefny/MUSIXQUARE/pull/377), exact-main `5cbfaadf`의
[CI 38977359502](https://github.com/hiefny/MUSIXQUARE/actions/runs/38977359502),
[Release 38978044549](https://github.com/hiefny/MUSIXQUARE/actions/runs/38978044549)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 5 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다.
로컬 데스크톱 Chromium 확인과 단위 테스트만 있으므로 실제 기기의 뒤로 버튼·제스처는 아래
실기기 항목에 남긴다.
[변경·검증·배포·복구](../design/back-closes-top-window-2026-10-17.md#release-and-recovery).

App 8.11.8/v707의 승인된 diffusion 01 시계 배경은 PR
[#375](https://github.com/hiefny/MUSIXQUARE/pull/375), exact-main `e0d71731`의
[CI 38950054085](https://github.com/hiefny/MUSIXQUARE/actions/runs/38950054085),
[Release 38950797624](https://github.com/hiefny/MUSIXQUARE/actions/runs/38950797624)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker,
공개 19 GET의 후보 해시 일치로 배포 준비 항목을 닫았다. 새 이미지 7개는 승인된
처리 결과와 동일하고 이전 이미지 7개도 보존했다. 물리 화면의 밴딩 부재를 보장하지
않으며 실기기 항목은 유지한다.
[변경·검증·배포·복구](../design/screensaver-diffusion-clock-2026-10-17.md#release-and-recovery).

App 8.11.7/v705의 백그라운드 복귀 대화상자 하나만(오너 결정 2026-10-17)은 PR
[#373](https://github.com/hiefny/MUSIXQUARE/pull/373), exact-main `4d1e0011`의
[CI 38944217887](https://github.com/hiefny/MUSIXQUARE/actions/runs/38944217887),
[Release 38945082862](https://github.com/hiefny/MUSIXQUARE/actions/runs/38945082862)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 4 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다.
단위 테스트만 있으므로 실제 방의 백그라운드 복귀는 아래 실기기 항목에 남긴다.
[수정·검증·배포·복구](../design/resume-dialog-dedup-2026-10-17.md#release-and-recovery).

App 8.11.6/v704의 재접속 때 대기 업데이트 적용(오너 결정 2026-10-16)은 PR
[#371](https://github.com/hiefny/MUSIXQUARE/pull/371), exact-main `1a2fb442`의
[CI 38933446890](https://github.com/hiefny/MUSIXQUARE/actions/runs/38933446890),
[Release 38934335022](https://github.com/hiefny/MUSIXQUARE/actions/runs/38934335022)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker, 공개 4 GET의
후보 해시 일치와 Drift 31 pass / 0 fail / 5 manual-only로 배포 준비 항목을 닫았다.
데스크톱 앱 브라우저 창의 로컬 preview 실측(첫 화면 1.2초, 초대 링크 1.4초 적용)은
실제 기기·운영 환경의 다시 열기를 대신하지 않으므로 아래 실기기 항목을 유지한다.
[수정·검증·배포·복구](../design/update-apply-on-reopen-2026-10-16.md#release-and-recovery).

App 8.11.5/v702의 작은 캡션 획 손실 대응은 오너의 Windows 수정 비교판 정상 확인,
PR [#369](https://github.com/hiefny/MUSIXQUARE/pull/369), exact-main `a8b37386`의
[CI 38916351290](https://github.com/hiefny/MUSIXQUARE/actions/runs/38916351290),
[Release 38917295260](https://github.com/hiefny/MUSIXQUARE/actions/runs/38917295260)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 Worker 호환성·coherent marker, 공개 144 GET의 후보 해시 일치·16/16 검사 통과로 배포 준비 항목을 닫았다.
캡션은 글자별 소형 텍스처 대신 묶음 canvas를 사용한다. 격리 Chromium 16·Windows
WebKit 16건과 앱의 12개 caption sample에서 내부 획 누락을 찾지 않았지만,
원래 하드웨어 현상의 자동 재현이나 모든 GPU·물리 iPhone 검증을 뜻하지 않는다.
아이폰 실기 항목은 유지한다.
[수정·검증·배포·복구](../design/screensaver-caption-rendering-2026-10-16.md#release-and-recovery).

App 8.11.4/v701의 화면 보호기 이미지 배경·호환 전경은 PR
[#367](https://github.com/hiefny/MUSIXQUARE/pull/367), exact-main `813a0220`의
[CI 38909124622](https://github.com/hiefny/MUSIXQUARE/actions/runs/38909124622),
[Release 38909891395](https://github.com/hiefny/MUSIXQUARE/actions/runs/38909891395)
attempt 1의 운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker와
공개 144개 자산의 exact-main 후보 해시 일치(20/20 검사)로 배포 준비 항목을 닫았다.
139개 배경 이미지는 지연 로딩되며 앱 초기 shell에 들어가지 않는다.
Windows WebKit 외형 비교는 아이폰 실기 검증을 대신하지 않아 아래 실기기 항목에 남긴다.
[수정·검증·배포·복구](../design/screensaver-image-backgrounds-2026-10-16.md#release-and-recovery).

App 8.11.3/v700의 글자 굵기 최대 700(오너 결정 2026-10-16)은 PR
[#365](https://github.com/hiefny/MUSIXQUARE/pull/365), exact-main `0041d5be`의
[CI 38875238552](https://github.com/hiefny/MUSIXQUARE/actions/runs/38875238552)(의존성 설치 실패 작업만 attempt 2 재실행),
[Release 38876050306](https://github.com/hiefny/MUSIXQUARE/actions/runs/38876050306)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v700·공개 CSS·페이지의 700 초과 0건·공개 OG 이미지 해시를 확인해 배포 준비 항목을 닫았다.
Drift 31 pass / 0 fail / 5 manual-only를 확인했다.
[수정·검증·배포·복구](../design/max-font-weight-700-2026-10-16.md#release-and-recovery).

App 8.11.2/v699의 제목 굵기 700 통일(오너 결정 2026-10-16)은 PR
[#363](https://github.com/hiefny/MUSIXQUARE/pull/363), exact-main `c6ccfa03`의
[CI 38866050515](https://github.com/hiefny/MUSIXQUARE/actions/runs/38866050515),
[Release 38866744699](https://github.com/hiefny/MUSIXQUARE/actions/runs/38866744699)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v699·공개 CSS의 700 단일 정의·공개 디자인 시스템 견본을 확인해 배포 준비 항목을 닫았다.
Drift 31 pass / 0 fail / 5 manual-only를 확인했다.
[수정·검증·배포·복구](../design/display-weight-700-2026-10-16.md#release-and-recovery).

App 8.11.1/v698 화면 보호기 후속은 PR [#361](https://github.com/hiefny/MUSIXQUARE/pull/361),
exact-main `cedc0b04`의 [CI 38835888083](https://github.com/hiefny/MUSIXQUARE/actions/runs/38835888083),
[Release 38836510116](https://github.com/hiefny/MUSIXQUARE/actions/runs/38836510116)의 운영 smoke·최종 소유권·
미선택 5 Worker 호환성·coherent marker 및 공개 운영 근거로 배포 준비 항목을 닫았다.
Drift 31 pass / 0 fail / 5 manual-only를 확인했다.
컴포넌트와 공급자·실기 검증 한계는 유지한다.
[배포·복구 근거](../design/screensaver-integration-2026-10-16.md#follow-up-release-and-recovery).

App 8.11.0/v696 화면 보호기는 PR [#360](https://github.com/hiefny/MUSIXQUARE/pull/360),
exact-main `49347201`의 [CI 38829164350](https://github.com/hiefny/MUSIXQUARE/actions/runs/38829164350),
[Release 38829782253](https://github.com/hiefny/MUSIXQUARE/actions/runs/38829782253)의
운영 smoke 4종·최종 소유권·미선택 5 Worker 호환성·coherent marker와 공개 자산의
candidate 해시 일치로 초기 배포 준비 항목을 닫았다. 운영 자산의 격리된 같은 출처
컴포넌트 7 checks·160/320/1280/1920px 시각 확인과 Drift 31 pass / 0 fail / 5 manual-only를
확인했다. 실제 방·live 날씨·실기 검증을 뜻하지 않으며 후속 제어·전환·전체 화면 조정의 배포 근거는 별도로 기록했다.
[배포·복구 근거](../design/screensaver-integration-2026-10-16.md#release-and-recovery).

App 8.10.27/v693의 데스크톱 동기화·미디어 버튼 너비 수정(오너 결정 2026-10-16)은
PR [#358](https://github.com/hiefny/MUSIXQUARE/pull/358), exact-main `0d08447c`의
[CI 38814552948](https://github.com/hiefny/MUSIXQUARE/actions/runs/38814552948),
[Release 38815146392](https://github.com/hiefny/MUSIXQUARE/actions/runs/38815146392)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v693·운영 Standard 방의 1280/1360/1440px 버튼 160×56px 실측으로 배포 준비
항목을 닫았다. 1280px 운영 캡처를 시각 확인했으며 실기기·운영 공유 캡처 검증을
대신하지 않는다.
[수정·검증·배포·복구](../design/desktop-action-width-2026-10-16.md#release-and-recovery).

App 8.10.26/v692의 PRO 첫 미디어 안내(오너 결정 2026-10-16)는 PR
[#356](https://github.com/hiefny/MUSIXQUARE/pull/356), exact-main `476e42b1`의
[CI 38805172538](https://github.com/hiefny/MUSIXQUARE/actions/runs/38805172538),
[Release 38806931867](https://github.com/hiefny/MUSIXQUARE/actions/runs/38806931867)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v692·공개 번들의 PRO 본문 키를 확인해 배포 준비 항목을 닫았다.
[수정·검증·배포·복구](../design/keep-open-pro-2026-10-16.md#release-and-recovery).

App 8.10.25/v691의 방장 기기 상태 안내(오너 결정 2026-10-16)는 PR
[#354](https://github.com/hiefny/MUSIXQUARE/pull/354), exact-main `45850f44`의
[CI 38797375114](https://github.com/hiefny/MUSIXQUARE/actions/runs/38797375114),
[Release 38799143891](https://github.com/hiefny/MUSIXQUARE/actions/runs/38799143891)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v691·공개 청크의 새 코드를 확인해 배포 준비 항목을 닫았다. 선행
[Release 38798391865](https://github.com/hiefny/MUSIXQUARE/actions/runs/38798391865)는 Standard HTTPS signaling smoke의 일시적
503으로 이전 App version에 자동 복구됐다. 실기기 확인은 §2 실기기 항목에 남는다.
[수정·검증·배포·복구](../design/host-presence-keep-open-2026-10-16.md#release-and-recovery).

App 8.10.24/v690의 사용하지 않는 토스트 키 정리(오너 결정 2026-10-15)는 PR
[#352](https://github.com/hiefny/MUSIXQUARE/pull/352), exact-main `31c3b19c`의
[CI 38726918203](https://github.com/hiefny/MUSIXQUARE/actions/runs/38726918203),
[Release 38727700806](https://github.com/hiefny/MUSIXQUARE/actions/runs/38727700806)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v690·영어 번들에서 지운 키가 사라진 것을 확인해 배포 준비 항목을 닫았다.
[수정·검증·배포·복구](../design/unused-toast-keys-2026-10-15.md#release-and-recovery).

App 8.10.23/v689의 토스트 전체 표시·장황한 번역 다듬기(오너 결정 2026-10-15)는 PR
[#350](https://github.com/hiefny/MUSIXQUARE/pull/350), exact-main `5903ed41`의
[CI 38715121084](https://github.com/hiefny/MUSIXQUARE/actions/runs/38715121084),
[Release 38715714880](https://github.com/hiefny/MUSIXQUARE/actions/runs/38715714880)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v689·운영 토스트 함수의 전체 표시와 표시 시간 확인으로 배포 준비 항목을 닫았다.
실기 확인은 하지 않았다.
[수정·검증·배포·복구](../design/toast-line-length-2026-10-15.md#release-and-recovery).

App 8.10.22/v688의 토스트 마침표 정책(오너 결정 2026-10-15)은 PR
[#348](https://github.com/hiefny/MUSIXQUARE/pull/348), exact-main `2e05b070`의
[CI 38701042285](https://github.com/hiefny/MUSIXQUARE/actions/runs/38701042285),
[Release 38701766660](https://github.com/hiefny/MUSIXQUARE/actions/runs/38701766660)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v688·번들 문구·토스트 렌더링 확인으로 배포 준비 항목을 닫았다. 운영에서 실제 사용
흐름으로 토스트를 띄우지는 않았고 실기 확인도 하지 않았다.
[수정·검증·배포·복구](../design/toast-punctuation-policy-2026-10-15.md#release-and-recovery).

App 8.10.21/v687의 업데이트 안내 줄바꿈(오너 결정 2026-10-15)은 PR
[#346](https://github.com/hiefny/MUSIXQUARE/pull/346), exact-main `a1d52c99`의
[CI 38692452260](https://github.com/hiefny/MUSIXQUARE/actions/runs/38692452260),
[Release 38693244484](https://github.com/hiefny/MUSIXQUARE/actions/runs/38693244484)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v687·영어 번들 문구 확인으로 배포 준비 항목을 닫았다. 실기 렌더링은 확인하지
않았다.
[수정·검증·배포·복구](../design/update-notice-line-breaks-2026-10-15.md#release-and-recovery).

App 8.10.20/v686의 PRO 재생목록 순서 변경 깜빡임 수정(오너 제보 2026-10-14)은 PR
[#344](https://github.com/hiefny/MUSIXQUARE/pull/344), exact-main `27dceedc`의
[CI 38593021162](https://github.com/hiefny/MUSIXQUARE/actions/runs/38593021162),
[Release 38593965412](https://github.com/hiefny/MUSIXQUARE/actions/runs/38593965412)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v686 확인으로 배포 준비 항목을 닫았다. 운영 PRO 방에서 순서 변경을 재현한 것은
아니며 실기 확인은 실기기 항목에 남긴다.
[수정·검증·배포·복구](../design/pro-playlist-reorder-optimistic-2026-10-14.md#release-and-recovery).

App 8.10.19/v685의 무음 기기 재생 버튼 수정(오너 결정 2026-10-14)은 PR
[#342](https://github.com/hiefny/MUSIXQUARE/pull/342), exact-main `6afd9187`의
[CI 38579109391](https://github.com/hiefny/MUSIXQUARE/actions/runs/38579109391),
[Release 38580171440](https://github.com/hiefny/MUSIXQUARE/actions/runs/38580171440)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v685 확인으로 배포 준비 항목을 닫았다. 재생 중인 방에서 무음 기기 버튼과 로딩
스피너를 운영에서 재현한 것은 아니며 실기 확인은 실기기 항목에 남긴다.
[수정·검증·배포·복구](../design/pro-silent-endpoint-transport-2026-10-14.md#release-and-recovery).

App 8.10.18/v684의 YouTube 재합류 동기화는 PR
[#339](https://github.com/hiefny/MUSIXQUARE/pull/339), exact-main `cb81a89c`의
[CI 38565478458](https://github.com/hiefny/MUSIXQUARE/actions/runs/38565478458),
[Release 38566206816](https://github.com/hiefny/MUSIXQUARE/actions/runs/38566206816)의
운영 smoke 4종·최종 배포 소유권·미선택 5 Worker 호환성·coherent marker와 공개
v684 확인으로 배포 준비 항목을 닫았다. 배포 후 같은 방법의 운영 측정에서 PRO
중도참여·동기화·포그라운드 복귀가 release 순간 seek 없이 −62~−84ms로 시작했고
(배포 전 무음, −1062ms, −149·−343ms), 일반방 중도참여는 −5~−12ms였다(배포 전
−386·−877ms). 내장 Chromium 한 대의 측정이며 실기·실제 스피커 확인은 실기기
항목에 남긴다.
[측정·배포·복구](../design/youtube-rejoin-sync-2026-10-14.md#release-and-recovery).

App 8.10.17/v683의 공유 모션 실패 후속과 간격 중복은 PR
[#337](https://github.com/hiefny/MUSIXQUARE/pull/337), exact-main `75fceac1`의
[CI 38549772729](https://github.com/hiefny/MUSIXQUARE/actions/runs/38549772729),
[Release 38550430599](https://github.com/hiefny/MUSIXQUARE/actions/runs/38550430599)의
운영 smoke 4종·App 100% 최종 소유권·미선택 5 Worker 호환성·coherent marker,
공개 v683/CSS 및 기존 홈 탭의 정상 업데이트 적용 확인으로 닫았다. Standard/PRO의
factory·update 예외 단위 회귀와 실제 앱의 합성 캡처 Chromium 검사를 포함한다.
운영 PRO SFU·실제 OS picker·모든 PWA를 검증한 것은 아니다.
[수정·검증·복구 근거](../design/sharing-action-fallback-2026-10-14.md#release-and-recovery).

2026-10-14 오너가 8.10.16/v682 적용 후 iOS 17.6.1 설치 PWA의 기존 화면 밀림이
사라졌고, 추가 확인한 목록 스크롤·볼륨 드래그·재생목록 재정렬도 정상이라고
직접 보고하여 해당 실기 확인 항목을 닫았다. 자동화 결과로 대체한 판정이 아니며
다른 OS·모든 권한 조합·열려 있던 모든 PWA의 갱신까지 검증한 것은 아니다.
[실기 보고·범위](../design/shared-touch-policy-2026-10-14.md#owner-verification--2026-10-14).

App 8.10.15/v681의 입장 대기·장황 버튼 라벨 축약은 PR [#330](https://github.com/hiefny/MUSIXQUARE/pull/330),
exact-main `19f1d27b`의 [CI 38518466482](https://github.com/hiefny/MUSIXQUARE/actions/runs/38518466482),
[Release 38518475226](https://github.com/hiefny/MUSIXQUARE/actions/runs/38518475226)의 운영 smoke 4종·App 100%
최종 소유권·미선택 5 Worker 호환성·coherent marker 및 공개 v681 확인으로 배포를 기록했다.
열린 항목을 닫는 변경은 아니며 원어민 검수·실기 화면 확인은 하지 않았다.
[범위·검증·배포·복구](../design/short-wait-labels-2026-10-14.md#6-배포와-복구).

App 8.10.14/v680의 공유 송신자 버튼 준비는 PR
[#331](https://github.com/hiefny/MUSIXQUARE/pull/331), exact-main
`75842130`의 [CI 38515483411](https://github.com/hiefny/MUSIXQUARE/actions/runs/38515483411),
[Release 38517124902](https://github.com/hiefny/MUSIXQUARE/actions/runs/38517124902)의 운영 smoke
4종·App 100% 최종 소유권·미선택 5 Worker 호환성·coherent marker 및 공개 v680
확인으로 닫았다. 실제 OS picker·실음향·Safari 실기·운영 PRO SFU를 검증했다는
뜻은 아니다. [수정·검증·배포·복구](../design/system-audio-sharing-actions-2026-10-14.md#release-and-recovery).

8.10.12의 초기 전송 예산 잔여 66 B 항목은 초기 로딩 정책의 측정 검토와
8.10.14 정식 배포로 닫았다. legacy layer 변환은 공통 CSS를 함께 처리해야 하므로
CSS 분할 실험은 채택하지 않았고, 컨트롤러만 방 진입에 맞춰 지연 로드한다.
aggregate 상한 3종에 5% 유지 공간을 추가하되 보호 여유 5%·entry 상한·eager font
0은 유지했다. eager gzip 544,507 B는 새 유지 상한 570,570 B보다 26,063 B 작다.
동일 조건 5쌍의 cold-start 표본에서 회귀 근거는 없었으나 통계적 동등성 또는
남은 예산의 자유로운 소진을 보장하지 않는다.
[용량 결정](../design/initial-bundle-loading-policy.md#2026-10-14-sender-actions-and-aggregate-maintenance-capacity),
[실측·검증 근거](../design/system-audio-sharing-actions-2026-10-14.md).

App·Worker 8.10.12/v678의 점검 안내 번역 후속과 숨은 YouTube 패널 접근성 항목은 PR
[#328](https://github.com/hiefny/MUSIXQUARE/pull/328), exact-main `d9364cd9`의
[CI 38508327514](https://github.com/hiefny/MUSIXQUARE/actions/runs/38508327514),
[Release 38508866905](https://github.com/hiefny/MUSIXQUARE/actions/runs/38508866905)의 운영 smoke·최종 소유권
6종·coherent marker 및 공개 v678 갱신 확인으로 닫았다. 새 프로토콜·데이터 마이그레이션은
없다. [수정·검증·배포·복구](../design/maintenance-copy-and-a11y-release-2026-10-14.md#5-배포와-복구).

2026-10-14 오너 결정으로 열린 항목을 정리했다. 결정이 끝난 동작·전환기 한계·조건부
감시·문체 결정은 [허용한 위험 #14~#17](../known-accepted.md#14-standard-room-youtube-zero-start-sync-readiness-gap)로,
재현 계획이 없는 관찰 6건은 [종료한 관찰](../known-accepted.md#retired-observations)로
옮겼다. Drift Audit 수동 5항목과 일반방 방장 암호 감시는 §3 정기 수동 점검으로
바꿨다. 외부 보안 업체 점검으로 이미 해결된 보안 재실행 항목은 삭제했고, 그 접근
프로그램 이름은 재점검 작업을 막는 장벽이 되어 문서 전체에서 제거했다.

App 8.10.10/v673 배포 대기는 PR [#323](https://github.com/hiefny/MUSIXQUARE/pull/323),
exact-main `414ce19d`의 [CI 38444452325](https://github.com/hiefny/MUSIXQUARE/actions/runs/38444452325),
[Release 38445343194](https://github.com/hiefny/MUSIXQUARE/actions/runs/38445343194)의
운영 smoke 4종·최종 소유권·coherent marker 및 공개 v673 갱신 확인으로 닫았다.
일반방의 완결 목록 확보·부분 캐시 복구와 PRO 재입장 manifest 보존, 관리자 iframe
재개·직접 탐색·프로그램 seek 소유권을 수정했다. 새 프로토콜·데이터 마이그레이션은
없다. 실제 자연 반복 원인과 공급자·실기 한계는 위 열린 항목에 유지한다.
[수정·검증·배포·복구](../design/youtube-playlist-native-control-repair-2026-10-14.md).

App 8.10.9/v671 준비는 PR #321, exact-main `16c6b219`의 CI 38425972188 및
Release 38427573214의 운영 smoke 4종·최종 소유권·coherent marker 확인으로
닫았다. 선행 Release 38426762796의 오래된 status 응답·자동 rollback과 독립
복구도 같은 보고서와 릴리스 이력에 보존한다. 조회의 세부 원인은 미정이고
소유권 안전 검사는 유지했다. 최초 로컬 seed 470021 실패와 실기기 확인은
해결한 것으로 처리하지 않는다.
[구현·검증·실패·배포·복구](../design/component-cascade-refactor-2026-10-13.md).

YouTube 최초 focus 검사와 후반 Tab 실패 항목은 PR #319, exact-main `dc69bda0`의
CI 38364448487 및 Release 38365146388 성공으로 닫았다. 진입 검사는 준비 상태와
실제 Tab 이동을 확인하도록 바꿨고, 자연 실패 세 건의 timer-fire·focus stack·키
이벤트로 확인한 100ms 초기 focus 경합은 `594fbc5d`에서 수정했다. 타이머 경계의
단위 RED→GREEN, 로컬·원격 전체 Chromium 627 pass와 WebKit 결과를 확보했다.
두 OS 반복 60회는 모두 100ms 전 닫힌 정상 흐름 검증이라는 한계를 유지한다.
[원인·수정·검증·배포 근거](../design/youtube-popup-focus-repair-2026-10-13.md).

8.10.7 YouTube 입력 안내 배포 준비는 PR #316, exact-main `6b159667`의 CI
38336374232와 Release 38336912131 성공으로 닫았다. 42개 언어의 URL 힌트·아래
링크/검색어 안내·입력 삭제 뒤 복원을 수정하고 공개 6언어 응답을 확인했다.
변경 전 Full E2E에서 발견한 최초 키보드 focus 실패는 위 8.10.8 근거로 후속 해결했다.
[검증·배포·복구 근거](../design/youtube-input-guidance-2026-10-13.md).

8.10.6 App-only 후속 수정은 PR #314, exact-main `f0ea308b`의 CI 38319346829와
Release 38319913652 성공으로 닫았다. `/clear` 서비스 공지 유실, 닫기 영역 겹침,
자동 갱신 초안 유실, legacy 입력 정규화 불일치를 재현·수정하고 실행 JS의
App/cache 식별도 레코더에 추가했다. 관리자 초안은 자동 갱신에서 보존되지만 null
revision 저장은 계속 차단하고, 수동 Refresh는 확인 후 폐기·서버 원본 재조회한다.
기존 "첫 조회 실패 후 초안 유실 해결" 기록은 이 경계까지 보장한 것이 아니었다.
신규 의존성·스키마·바인딩·비밀 없음. 실기기 확인은 아래에 유지한다.
[후속 수정·검증·복구 범위](../design/announcement-review-followup-2026-10-13.md).

PRO 정원 판정의 TTL 경계, 취소된 최초 요청에 묶인 공유 registry 조회 수명,
휴면 세션·계정 detach에 따른 Peer 101 이상 생성과 클라이언트 응답 거부의 세
확정 결함은 PR [#311](https://github.com/hiefny/MUSIXQUARE/pull/311)의 재현·회귀,
exact-main `08df0606` CI와 6종 Worker의 Release 38313333407 성공으로 닫았다.
공통 점검·공지 조회의 실제 context 전달과 늦은 응답·만료 TTL 경계도 함께 수정했다.
정원 100·presence TTL 45초·권한·엄격한 클라이언트 계약은 유지한다.
[수정·검증·배포·복구 근거](../design/pro-admission-repair-2026-10-13.md).
행사 원인의 확정과 진단 로그의 한계는 아래에 남긴다.

공지의 네 배포 대기 항목은 PR #309의 재현·회귀, exact-main CI, App·PRO를 포함한
Release 38293505122 성공으로 닫았다. 관리자 초기 초안의 미관측 revision 채택과
첫 조회 실패 후 초안 유실도 리뷰에서 재현·수정했다.
[해결 근거](../design/announcement-repair-2026-10-13.md#프로덕션-배포--2026-10-13).
PRO 방장 공지의 중도 참여 복원은 별도 정책이라 그 서비스 공지 수정에 포함하지 않았고, App 9.0.883에서 넣었다.
signaling이 방의 마지막 공지를 저장해 나중에 들어온 사람에게도 보여 준다. [보고서](../design/app-9-0-883-train-2026-12-26.md#서버와-api).
