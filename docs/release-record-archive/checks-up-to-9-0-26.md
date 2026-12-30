# 배포 뒤 확인 보관: App 9.0.26까지

[릴리스 기록](../release-record.md)에서 2026-12-30에 옮긴 8.11.x부터 App 9.0.26(2026-10-30)까지의 "배포 뒤 확인" 절이다.
글은 옮기기 전과 같고 링크만 이 폴더에 맞췄다. "위", "아래", "§1", "§2", "§4"와
"현재"는 옮기기 전의 릴리스 기록을 가리킨다.

빈 칸(`- [ ]`)으로 남은 항목 79개는 **아직 닫지 않았다.** 닫을 때는 근거를 PR에 적고 여기에서
지운다. 새 항목은 여기에 더하지 않고 릴리스 기록 §2에 적는다. "§4 현재 경계 줄"은
[복구 기록 보관](recovery-9-0-850-to-9-0-871.md#현재-경계-줄-1--10)에, "최근 해결 근거"는
[닫은 항목의 근거](closed-items.md)에 있다.

## 차례

- [PRO 정리(Phase 5.5 R4, PRO 방 Worker만, App 9.0.26/v799 그대로)](#pro-정리phase-55-r4-pro-방-worker만-app-9026v799-그대로-배포-뒤-확인-phase-55-끝-배포-직후-확인과-오너-질문은-아침에) · 열린 항목 5개
- [PRO 시스템 오디오 LAN-direct 한 왕복(App 9.0.26/v799)](#pro-시스템-오디오-lan-direct-한-왕복app-9026v799-배포-뒤-확인-iphone-safari-청취자는-아직-sfu-청취자-판정과-진단-줄은-app-9027v800으로-나감) · 열린 항목 3개
- [채팅 시트의 보이는 닫기(X) 삭제(오너 결정 2026-10-30, App 9.0.26/v799)](#채팅-시트의-보이는-닫기x-삭제오너-결정-2026-10-30-app-9026v799-배포-뒤-확인) · 열린 항목 2개
- [PRO 스냅샷 schemaVersion 1 받기 중단과 받는 쪽 정리(Phase 5.5 R3, 9.0.25/v798)](#pro-스냅샷-schemaversion-1-받기-중단과-받는-쪽-정리phase-55-r3-9025v798-배포-뒤-확인-phase-55의-마지막-app-런타임-릴리스) · 열린 항목 3개
- [번역 페이지 입구 열차(9.0.24/v797)](#번역-페이지-입구-열차9024v797-배포-뒤-확인-언어-기본값-방문-통계-로그인-취소-안내) · 열린 항목 3개
- [PRO 스냅샷 schemaVersion 2 보내기(Phase 5.5 R2, PRO 방 Worker만, App 9.0.23/v796 그대로)](#pro-스냅샷-schemaversion-2-보내기phase-55-r2-pro-방-worker만-app-9023v796-그대로-배포-뒤-확인-바닥-795-뒤-v2-보내기) · 열린 항목 3개
- [UI 오너 결정 열차(9.0.23/v796)](#ui-오너-결정-열차9023v796-배포-뒤-확인-9020이-남긴-항목의-오너-결정) · 열린 항목 3개
- [구버전 제거 열차 3과 PRO 스냅샷 v2 받기(Phase 5.5 R1, 9.0.22/v795)](#구버전-제거-열차-3과-pro-스냅샷-v2-받기phase-55-r1-9022v795-배포-뒤-확인-바닥-789-뒤-보내기-정리와-v2-받기) · 열린 항목 3개
- [UI 후속 열차(9.0.21/v794)](#ui-후속-열차9021v794-배포-뒤-확인-잠깐-뜨는-글자-600-칩-한-줄-미디어-고르기-창-포커스-경쟁) · 열린 항목 3개
- [UI 후속 열차(9.0.20/v793)](#ui-후속-열차9020v793-배포-뒤-확인-대화상자-나가기-굵기-역할-pro-영수증-원장-결정-12) · 열린 항목 3개
- [PRO 영수증 후속 열차 A(PRO 방 Worker만, App 9.0.19/v792 그대로)](#pro-영수증-후속-열차-apro-방-worker만-app-9019v792-그대로-배포-뒤-확인-끝난-삭제와-끝난-예약의-영수증-놓기) · 열린 항목 2개
- [UI 묶음(9.0.19/v792)](#ui-묶음9019v792-배포-뒤-확인-버튼-라벨-역할표-알약-간격-호버-관문-하나-위험-빨강-역할-이름힌트-문구) · 열린 항목 3개
- [PRO 방 영수증 보관 시간 줄이기(9.0.18/v791)](#pro-방-영수증-보관-시간-줄이기9018v791-배포-뒤-확인-다시-보낼-수-있는-동안만-두는-브라우저-영수증과-원장이-찼을-때의-안내) · 열린 항목 2개
- [PRO 업로드 신뢰성(9.0.17/v790)](#pro-업로드-신뢰성9017v790-배포-뒤-확인-업로드-완료의-r2-내부-복사-재시도-실패-안내와-권한-확인-중-안내) · 열린 항목 2개
- [구조 개선 Phase 5 5B(9.0.16/v789)](#구조-개선-phase-5-5b9016v789-배포-뒤-확인-시스템-오디오-수신-슬롯의-틈-고치기와-시스템-오디오-옛-버전-항목) · 열린 항목 3개
- [구버전 호환 코드 제거 열차 2 릴리스 A(9.0.15/v788)](#구버전-호환-코드-제거-열차-2-릴리스-a9015v788-배포-뒤-확인-바닥-787-아래만-섬기던-앱-쪽-호환-코드) · 열린 항목 2개
- [구버전 호환 코드 제거 열차 2 릴리스 W(Worker만, 9.0.14/v787 그대로)](#구버전-호환-코드-제거-열차-2-릴리스-wworker만-9014v787-그대로-배포-뒤-확인-최소-빌드-787-아래-앱의-요청-모양을-worker에서-정리) · 열린 항목 2개
- [강제 업데이트 열차(9.0.14/v787)](#강제-업데이트-열차9014v787-배포-뒤-확인-최소-앱-빌드와-c5-12-inc-1) · 열린 항목 4개
- [구버전 호환 코드 제거 열차 1(9.0.13/v786)](#구버전-호환-코드-제거-열차-19013v786-배포-뒤-확인-이미-있는-바닥-아래만-섬기던-호환-코드) · 열린 항목 2개
- [구조 개선 Phase 5 5A(9.0.12/v785)](#구조-개선-phase-5-5a9012v785-배포-뒤-확인-시스템-오디오-수신-슬롯을-주인-하나로-동작-그대로) · 열린 항목 2개
- [구조 개선 Phase 4 4D(9.0.11/v784)](#구조-개선-phase-4-4d9011v784-배포-뒤-확인-보조-경로의-끊김-기한도-연결-생존-주인으로) · 열린 항목 2개
- [구조 개선 Phase 4 4C(9.0.10/v783)](#구조-개선-phase-4-4c9010v783-배포-뒤-확인-cloudflare-데이터-연결마다-연결-생존-주인-하나) · 열린 항목 2개
- [구조 개선 Phase 4 4B(9.0.9/v782)](#구조-개선-phase-4-4b909v782-배포-뒤-확인-오너가-고른-연결재합류-동작-변경) · 열린 항목 2개
- [구조 개선 Phase 4 4A(9.0.7/v778)](#구조-개선-phase-4-4a907v778-배포-뒤-확인-연결-생존출력-재합류-중립-재구성) · 열린 항목 3개
- [Phase 3 R1(9.0.5/v776)·R2(9.0.6/v777)](#phase-3-r1905v776r2906v777-배포-뒤-확인) · 열린 항목 2개
- [Phase 2 앱 묶음 9.0.4](#phase-2-앱-묶음-904-배포-뒤-확인페이지-이동화면-셸이전-시-입장-암호-끄기) · 열린 항목 2개
- [Phase 1 서버 주인 합치기](#phase-1-서버-주인-합치기-배포-뒤-확인) · 열린 항목 1개
- [9.0.3 PRO SFU 재시도의 수신 대기 유지·느린 제스처 재개 확인](#903-pro-sfu-재시도의-수신-대기-유지느린-제스처-재개-확인) · 열린 항목 1개
- [9.0.2 PRO 같은 네트워크 직접 수신의 마감 주인](#902-pro-같은-네트워크-직접-수신의-마감-주인) · 열린 항목 1개
- [9.0.1 경쟁하는 복구 흐름 사이의 틈 4건](#901-경쟁하는-복구-흐름-사이의-틈-4건) · 열린 항목 1개
- [9.0.0 유휴 계산 정리·PRO 하트비트 계약](#900-유휴-계산-정리pro-하트비트-계약) · 열린 항목 1개
- [비주얼라이저·화면 보호기·프리로드 표시 후보](#비주얼라이저화면-보호기프리로드-표시-후보) · 열린 항목 1개
- [수신 파일 조립 메모리](#수신-파일-조립-메모리) · 열린 항목 1개
- [YouTube 목록·관리자 iframe 조작](#youtube-목록관리자-iframe-조작) · 열린 항목 1개
- [일반방 직접 파일 전송·프리로드의 남은 실기 한계](#일반방-직접-파일-전송프리로드의-남은-실기-한계) · 열린 항목 3개

## 배포 뒤 확인

### PRO 정리(Phase 5.5 R4, PRO 방 Worker만, App 9.0.26/v799 그대로) 배포 뒤 확인: Phase 5.5 끝, 배포 직후 확인과 오너 질문은 아침에

- [ ] 범위와 상태(오너 결정 Q19 2026-10-28, Phase 6 브리프 Q20 2026-10-30 'Phase 6 앞, PRO 방 서버만', PR #537, 배포 뒤): PRO
      Worker가 그 앞 PRO Worker(PRO 스냅샷 schemaVersion 2를 처음 보내는 PRO Worker 앞)가 저장한 대기 전환의 2999 ms 마감을
      zero-start로 읽지 않는다. `timingMode` 없는 저장 전환은 버리지 않고 그대로 불러와 700 ms 앞섬의 예약 제어
      (scheduled-control)로 커밋한다(R4-1). PRO CORS 허용 목록이 `x-mxqr-pro-entry-policy`와 `x-mxqr-pro-playlist-slots`를 더
      적지 않는다(R4-2, App은 9.0.25부터 보내지 않음). 운영에서 닿는 동작 변화는 남아 있을 수 있는 옛 전환의 COMMIT 종류
      표지뿐이다(그 기록은 마감이 이미 지나 prune이 모든 처리기 앞에서 커밋함, 보고서 '저장 기록의 수명'). 앱 SemVer와 SW
      캐시를 바꾸지 않아 업데이트 창이 없고, 바닥(저장·유효 795), PRO 최소 빌드 요구 값(빈 값), D1, 비밀, 바인딩, Wrangler
      설정(`ALLOWED_ORIGINS` 포함), 계약 표지, 의존성, 쓰는 저장 모양은 바뀌지 않았다. 불러올 때 숫자 LAN-direct
      `liveExpiresAt`을 null로 바꾸는 변환은 남겼다. 자원 소유권 새 레코드 없음(RO-03 문장만). 개발 영향: 두 머리글을 보내는
      9.0.24 이하 loopback 개발 빌드가 운영 PRO API를 부르면 preflight가 막힌다(known-accepted #10의 loopback 출처, preflight
      캐시 최대 하루). 배포: head `3553fd69`의 PR #537(브랜치 `agent/p55-r4`, main `d0248df2` 위 8커밋, 마지막 런타임 커밋은
      R4-2 `c9f09514`이고 그 뒤는 기록, 문서, 시험뿐)이 squash `683074bc`(2026-10-30 19:45 KST, 부모 `d0248df2`, 트리는
      `3553fd69`와 같음, 스쿼시 본문은 미리 준비한 열차 요약)로 main에 들어갔다. PR CI 41042017293이 success였고, 자동 코드
      리뷰는 최종 head `3553fd69`에서 지적 없이 끝났다(보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로
      배포 원칙(2026-10-25)대로 따로 묻지 않고 exact-main CI 41043119810 뒤, dispatch 직전 공개 상태(19:54:50 KST 생성:
      저장·유효 795, revision 3, live App 799, App 보고 약 3초 전)를 다시 읽고
      [Release 41044220520](https://github.com/hiefny/MUSIXQUARE/actions/runs/41044220520)
      (target `pro-room`, Developer API D1 false, attempt 1)로 19:56 KST에 배포했다(§1). 'Check the App build floor the PRO
      Worker requires'는 요구 값이 비어 'nothing to check'였다. PRO room만 이 SHA의 버전(`ef882f7c` → `e7657f88`)이고
      App(9.0.26 `b8dc4281`)과 다른 넷(9.0.22 `71f5b96c`)은 그대로이며, 부분 릴리스 판정과 PRO 방 배포 직전 다시 확인이
      compatible이었다. PRO media Range CORS와 PRO room smoke는 첫 시도에 통과했고 재시도는 없었다. 배포 뒤 공개
      `/service-worker.js`는 `CACHE_VERSION = "v799"` 그대로이고, 공개 상태는 저장·유효 795, live App 799다. 배포 뒤 Drift
      Audit 41044491969는 32 pass / 0 fail / 5 manual-only였다(§1). 이 기록 PR은 §1을 덮어썼고, §4의 이 릴리스 항목과 현재
      경계 줄 (5)에 머지 SHA, Release ID, checkpoint를 채웠으며, hotfix-procedure의 schemaVersion 2 PRO Worker 문단이 그
      Worker가 이 릴리스까지 live였다고 적게 했고, 아래 Phase 5.5 완료 항목의 런타임 의존성 동결을 풀었으며,
      `release-history.md`에 한 행을 더했다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/phase5-5-r4-pro-cleanup-2026-10-30.md),
      [증분 한눈에](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#증분-한눈에),
      [QA 라운드 4](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#4-운영-전제-dispatch-직전-읽기-2026-10-30),
      [QA 라운드 5](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#5-pr-ci-자동-코드-리뷰-머지-exact-main-ci-배포와-공개-확인-2026-10-30).
- [ ] 배포 조건(결과, 보고서 '배포 조건과 순서'): (1) R3(9.0.25, #532)의 배포와 기록(#533) 충족. (2) 2026-10-30 저녁
      9.0.27(PR #536)이 열차 리뷰가 연 오너 질문(LAN-direct가 걸리지 않을 때 SFU 넘어가기가 최대 약 1초 늦어질 수 있음)의
      답을 기다리게 되어 순서를 바꿔 이 릴리스를 먼저 냈다(커밋 `3553fd69`가 보고서, 이 항목, README를 고침). 바탕
      `d0248df2`가 머지 직전까지 main이라 옮김이 없었고(squash의 부모가 `d0248df2`), 그 `cloudflare/pro-room-worker.ts`는 R2
      머지 `0e5a9b87`의 blob `11c6390a`다. 'App 9.0.26 / v799 그대로' 표기도 맞다. (3) dispatch 직전 live PRO Worker의 배포
      메시지를 사람이 따로 읽은 근거는 없다. 릴리스의 checkpoint가 dispatch 때의 PRO를 잡았고, PRO 방 배포 직전 'Verified
      unchanged production deployment for pro-room'이 운영이 그와 같음을, 배포 단계가 바꾼 버전이 R2의 `ef882f7c`
      (`git:0e5a9b87…`로 배포된 버전)임을 적었으며, 부분 릴리스 판정과 다시 확인이 compatible이었다. (4) 바닥 올리기 없음.
      dispatch 직전 공개 상태 읽기(workflow `status` 실행이 아님)로 저장·유효 795와 약 3초 전의 App 보고를 확인했고 PRO 최소
      빌드 요구 값은 빈 값 그대로다. (5) 이 PR은 dispatch 직전에 머지했고(19:45:45 KST, exact-main CI를 기다려 19:54:52 KST에
      dispatch), 그 뒤 이 기록까지 다른 머지는 없다. R3 배포부터 이 배포까지 머지된 #533 ~ #535와 #537은 런타임 의존성을
      바꾸지 않았고(`package.json`과 `package-lock.json`은 버전 줄 셋뿐), 열린 Dependabot 묶음 PR은 머지하지 않았다. (6)
      exact-main CI success 뒤 Release target `pro-room`, Developer API D1 false. PRO media R2 CORS와 PRO 방 smoke만 돌았고 둘
      다 첫 시도에 통과했다. (7) 배포 직후 확인은 아래 항목대로 아직이다. (8) 이 기록 PR. 이 기록이 main에 들어가면 Phase 5.5
      끝 조건 5가 채워지고 Phase 6 첫 단계(시험·검사만)를 시작한다(Phase 6 브리프 Q0).
      [배포 조건과 순서](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#배포-조건과-순서).
- [ ] R4 배포 직후 확인(게이트 아님, 2026-10-25 결정, 늦은 확인으로 미룸): 보고서의 블라인드 절차(오너가 가진 PRO 방을
      `?mxqrLog=debug`로 열고, YouTube 트랙의 새 시작을 20초 듣고, 선택으로 같은 LAN의 두 번째 기기로 시스템 오디오 공유,
      `/debug console`의 `[PRO` 줄)는 하지 않았다. 오너가 자고 있어 절차 (1)의 '릴리스 실행 뒤 30분 안'을 지킬 수 없었다.
      다음 날 아침(2026-10-31) 늦은 확인으로 하고 그 결과를 이 항목과 보고서에 나중에 적는다. 그 뒤 App 9.0.27(04:31 KST),
      9.0.28(11:29 KST), 9.0.29(23:39 KST)와 2026-11-01의 9.0.30(05:17 KST, Phase 6 6A)과 9.0.31(23:17 KST, 굽기와 탭 제목), 2026-11-02의 9.0.32(05:34 KST, Phase 6 6B), 9.0.33(13:12 KST, 앱 한글 Pretendard)과 9.0.34(21:20 KST, Phase 6 6C와 라이트 두 증분), 2026-11-03의 9.0.35(16:40 KST, Phase 6 6D)와 9.0.36(22:22 KST, 공개 페이지 글꼴 열차), 2026-11-04의 9.0.37(13:51 KST, 7A·아이폰 복귀·입력칸 열차), 2026-11-05의 9.0.38(06:14 KST, 오너의 UI 정리 열차)과 9.0.39(21:22 KST, 7B·숫자 고정폭·데모 단계 버튼 열차), 2026-11-06의 9.0.40(14:53 KST, 공개 페이지 한국어 자간·데모 단계 라벨 열차), 2026-11-11의 9.0.41(01:14 KST, 7C 열차)이 나갔다. 오너는 아침에 위임을 다시 확인했지만 이 확인은 하지 않았고, 9.0.28이 나간
      뒤 그 기록까지 자리에 없었으며, 그날 저녁 9.0.29의 릴리스를 정한 뒤 23:20 KST 무렵부터 약 40시간 자리를 비웠다(이 확인의
      결과는 9.0.41의 기록까지 없다, 위 9.0.28 절과 9.0.29 절). 이제 이 확인은 9.0.41에서 한다(9.0.36은 공개 페이지와 로그인 완료 창만 바꿨고, 9.0.37은 PRO 코드(`src/pro-room/`)에서 PIN 창의 거절 표시만 바꿨고, 공유 코드로 PRO 화면에도 닿은 변화(입력칸 모양, PRO 입장 문구 등)는 PRO 재생·스냅샷·하트비트를 건드리지 않음, 9.0.38 ~ 9.0.41은 PRO 코드를 바꾸지 않음, 위 9.0.36 절, 9.0.37 절, 9.0.38 절, 9.0.39 절, 9.0.40 절, 9.0.41 절): 6A, 6B, 6C, 6D가 YouTube 시작의 내부를 정리했지만
      와이어와 시작 시각이 바뀌지 않았고(위 6A 절, 6B 절, 9.0.34 절, 9.0.35 절. 9.0.35의 6D-6은 READY를 놓친 PRO 기기의 따라잡기가 불러오던 YouTube 화면을 그대로 쓰게 했을 뿐 합류 시각과 자리는 같음) 9.0.31은 글꼴과 탭 머리 CSS만, 9.0.33은 한글 면과 앱 글꼴 시트만, 9.0.34의 라이트 두 증분은 라이트 색만 바꿔(위 9.0.31 절, 9.0.33 절, 9.0.34 절) 보고서의 판정 기준은 그대로다. 늦은 확인은 배포 직후가 아니라
      몇 시간 뒤의 v2 경로(스냅샷, 하트비트, 새 전환의 zero-start PREPARE와 COMMIT)의 회귀를 본다. R4의 두 변경은 이
      확인으로도 지나지 않는다(보고서 '배포 직후 확인'). 판정은 보고서의 기준대로 하고, YouTube가 아닌 시작과 LAN-direct로 가지
      않은 공유는 실패가 아니라 미확인이다. 실패하면 보고서 '되돌리기'의 손 되돌리기(PRO를 checkpoint의 R2 PRO Worker
      `ef882f7c`로, 다음 수리 릴리스는 자동 복구 없는 `all`)를 하고 기록한다. 선택 단계 (4)는 R2 보고서 오너 기기 확인 후보
      PLE-03(LAN-direct 공유가 PRO 배포를 건너는지)의 기회이지만, iPhone Safari 청취자 구성은 9.0.26 배포 직후 확인까지 LAN-direct로
      간 근거가 없고, 그 청취자 판정을 고친 9.0.27(2026-10-31 04:31 KST 배포)의 수정은 조건부이며 운영에서 아직 보지 않았다(위
      9.0.27 절). 그 뒤 2026-11-17 오너의 같은 Wi-Fi 공유 다섯 번(운영 9.0.829, Edge 공유와 아이폰 홈 화면 앱 청취)이 모두 두 끝의 `native-host`로
      직결을 증명해 9.0.27 절의 LAN-direct 항목이 닫혔으므로(최근 해결 근거) 이 구성에서도 LAN-direct 공유를 만들 수 있다[추론: 다섯 번의 청취자는
      Safari 탭이 아니라 홈 화면 앱]. 이 늦은 확인과 PLE-03 자체는
      아직이다.
      [배포 직후 확인](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#배포-직후-확인-블라인드-게이트-아님),
      [9.0.28 열차 보고서](../design/app-9-0-28-train-2026-10-31.md),
      [9.0.29 보고서](../design/app-font-inter-noto-2026-10-31.md),
      [Phase 6 6A 보고서](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md),
      [9.0.31 보고서](../design/app-font-baked-metrics-2026-11-01.md),
      [6B 보고서](../design/phase6-6b-start-ledger-readers-2026-11-01.md),
      [9.0.33 보고서](../design/app-hangul-pretendard-2026-11-02.md),
      [9.0.34 열차 보고서](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md),
      [9.0.35 열차 보고서](../design/phase6-6d-recovery-pro-arm-2026-11-02.md),
      [9.0.36 열차 보고서](../design/public-page-fonts-2026-11-02.md),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] 오너 질문 R4-Q1 ~ R4-Q3 확인(아침, 게이트 아님, 화면 변화 없음): 번호는 보고서가 새로 연 것이고 계획의 Q1 ~ Q3이
      아니다. 이 릴리스는 셋 모두 권장 (가)로 만들어 냈다: R4-Q1 옛 저장 전환은 버리지 않고 예약 제어로 읽어 커밋, R4-Q2 공유
      시간 파일 `cloudflare/pro-room-playback-timing.ts`의 낡은 머리 주석은 다음 `all` 릴리스 때, R4-Q3
      `src/pro-room/snapshot.ts`의 'Opt-in summary' 주석은 9.0.27 또는 다음 App 업데이트에(9.0.27, 9.0.28, 9.0.29는 이 주석을
      바꾸지 않고 나갔으므로 다음 App 업데이트인 Phase 6 6A. 6A(9.0.30 / v803)가 그 주석을 '모든 스냅샷이 opt-in 머리글 없이 싣는
      요약'으로 고쳐(`5b7f7e84`, 주석뿐이라 운영 빌드가 바이트로 같음) 2026-11-01 05:17 KST에 나갔다(Release 41237978646, PR #550
      squash `3c098e9d`, 위 6A 절). 그래서 R4-Q3의 주석은 닫혔다). 배포 때까지 답이 없었다. 오너는 그날 저녁 Phase 6 내부 항목에 모두 권장안으로 답한 뒤
      잠들었고, (나) 가운데 R4-Q1(정확한 키로 바꿔 무효로 버림)은 저장
      데이터 규칙(그 모양을 그만 읽으려면 남은 기록 0 증명이 먼저인데 운영 Durable Object를 읽을 수 없어 지금 할 수 없음)과,
      R4-Q2(이 릴리스를 `all`로)는 정한 Q20과 맞서 (가)가 일관된 유일한 선택이었다(R4-Q3 (나)는 주석을 그대로 두는 것이라 코드
      변화가 없음). 아침에 오너와 확인한다. 답이 (가)가 아니면 보고서 '배포 조건과 순서' 2대로 한다: R4-Q1 (나)는 남은 기록 0
      증명 뒤에만 테스트 먼저부터 다시 만들고, R4-Q2 (나)는 오너가 Q20을 다시 열 때만 `all`로 다시 내며, R4-Q3 (나)는 코드가
      바뀌지 않는다. 열린 주석 둘(R4-Q2의 머리 주석, R4-Q3의 'Opt-in summary')은 동작이 없고 레지스트리 RO-03과 보고서
      '기록과 레지스트리'에 적었다. R4-Q3은 6A가 고쳐 배포했으므로 열린 주석은 R4-Q2 하나다. 9.0.22 뒤 첫 `all`인 9.0.845(2026-11-27 02:13 KST)는
      그 머리 주석을 고치지 않고 나갔다(9.0.850, 9.0.851, 9.0.877도 같다). 9.0.890 열차가 그 주석을 고쳤으므로 R4-Q2의 주석도 닫혔다. 세 질문에 대한 오너의 확인은 9.0.30의 기록까지도 없다.
      [오너 결정과 순서](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#오너-결정과-순서),
      [9.0.28 열차 보고서](../design/app-9-0-28-train-2026-10-31.md),
      [9.0.29 보고서](../design/app-font-inter-noto-2026-10-31.md),
      [Phase 6 6A 보고서(R4-Q3)](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#r4-q3-주석-pro-재생목록-슬롯-요약의-낡은-opt-in-summary-phase-55-r4가-넘긴-것).
- [ ] 되돌리기 경계(§4에 적음): 새 경계는 없다. 기본은 런타임 변경을 되돌려 `pro-room`으로 다시 내는 코드 되돌리기다. 실패
      자동 복구와 급할 때의 손 되돌리기 대상은 이 릴리스 checkpoint(artifact 12971063046)의 R2 PRO Worker(`0e5a9b87`, PRO
      버전 `ef882f7c`)이고 `lower`가 필요 없다. 이 Worker가 쓰는 기록은 그 Worker와 바이트로 같고(고정 v2 기록 행이 양쪽에서
      통과), 그 Worker는 2999 ms도 읽으며 머리글 이름의 상위집합을 허용한다. 손 되돌리기는 'Rollback:' 메시지라 다음 수리
      릴리스가 `all`이다. 그 아래로는 §4 현재 경계 줄 (8)대로 되돌리지 않는다. 이 릴리스는 성공해 실패 자동 복구는 돌지
      않았다(recovery job skipped).
      [보고서의 되돌리기](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#되돌리기).

### PRO 시스템 오디오 LAN-direct 한 왕복(App 9.0.26/v799) 배포 뒤 확인: iPhone Safari 청취자는 아직 SFU, 청취자 판정과 진단 줄은 App 9.0.27/v800으로 나감

- [ ] 범위와 상태(오너 결정 2026-10-30, PR #534, 배포 뒤): 9.0.25 배포 직후 확인의 한 구성(오너의 Windows Edge 공유,
      iPhone Safari 청취, 집 Wi-Fi)에서 공유가 모두 SFU로 간 원인(탐색 왕복 뒤 미디어 재제안의 응답이 시도 전체의 2초
      마감에 들지 못함, 2026-10-30 07:48 KST Edge 탭의 WebRTC 관찰)을 두고, 오너가 세 안(왕복별 시한, 전체 시한 늘리기,
      탐색과 미디어를 한 왕복으로 합치기) 가운데 한 왕복으로 합치기를 골랐다(위험을 감수하고 근본적으로). 구현: 경로마다
      제안 하나에 탐색 채널과 트랙 없는 오디오 송신기를 싣고, 수신자가 자기 쪽 쌍을 증명해 탐색 채널로
      `receiver-pair-proven`을 알리며, 공유자가 자기 쪽을 증명한 뒤 `replaceTrack`으로 캡처 트랙을 붙이고
      `publisher-track-attached`를 알리고, 수신자는 그 뒤에만 재생한다. 응답 2초(`DIRECT_NEGOTIATION_TIMEOUT_MS`), 그 뒤
      양쪽 증명 1초(`DIRECT_PAIR_PROOF_TIMEOUT_MS`, RO-20 `negotiatePublisherRoute`. 9.0.830 E로 2초가 됐고 운영에는 9.0.831부터), 첫 실패 경로에서 시도 끝, 경로마다
      info 결과 줄 하나. 중계는 `phase: 'media'`를 그대로 실어 Worker 변경이 없고, 9.0.25 이하와 섞이면 LAN 경로 없이
      SFU다. 이 증분은 아래 채팅 시트 닫기 삭제와 함께 App 9.0.26 / v799 열차(target `app`, 업데이트 창)로 나갔다. PR
      #534는 main `f8a30068` 위 15커밋이다: 재현 시험 `d0b71a89`(옛 동작의 고정), 구현 `9b3ca4aa`, 문서 `acd21791`, 독립
      검토 반영 `de47d982`, 문서 `b7986840`, 채팅 시트 세 커밋(`3da11c72`, `efd2dc44`, `e80e0fc0`), 조립 검토 반영 시험
      `5b7abd30`, 열차 보고서 `2f39a508`, 마지막 런타임 커밋인 bump `b2ac0109`(9.0.26 / v799, 앱 빌드 799), 그 뒤 문서
      `fba455c6`, 열차 끝 검토 반영 시험 `e085fad1`(수신자의 증명 뒤에 알려지는 탐색 채널 행 다섯), 문서 `7e9916ec`, 시험
      주석 한 줄 `0542c0db`. 운영 배포 SHA와 main `f8a30068` 어느 쪽과 견줘도 런타임 경로 변경은 App 50, 나머지 다섯
      Worker 0이고 App 런타임 의존성 차이가 없어 target `app`이다. 앱 SemVer와 SW 캐시가 바뀌어 업데이트 창이 뜬다(바닥
      795 위의 9.0.22 ~ 9.0.25 탭에는 '나중에'가 있는 보통 창). Developer API D1과 `raise_app_build_floor`는 둘 다
      false였다. D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 저장 데이터 모양, 중계 프레임 모양, 의존성은
      바뀌지 않았다. 자원 소유권 49 records / 448 files(새 레코드 없음). 로컬 QA는 보고서 라운드 1 ~ 5다(증분마다 테스트
      먼저, 열차 조립 뒤 전체 검사, bump 뒤 최종 검사, 늦은 채널 행 뒤 단위 706 files / 16,767). 배포: 최종 head
      `0542c0db`의 PR #534가 squash `cbbc56d9`(2026-10-30 12:57 KST, 부모 `f8a30068`, 트리는 head와 같음)로 main에
      들어갔다. PR CI 40997219774가 11 jobs success였고, 자동 코드 리뷰는 최종 head에서 리뷰 요청 댓글 뒤에 지적 없이
      끝났다(보안 리뷰는 돌지 않음). 첫 배포 스크립트 실행은 커밋을 더 올린 열린 PR에 리뷰가 새로 돌지 않아 20분 기다린 뒤
      머지하지 않고 멈췄다(§1 검증 범위). 스쿼시 메시지는 열차 요약이 아닌 GitHub 기본 메시지라 `fix(chat)` 커밋 메시지의
      가드 문장이 바로잡히지 않은 채 남았다(§1 배포 main SHA). 배포 조건은 (1) ~ (5), (7), (8)을 채웠고, (6)은 dispatch
      직전 공개 최소 빌드 읽기의 근거가 없다: (1) bump `b2ac0109`가 마지막 런타임 커밋이고 그 뒤는 시험과 문서뿐이며, 머지까지
      main이 `f8a30068`에서 움직이지 않았다. (2) bump 뒤 로컬 `guard:release-identity` 9.0.26 / v799, `guard:sw-cache-version`
      PASS v799, `build:checked`, 단위, critical E2E가 통과했다. (3) `f8a30068..cbbc56d9`의 `package.json`과
      `package-lock.json`은 버전 줄 셋뿐이다. (4) 위 PR CI와 리뷰. (5) 머지 뒤 exact-main CI 41000221824 success를 보고
      dispatch했고, 릴리스의 'Verify release commit is still current main'(13:06:43 KST)이 main이 그대로 `cbbc56d9`임을
      확인했으며, 그 사이와 이 기록까지 다른 머지는 없다. (6) 배포 기록에 dispatch 직전 공개 상태 읽기가 없다. 릴리스 안의
      계정 경계 smoke가 strict 795를 봤고 배포 뒤 공개 상태의 revision이 F2의 3 그대로라 그 사이 바닥은 바뀌지 않았다. (7)
      [Release 41001009672](https://github.com/hiefny/MUSIXQUARE/actions/runs/41001009672)(target `app`, Developer API D1
      false, `raise_app_build_floor` false, attempt 1)로 13:08 KST에 배포했다(§1). (8) 배포 뒤 공개 상태(저장·유효 795,
      live App 799, App 보고 3초 전), `/service-worker.js` `CACHE_VERSION = "v799"`, Drift Audit 41001326064(32 pass / 0
      fail / 5 manual-only)를 봤고 배포 직후 확인을 했다(아래). (9)는 이 기록이다. 자동 게이트가 모두 통과해 바로 배포
      원칙(2026-10-25)대로 따로 묻지 않고 배포했다. App만 이 SHA의 버전(`b4e8fc56` → `b8dc4281`)이고, PRO room은 R2의
      `ef882f7c`, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 배포 전 App(9.0.25 / v798, `b4e8fc56`)은
      checkpoint(artifact 12953960262)가 보존한다. smoke는 모두 첫 시도에 통과했고 503·502 재시도는 없었다(Standard
      HTTPS 빌드 799 `bridgeOpenMs` 방장 1,002ms·게스트 463ms). 그 smoke는 HTTP뿐이라 시스템 오디오 공유나 채팅 시트를
      거치지 않는다. 되돌리기 경계는 §4 머리의 현재 경계 줄 (5), (8), (9)와 §4의 이 릴리스 항목이다(기본은 9.0.27 / v800 ~
      9.0.41 / v814가 나간 뒤로는 §1의 다음 번호 이상의 코드 되돌리기, 급할 때는 checkpoint artifact 12953960262의 9.0.25 App
      `b4e8fc56`로 `lower` 없이 PRO는 그대로, PRO를 `ef882f7c` 아래로 손으로 되돌리지 않음, App을 795 아래로는 9.0.25 릴리스
      checkpoint의 9.0.24 App을 먼저 두는 합친 순서, 9.0.27 ~ 9.0.41의 기록은 아래 링크). 이 기록 PR은 §1을 덮어썼고, §4에 이 릴리스 항목을
      더하고 현재 경계 줄 (5)를 9.0.26으로 고쳤으며, hotfix-procedure의 9.0.25 문단에 9.0.26의 머지 SHA, Release ID, App
      버전을 적고, 9.0.17 ~ 9.0.25 항목과 §2 9.0.22 ~ 9.0.25 항목의 다음 되돌리기 번호를 9.0.27 / v800으로 옮겼고,
      `release-history.md`에 한 행을 더했다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [열차 보고서](../design/app-9-0-26-train-2026-10-30.md),
      [배포 조건과 순서](../design/app-9-0-26-train-2026-10-30.md#배포-조건과-순서),
      [증분 노트](../design/pro-lan-direct-one-round-trip-2026-10-30.md),
      [QA 라운드 5](../design/app-9-0-26-train-2026-10-30.md#5-버전-올리기-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30),
      [9.0.27 보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
      [9.0.28 보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
      [9.0.29 보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
      [Phase 6 6A 보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
      [9.0.31 보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
      [6B 보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
      [9.0.33 보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
      [9.0.34 열차 보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
      [9.0.35 열차 보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
      [9.0.36 열차 보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] 배포 직후 확인(게이트 아님, 2026-10-25 결정): 보고서의 LAN-direct 확인을 2026-10-30 약 13:31 ~ 13:40 KST에 오너가
      가진 PRO 방(방 코드는 적지 않음)에서 했다. 블라인드가 아니다: 릴리스 담당이 공유 쪽 Edge를 몰고 실시간으로
      판정했으며 중간 결과를 오너와 이야기했다(보고서는 확인하는 사람에게 절차와 받을 관찰값만 건네도록 적음). 공유 기기는
      방 주인 계정으로 로그인한 Windows Microsoft Edge 156이고 릴리스 담당이 브라우저 자동화로 연 새 창이었다. 그 창은
      9.0.25를 캐시에 들고 있어 열 때 업데이트 창을 보였고, '적용하기' 뒤 v799 service worker 아래에
      있었다(캐시 v799만 있고 v798은 없음, `?mxqrLog=info` 유지, 약 13:31 KST 입장, `/debug`의 Edge 156, OP:yes, PRO
      방이라 `[Peers] 0 connected`). 청취 기기는 로그아웃한 iPhone Safari(가로, 탭 막대)였고 두 기기는 같은 Wi-Fi에 VPN을
      끈 채였다. 청취 기기는 처음에 `?mxqrLog=info` 없이 열려 공유 0의 청취자 줄이 없고, 공유 1 앞에 그 주소로 다시
      열었다. 두 기기의 `/debug sync` 빌드 줄은 받지 않았지만 두 쪽 모두 9.0.26에만 있는 LAN-direct 결과 줄을 남겼다.
      공유자 콘솔: 공유 0(약 13:33:21 시작)은
      `LAN route to … not proven at receiver-proof after 1487 ms (receiver-fallback; answer 816, pair 1129)`, 13:33:25
      `[ProSysAudioSFU] Published generation 15`, 13:34:19 멈춤. 공유 1(약 13:36:51 시작)은
      `… after 1509 ms (receiver-fallback; answer 886, pair 1068)`, 13:36:54 `Published generation 17`, 13:39:21 멈춤. 공유
      2(약 13:39:46 시작)는 `… after 1533 ms (receiver-fallback; answer 937, pair 1119)`, 13:39:49
      `Published generation 19`이고 청취자 줄은 받지 않았다. 공유 1의 청취자 콘솔(iPhone 시계가 공유자보다 약 1.95초 앞서,
      청취자의 non-local 줄과 공유자의 대체 줄을 같은 때로 보고 추정해 뺌): 시작 약 1.5초 뒤
      `[ProSysAudioDirect] Receiver LAN pair not proven (non-local after 541 ms)`와
      `Receiver route ended before live (receiver-locality-unproven)`, 약 4.8초 뒤 `system-audio-start`, 약 10.2초 뒤
      `[ProSysAudioSFU] Received stereo track (mid=0)`와 경고
      `[ProSysAudio] WebRTC audio decoder primer blocked: AbortError: The operation was aborted.`, 약 11.0초 뒤
      `Subscribed to generation 17`. 오너는 공유 1의 소리가 시작 뒤 약 5초가 넘어 났고, 공유 시작 안내가 뜨기 전 iPhone이
      한동안 YouTube 화면에 머물렀다고 했다. 같은 결과가 세 번 이어져 공유 3, 4는 하지 않았다(다섯 번 절차와 다름).
      판정(보고서 기준): 세 공유 모두 SFU 줄이 있고 소리가 났으므로 결함이 아닌 안전한 끝이고, 통과한 공유는 없다(공유자의
      `proven` 줄과 청취자의 `Receiver LAN pair proven` 줄이 한 번도 없음). 멈춘 곳은 세 공유 모두 청취자 쪽 쌍
      증명(공유자 줄의 단계 `receiver-proof`, 원인 `receiver-fallback`)이고, 청취자 줄이 있는 공유 1에서는 청취자가 그
      쌍을 non-local로 판정했다(공유 0과 2의 청취자 쪽 이유는 근거에 없다). 공유자는 응답(0.82 ~ 0.94초)과 자기 쪽 쌍
      증명(1.07 ~ 1.13초)까지 갔다. 그래서 iPhone Safari 청취자의 LAN-direct는 미확인이고, 이 항목은 열어 둔 채 다음
      수정의 근거로 쓴다(아래 항목). 되돌리기 사유가 아니어서 App을 되돌리지 않았다. 공유 1에서 가장 긴 단계는 청취자의
      SFU 구독(시작 알림부터 트랙까지 약 5.4초)이고, 9.0.26이 바꾸지 않은 기존 SFU 경로다(원인은 재지 않음).
      [배포 직후 확인과 기기 확인](../design/app-9-0-26-train-2026-10-30.md#배포-직후-확인과-기기-확인-게이트-아님),
      [QA 라운드 5](../design/app-9-0-26-train-2026-10-30.md#5-버전-올리기-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30).
- [ ] 다음 수정(오너 결정 2026-10-30, 오너 답 2026-10-31, 게이트 아님): App 9.0.27 / v800으로 2026-10-31 04:31 KST에
      나갔다(Release 41115623163, PR #536 squash `23f29283`, App `e3457d38`). 원인, 바뀐 것, 오너 답과 `no-lan-candidate`, 닫는
      근거는 위 'App 9.0.27 열차' 절의 LAN-direct 항목으로 옮겼고, 그 배포 직후 확인은 같은 Wi-Fi 공유 셋만 했다(2026-11-03 저녁 9.0.35 위, 셋 모두 SFU, 나머지는 블라인드 절차로 9.0.41 위에서, 위
      9.0.27 절). 그 LAN-direct 항목은 2026-11-17 오너의 같은 Wi-Fi 공유 다섯 번(운영 9.0.829, 다섯 번 모두 두 끝이 `native-host`로 직결)으로 9.0.831의
      기록이 닫아 최근 해결 근거로 옮겼다. 이 절의 위
      두 항목은 9.0.26의 기록이다.
      [9.0.27 열차 보고서](../design/app-9-0-27-train-2026-10-30.md),
      [9.0.28 열차 보고서](../design/app-9-0-28-train-2026-10-31.md),
      [Phase 6 6A 보고서](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md),
      [9.0.31 보고서](../design/app-font-baked-metrics-2026-11-01.md),
      [6B 보고서](../design/phase6-6b-start-ledger-readers-2026-11-01.md),
      [9.0.33 보고서](../design/app-hangul-pretendard-2026-11-02.md), [9.0.35 열차 보고서](../design/phase6-6d-recovery-pro-arm-2026-11-02.md),
      [9.0.36 열차 보고서](../design/public-page-fonts-2026-11-02.md),
      [9.0.26 보고서 QA 라운드 5](../design/app-9-0-26-train-2026-10-30.md#5-버전-올리기-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).

### 채팅 시트의 보이는 닫기(X) 삭제(오너 결정 2026-10-30, App 9.0.26/v799) 배포 뒤 확인

- [ ] 범위와 상태(배포 뒤): 9.0.20(#516)이 대화상자 나가기 F12로 휴대폰·태블릿 채팅 시트의 손잡이 줄 시작 쪽에 넣은
      보이는 닫기(X, `#btn-chat-close`, `chat.close`)를 오너가 2026-10-30 기기에서 보고 지우기로 했다. 시트는 9.0.20 전처럼
      바깥 탭, 손잡이 탭과 아래로 쓸기, 손잡이의 Enter·Space, Esc, 뒤로가기로 닫힌다. 이 증분은 위 PRO 시스템 오디오
      LAN-direct 한 왕복과 함께 App 9.0.26 / v799 열차로 2026-10-30 13:08 KST에 배포됐다(Release 41001009672, PR #534
      squash `cbbc56d9`, 배포 경과와 배포 조건은 위 LAN-direct 항목의 범위와 상태와 §1). main `b8ae59e7` 위에서 만든 세
      커밋(테스트 `d5c83195`, 구현 `d4f11e1d`, 문서 `f84a5ba6`)을 PR #534의 head `b7986840` 위로 옮겼고(테스트
      `3da11c72`, 구현 `efd2dc44`, 문서 `e80e0fc0`, 앞 둘은 patch-id 같음), 검토의 낮음 가운데 넷을 조립이
      반영했다(`handle` 나가기를 채팅 시트 하나로 묶는 단언과 쓰지 않는 'top start' 배치 삭제의 시험 `5b7abd30`, 노트의
      가드 문장, 아래 9.0.20 항목의 기기 확인 4). 바뀐 런타임 경로는 App 46개(`index.html`, `css` 2, `src/ui/chat.ts`,
      42개 언어의 `chat.close` 삭제)이고 다른 다섯 Worker는 0개다. 신규 의존성·D1·비밀·바인딩·저장 데이터·통신 모양
      변경은 없다. 9.0.20 보고서의 오너 기기 확인 목록 4(채팅 시트의 왼쪽 위 닫기)는 이 결정으로 답했다. 숨은 고정 공지의
      Tab 결함(9.0.20 전후 같음)은 고치지 않고 아래 '후속 작업과 유지 결정'에 적었다. 구현 커밋 메시지의 가드 문장('두
      버전 가드가 모두 실패')은 squash 메시지에서도 바로잡히지 않았다. 그 커밋에서는 `guard:sw-cache-version`만
      실패했다(§1 배포 main SHA). 되돌리기는 §4의 'App 9.0.26 열차' 항목이다(되돌리면 X가 돌아옴).
      [열차 보고서](../design/app-9-0-26-train-2026-10-30.md),
      [노트](../design/chat-sheet-close-removal-2026-10-30.md).
- [ ] 배포 직후 확인과 기기 확인(게이트 아님): 오너가 배포 직후 확인 때 iPhone에서 채팅 시트 위 시작 쪽에 닫기(X)가
      없음을 확인했다(통과, 보고서 오너 기기 확인 목록 2의 앞부분). 그 iPhone에서 바깥 탭, 손잡이 탭, 아래로 쓸기로
      닫히는지는 이 기록의 근거에 없다. 목록 3(태블릿 세로·가로와 가로 휴대폰), Android, 화면 낭독기(VoiceOver, TalkBack,
      NVDA), WebKit 레인, Chromium 79 TV는 이 기록까지 결과가 없다. 배포 뒤 오너 단계: 관리자 Translations의 All
      필터에서 `chat.close`의 남은 제안 줄을 거절한다(키를 지운 릴리스 뒤에는 그 키의 승인이 오래됨이 되어 다음 내보내기를
      막는다). 이 단계도 이 기록까지 결과가 없다.
      [오너 기기 확인 목록](../design/app-9-0-26-train-2026-10-30.md#오너-기기-확인-목록),
      [노트의 확인하지 않은 것](../design/chat-sheet-close-removal-2026-10-30.md#확인하지-않은-것).

### PRO 스냅샷 schemaVersion 1 받기 중단과 받는 쪽 정리(Phase 5.5 R3, 9.0.25/v798) 배포 뒤 확인: Phase 5.5의 마지막 App 런타임 릴리스

- [ ] 범위와 상태(오너 승인 2026-10-29 약 04:20 KST, 계획 질문 2026-10-28 모두 권장 기본, PR #532): App이 PRO 스냅샷
      schemaVersion 1을 받지 않는다. 모든 스냅샷 답에 `passwordRequired`와 `playlistSlots`를 요구하고, 관리자 목록 답은
      `{ administrators }`만, bootstrap은 모든 상태에서 `passwordRequired`를 요구하며, 부르는 곳 없는
      `getAdministrators`를 지웠다. 시작 종류는 COMMIT의 `timingMode`로만 읽고(699 ms 앞섬 판독 삭제), 하트비트 스냅샷이나
      재조정이 COMMIT보다 먼저 준비된 checkpoint를 내려놓으면 그 PREPARE의 종류로 시작한다(의도한 동작 변화, 아래 'PRO
      시작 시계 현장 확인'). live LAN-direct의 숫자 `liveExpiresAt`을 거절한다. PRO 요청에 opt-in 머리글 둘을 보내지 않고,
      일반방 게스트는 SESSION_FULL과 OPERATOR_TOAST를 `i18nKey`로만 읽으며, 전송 계층은 은퇴한 PRO 개발자 신호 프레임을
      읽지 않는다. Production Release의 PRO 최소 빌드 요구 값을 다시 비웠다(§3). 브랜치 `agent/p55-r3`은 PRO 스냅샷
      schemaVersion 2 보내기 브랜치의 끝 `91601774` 위에서 만들어 main `d630269a`(9.0.24와 그 기록 #531) 위로 옮긴
      26커밋이다(테스트 먼저 7, 코드 9, 서버 권한 ADR 문서 1, 기록 문서 4, 마지막 런타임 커밋인 bump `01f1a19b`(9.0.25 /
      v798, 앱 빌드 798), 그 뒤 기록 문서 3과 교차 계약 시험 1). main `d630269a`와 운영 배포 SHA 어느 쪽과 견줘도 런타임
      경로 변경은 App 18, 나머지 다섯 Worker 0이고 App 런타임 의존성 차이가 없어 target `app`이다. 앱 SemVer와 SW 캐시가
      바뀌어 업데이트 창이 뜬다(바닥 795 위의 9.0.22 ~ 9.0.24 탭에는 '나중에'가 있는 보통 창). Developer API D1과
      `raise_app_build_floor`는 둘 다 false였다. D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 저장 데이터
      모양, 의존성은 바뀌지 않았다. 자원 소유권 49 records / 448 files(새 레코드 없음), room-authority 79·22·13·0,
      bus-pairing 203 → 202, dead-exports 0·20·76(기준치 그대로), 선언된 메시지 종류 101 그대로. 로컬 QA는 보고서 라운드 1
      ~ 3이다(테스트 먼저 일곱이 옮긴 부모에서 새 행과 바뀐 행만 실패, R3-1의 critical E2E 두 커밋 모두 100, 운영의 익명
      bootstrap 두 답을 이 App의 파서로 읽음, bump 트리의 전체 검사, 리뷰 반영 뒤 교차 계약·workerd 911). 배포: head
      `30e66813`의 PR #532가 squash `b8ae59e7`(2026-10-30 07:07 KST, 부모 `d630269a`, 트리는 head와 같음)로 main에
      들어갔다. PR CI 40962090260이 success였고, 자동 코드 리뷰는 최종 head `30e66813`에서 지적 없이 끝났다(보안 리뷰는
      돌지 않음, §1 검증 범위). 배포 조건은 (1), (3), (4)를 채웠다. (2)는 dispatch 전에 사람이 live PRO Worker의 배포
      메시지를 읽지 않아 릴리스의 부분 릴리스 게이트와 배포 뒤 PRO smoke(`ef882f7c`)로만 덮였고, (5)는 workflow `status`
      실행 대신 공개 상태 읽기로 채웠다: (1) R2 `0e5a9b87`과 그 기록 #529, 9.0.24와 그 기록 #531이 main에 있고 머지까지
      main이 `d630269a`에서 움직이지 않았으며 그 PRO Worker를 손으로 되돌린 적이 없다. (2) dispatch 직전 PRO 배포 메시지를
      따로 읽은 근거는 없고, App 대상 부분 릴리스 판정과 App 배포 직전 다시 확인이 compatible이었으며 App 배포 뒤 PRO 공개
      경계 smoke가 R2의 `ef882f7c`를 읽었다. (3) R2 배포부터 이 배포까지 머지된 #529, #530, #531, #532는 런타임 의존성을
      바꾸지 않았다(`package.json`과 `package-lock.json`은 버전 줄만). (4) 머지 뒤 exact-main CI 40963348382 success를 보고
      dispatch했고, 그 사이와 이 기록까지 다른 머지는 없다. (5) dispatch 직전 공개 상태(07:16:20 KST 생성)가 저장·유효
      795, revision 3, live App 797, App 보고 약 33초 전이었다. 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로
      따로 묻지 않고 [Release
      40964572017](https://github.com/hiefny/MUSIXQUARE/actions/runs/40964572017)(target `app`, Developer API D1 false,
      `raise_app_build_floor` false, attempt 1)로 07:18 KST에 배포했다(§1). App만 이 SHA의 버전(`dd820d37` →
      `b4e8fc56`)이고, PRO room은 R2의 `ef882f7c`, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로다. 배포 전 App(9.0.24 / v797,
      `dd820d37`)은 checkpoint(artifact 12938145012)가 보존한다. smoke는 모두 첫 시도에 통과했고 503·502 재시도는
      없었다(Standard HTTPS 빌드 798 `bridgeOpenMs` 방장 876ms·게스트 536ms). 그 smoke는 HTTP뿐이라 9.0.25 파서로 PRO 답을
      읽지 않는다. 배포 뒤 공개 `/service-worker.js`는 `CACHE_VERSION = "v798"`이고, 공개 상태는 저장·유효 795, live App
      798이며, 합성 방 000000과 000001의 공개 bootstrap은 배포 전과 같다. 배포 뒤 Drift Audit 40964945920은 32 pass / 0
      fail / 5 manual-only였다(§1). 되돌리기 경계는 §4 머리의 현재 경계 줄 (5), (8), (9)와 §4의 이 릴리스 항목이다(기본은
      9.0.26 / v799 ~ 9.0.41 / v814가 나간 뒤로는 §1의 다음 번호 이상의 코드 되돌리기, 급할 때는 checkpoint artifact
      12938145012의 9.0.24 App `dd820d37`로 `lower` 없이 PRO는 그대로, PRO를 `ef882f7c` 아래로 손으로 되돌리지 않음, App을
      795 아래로는 App 먼저의 합친 순서, 9.0.26 ~ 9.0.41의 기록은 아래 링크). 이 기록 PR은
      §1을 덮어썼고, §4의 이 릴리스 항목과 현재 경계 줄 (5), (8), hotfix-procedure의 9.0.25 문장에 머지 SHA, Release ID,
      checkpoint를 채웠으며, 9.0.17 ~ 9.0.24 항목의 다음 되돌리기 번호를 9.0.26 / v799로 옮겼고, `release-history.md`에 한
      행을 더했다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md),
      [배포 조건과 순서](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#배포-조건과-순서),
      [QA 라운드 3](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#3-main-위로-옮김과-bump-뒤-전체-검사),
      [QA 라운드 4](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#4-운영-전제-dispatch-직전-읽기-2026-10-30),
      [QA 라운드 5](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30),
      [9.0.26 보고서의 되돌리기](../design/app-9-0-26-train-2026-10-30.md#되돌리기),
      [9.0.27 보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
      [9.0.28 보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
      [9.0.29 보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
      [Phase 6 6A 보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
      [9.0.31 보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
      [6B 보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
      [9.0.33 보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
      [9.0.34 열차 보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
      [9.0.35 열차 보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
      [9.0.36 열차 보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] R3 배포 직후 확인(게이트 아님, 2026-10-25 결정): 보고서의 배포 직후 확인 A ~ C와 선택 D를 했다. D2는 릴리스 담당이
      약 07:20 KST에 내장 Chromium 창(언어 ko, 로그인 없음)에서 `https://musixquare.com/000000`을 열어 했고, '시작하기' 뒤
      '아직 준비 중인 PRO 방이에요' 창이 토스트 없이 떴다(9.0.25가 activation_required bootstrap을 읽음, 통과). A ~ C는
      2026-10-30 07:28 ~ 07:49 KST에 오너가 가진 PRO 방(방 코드는 적지 않음)에서 했다. 릴리스 담당이 오너의 Windows
      Microsoft Edge 156(오너가 방 주인 계정으로 로그인해 둠)을 브라우저 자동화로 몰았고, C의 청취 기기는 오너의
      휴대폰(iOS Safari, 로그아웃)이었다. 판정 기준은 실행 전에 보고서에 고정돼 있었고 실행과 판정은 릴리스 담당이
      했다(A와 B는 블라인드가 아니고, 관찰값은 앱 자신의 기록). 절차와 다른 점: 주인 기기가 Chrome이 아니라 Edge였고, 탭을
      새로 여는 대신 9.0.24를 들고 있던 탭이 업데이트 창을 보여 '적용하기'로 9.0.25를 다시 불렀다. A 들어가기(07:29 KST)는
      통과다: 재생목록과 참가자 목록이 있는 방 화면, PIN 묻지 않음(방 주인 계정), 오류 창이나 토스트 없음, `/debug sync`
      셋째 줄이 `Client build: app=9.0.25 | cacheEpoch=v798`로 시작해 유효. 첫 들어가기 4초 뒤 콘솔 경고 하나
      `[PRO] Account identity attach deferred Error: PRO_SIGNALING_START_FAILED`가 있었다(PRO 실시간 소켓이 한 번 열리지
      않아 앱이 설계대로 계정 신원 붙이기를 다음 하트비트로 미룸). 07:35:57 KST의 깨끗한 다시 들어가기에서는 20초 넘게
      지켜봐도 다시 나오지 않았고, 그 소켓 코드(`src/pro-room/network-bridge.ts`)와 신호 Worker는 9.0.25가 바꾸지
      않았으므로 업데이트 다시 부르기 뒤의 일회성으로 적는다. 덧붙여 첫 디버그 명령을 치는 동안 키 입력이 페이지에 닿아
      스페이스 키(재생·일시정지 단축키)가 방의 재생을 한 번 재개했다(revision 571, 81.342초의 scheduled-control). B
      YouTube 시작 두 번(07:30:57 KST 재생목록 항목 누르기, 07:31:43 KST 다음 트랙)은 통과다: revision 572와 573 모두
      `playback-clock` prepare `selected`이고 `youtube-release` `timingMode` zero-start, 대상 0초다(572는
      `rawReleaseLatenessMs` 1.2와 `callToPlayingAckMs` 273, 573은 0.07, 배운 앞섬 14.9 ms 적용, 287). 하트비트 스냅샷이
      15초마다 적용됐고(`playback-clock` restore 행) `/debug console`에 `INVALID_RESPONSE`, '[PRO] Presence heartbeat
      failed', 하트비트·lease 경고가 없었다. C 공유 동안의 하트비트: 공유 다섯 번(07:37:58, 07:41:26, 07:44:14, 07:46:56
      KST의 세대 3, 7, 9, 11과 07:48:41 KST의 관찰 실행)이 모두 SFU로 게시됐고('[ProSysAudioSFU] Published generation N')
      폰도 SFU로 받았다('Received stereo track', 'Subscribed to generation 11'). 오너가 3분 동안 끊김 없이 들었고 공유하는
      쪽에 하트비트·lease 경고가 없었다. 기준대로 LAN-direct 부분은 SFU 경로라 무효이므로 R2 때처럼 'LAN-direct
      미확인'이다. 원인은 Edge 탭의 WebRTC 관찰로 찾았다(2초 LAN-direct 마감, 9.0.25의 회귀 아님. 9.0.26이 한 왕복으로
      고쳤고 위 'PRO 시스템 오디오 LAN-direct 한 왕복' 항목이 이어 받음). D1(관리자
      권한 주고 거두기)은 하지 않았다. 실패가 없어 '실패하면'의 손 되돌리기를 하지 않았다. 그래서 운영에서 9.0.25가 읽은
      것은 schemaVersion 2 스냅샷(들어가기와 15초마다의 하트비트), 종류 실은 PREPARE·COMMIT의 두 시작, activation_required
      bootstrap이고, 읽지 않은 것은 null LAN-direct `liveExpiresAt`(공유가 SFU), 관리자 답, pin_required·suspended
      bootstrap의 브라우저 갈래, 하트비트가 COMMIT을 앞지른 기기다. 청취 폰은 C의 수신만 맡았고 그 빌드 줄은 근거에 없다.
      [배포 직후 확인과 기기 확인](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#배포-직후-확인과-기기-확인-게이트-아님),
      [QA 라운드 5](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30).
- [ ] 오너 기기 확인 후보(게이트 아님): 보고서의 둘은 이 기록까지 결과가 없다. 후보 1은 백그라운드에서 막 돌아온 폰을 넣은
      B(하트비트가 COMMIT을 앞지른 기기도 PREPARE의 종류로 시작하는지, ZS-06, 아래 'PRO 시작 시계 현장 확인'과 이음), 후보
      2는 10분 동안의 C(LAN-direct 공유 동안 9.0.25 탭의 하트비트)다. 9.0.26 ~ 9.0.41이 나갔으므로 후보 2의 탭은 이제
      9.0.41이고(받는 쪽은 9.0.25와 같음), 위 9.0.27 절의 배포 직후 확인(같은 Wi-Fi 공유 셋은 2026-11-03 저녁 9.0.35 위에서 했고 셋 모두 SFU, 나머지는 9.0.41 위에서 함)이 iPhone Safari 청취자의 LAN-direct를 보이기
      전에는 배포 직후 확인과 같은 구성(iPhone Safari 청취)이면 같은 Wi-Fi에서도 공유가 SFU로 가서 LAN-direct 부분이 무효가
      되기 쉽다(9.0.26 배포 직후 확인에서 그랬고, 9.0.27의 청취자 판정 수정은 조건부). 2026-11-17 오너의 같은 Wi-Fi 공유 다섯 번(운영 9.0.829, 아이폰 홈
      화면 앱 청취)이 모두 직결로 증명돼 그 LAN-direct 항목이 닫혔으므로(최근 해결 근거) 이제 같은 구성에서 LAN-direct 공유를 만들 수 있다[추론: 이 후보의
      10분 하트비트는 그 다섯 번에서 보지 않았고, 다섯 번의 청취자는 Safari 탭이 아니라 홈 화면 앱]. 기기
      확인은 보고서의 절차와 판정 기준대로 블라인드로 한다. 실기기와 iOS Safari의 PRO 방 들어가기, 관리자 권한 주고
      거두기의 운영 답, WebKit 레인 전체, 9.0.25 런타임의 Full E2E도 보지 않았다. ZS-06의 같은 대상 직접 명령 경쟁은
      알려진 가장자리로 기록만 했고(보고서 R3-2), 전송 계층의 PRO 신호 모드(티켓 role 'coordinator' 포함)는 2026-07-20 뒤
      운영 호출이 없는데 R3-6은 개발자 프레임만 지웠다(9.0.890 열차가 지웠다).
      [배포 직후 확인과 기기 확인](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#배포-직후-확인과-기기-확인-게이트-아님),
      [확인하지 않은 것](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#확인하지-않은-것),
      [9.0.28 열차 보고서](../design/app-9-0-28-train-2026-10-31.md),
      [9.0.29 보고서](../design/app-font-inter-noto-2026-10-31.md),
      [Phase 6 6A 보고서](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md),
      [9.0.31 보고서](../design/app-font-baked-metrics-2026-11-01.md),
      [6B 보고서](../design/phase6-6b-start-ledger-readers-2026-11-01.md),
      [9.0.33 보고서](../design/app-hangul-pretendard-2026-11-02.md),
      [9.0.34 열차 보고서](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md),
      [9.0.35 열차 보고서](../design/phase6-6d-recovery-pro-arm-2026-11-02.md),
      [9.0.36 열차 보고서](../design/public-page-fonts-2026-11-02.md),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).

### 번역 페이지 입구 열차(9.0.24/v797) 배포 뒤 확인: 언어 기본값, 방문 통계, 로그인 취소 안내

- [ ] 범위와 상태(오너 승인 2026-10-29, PR #530): 운영 번역 제안 0건(아래 9.0.23 항목의 관리자·공개 목록 확인)에
      대한 진단이 제출 경로는 돌고 입구에서 사람을 잃는다고 봤고(운영 `/translate`는 포르투갈어(브라질)와 첫 About 문구에
      고정, 로그인 뒤에도 포르투갈어, 애널리틱스 로더 없음, `accountAuth` 취소·실패에 말이 없음), 오너가 세 가지를 승인했다.
      1 언어 기본값: 지원 코드인 `?locale`, 아니면 App과 한 모듈(새 `src/i18n/language-match.ts`, App의 `_matchLanguage`
      논리를 옮김)로 맞춘 브라우저 언어, 아니면 영어로 열고, 카탈로그에 있는 `?phrase`를 고르며, 방문자가 바꾼 언어와 문구를
      `replaceState`로 주소에, 보이는 언어와 카탈로그 id로 두 로그인 링크의 `returnTo`에 지킨다(Worker 상한 1,024 바이트를
      넘으면 문구를 뺌, 상한 사본은 시험이 고정). 2 방문 통계: FAQ와 같은 `/analytics-bootstrap.js` 로더를 페이지 스크립트
      앞에 두었다(운영 `/translate`와 `/faq`의 CSP는 글자까지 같음, 로더와 Worker는 그대로). 3 로그인 결과:
      `accountAuth=cancelled`면 'Sign-in was cancelled.', `error`면 'Couldn’t sign in. Try again.'(페이지 기존 글과 같은 둥근
      따옴표, 오너 후속 결정으로 유지)을 기존 제출 상태 글에 보이고 `success`는 글 없이, 모두 `accountAuth`만 지우고 다른
      매개변수와 조각은 둔다. 새 화면 글은 이 두 줄뿐이다. 두 리뷰(승인) 뒤 오너 후속 결정: App 언어 창의 번역 참여 링크는
      App 언어가 페이지가 브라우저에서 고를 언어(공유 `resolvePreferredLanguage`)와 같으면 그냥 `/translate`, 다르면
      `/translate?locale=<App 언어>`다(열리는 언어는 같고 대부분의 도착이 쿼리 없이 세어짐). 첫 카탈로그 불러오기가 실패한 뒤
      Retry도 주소 문구를 고르고(`pendingPhrase`), 첫 불러오기가 주소 문구를 고르면 목록을 그 쪽(순서 ÷ 20)으로 연다.
      운영(App 9.0.23 `5a5afb0e`, PRO room R2 `0e5a9b87`, 다른 넷 9.0.22 `71f5b96c`)과 견준 런타임 경로 변경은 App 14,
      나머지 다섯 Worker 0이라 target `app`이다. 앱 SemVer와 SW 캐시가 바뀌어 업데이트 창이 뜬다(최소 앱 빌드 795 위의 9.0.22·9.0.23
      탭에는 '나중에'가 있는 보통 창). Developer API D1과 `raise_app_build_floor`는 둘 다 false였고 이 열차는 바닥에 기대는
      것을 더하지 않았다. D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 통신 모양, API 요청·응답, 저장 데이터 모양,
      저장 키, 의존성은 바뀌지 않았다. 자원 소유권 레지스트리 그대로(49 records / 448 files, 새 공유 파일 +1; 페이지의 주소
      쓰기는 `main.ts`의 함수 하나가 맡고 `.workshop`은 가드 범위 밖), dead-exports test-only 20·self-only 76 그대로. 배포:
      head `29d6674e`의 PR #530(브랜치 `agent/translate-entry`, main `a8d8f9c4` 위 13커밋: 테스트 먼저 넷, 구현 넷, README
      하나, 마지막 런타임 커밋인 bump `4d74f552`, 그 뒤 문서 커밋 셋)이 squash `78ec56f5`(2026-10-30 03:08 KST, 부모
      `a8d8f9c4`)로 main에 들어갔다. PR CI 40926536299가 success였고, 자동 코드 리뷰는 최종 head `29d6674e`에서 지적 없이
      끝났다(보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로 따로 묻지 않고
      exact-main CI 40928044243 뒤
      [Release 40929481142](https://github.com/hiefny/MUSIXQUARE/actions/runs/40929481142)(target `app`, Developer API D1
      false, `raise_app_build_floor` false, attempt 1)로 03:20 KST에 배포했다(§1). App만 이 SHA의 버전(`dddfabe3` →
      `dd820d37`)이고, PRO room은 R2의 `ef882f7c`, 다른 넷은 9.0.22 `71f5b96c`의 버전 그대로이며 부분 릴리스 판정과 App 배포
      직전 다시 확인이 모두 compatible이었다. 배포 전 App(9.0.23 / v796, `dddfabe3`)은 checkpoint(artifact 12921334051)가
      보존한다. smoke는 모두 첫 시도에 통과했고 503·502 재시도는 없었다(Standard HTTPS 빌드 797 `bridgeOpenMs` 방장
      942ms·게스트 401ms). 배포 뒤 공개 `/service-worker.js`는 `CACHE_VERSION = "v797"`이고, 공개 상태는 저장·유효 795, live
      App 797이다. 배포 뒤 릴리스 담당의 운영 `/translate` 확인(약 03:22 KST, Chromium, `navigator.language` 'ko', 로그인
      없이 인증 없는 GET만): 쿼리 없는 `/translate`는 한국어로 열렸고 주소가 그대로였으며 `/analytics-bootstrap.js`와 로더가
      붙인 Cloudflare 비컨 스크립트가 있었다. 'Sign in to suggest' 링크의 `returnTo`는
      `/translate?locale=ko&phrase=about%3Ahero.h1`였다. `/translate?locale=ja&accountAuth=cancelled`는 언어 선택 ja로 열려
      'Sign-in was cancelled.'를 보였고 주소가 `/translate?locale=ja`가 됐으며 비컨 스크립트가 없었다(쿼리가 있어 로더가
      닫힘, 설계대로). 배포 뒤 Drift Audit 40929931417은 32 pass / 0 fail / 5 manual-only였다(§1). 이 기록 PR은 §1을
      덮어썼고, §4에 이 릴리스 항목을 더하고 머리의 현재 경계 줄 (5)를 9.0.24로 고쳤으며(기본은 9.0.25 / v798 ~ 9.0.41 /
      v814가 나간 뒤로는 §1의 다음 번호 이상의 코드 되돌리기, 급할 때는 checkpoint artifact 12921334051의
      9.0.23 App `dddfabe3`로 `lower` 없이, 9.0.25 ~ 9.0.41의 기록은 아래 링크), 9.0.17 ~ 9.0.23 항목의
      다음 되돌리기 번호를 9.0.25 / v798로 옮겼고, `release-history.md`에 한 행을 더했다. 로컬 결과는 exact-main-SHA 후보를
      대신하지 않았다.
      [변경·QA 보고서](../design/translate-entry-2026-10-29.md),
      [QA 라운드 8](../design/translate-entry-2026-10-29.md#8-main-a8d8f9c4r2와-그-기록-위로-다시-옮김-테스트-먼저와-전체-검사-다시-4d74f552-2026-10-30-0227--0244-kst),
      [QA 라운드 9](../design/translate-entry-2026-10-29.md#9-pr-ci-자동-리뷰-exact-main-ci-릴리스-공개-확인과-운영-translate-확인-2026-10-30),
      [9.0.25 보고서의 되돌리기](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#되돌리기),
      [9.0.26 보고서의 되돌리기](../design/app-9-0-26-train-2026-10-30.md#되돌리기),
      [9.0.27 보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
      [9.0.28 보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
      [9.0.29 보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
      [Phase 6 6A 보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
      [9.0.31 보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
      [6B 보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
      [9.0.33 보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
      [9.0.34 열차 보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
      [9.0.35 열차 보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
      [9.0.36 열차 보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] 9.0.24 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 아래는 이 기록까지 결과가 없다. 운영의 실제 제안 제출(로그인한
      방문자가 제안을 내고 관리자 Translations에 보이는지), Google OAuth 동의 화면의 게시 상태(테스트 모드면 시험 사용자만
      로그인할 수 있어 입구에서 사람을 더 잃음, 이 저장소와 공개 응답으로는 알 수 없음), 다음 며칠 동안 Cloudflare Web
      Analytics가 `/translate` 도착을 세는지(운영 확인은 쿼리 없는 방문에 로더가 비컨 스크립트를 붙이는 것까지만 봄), 실제
      Google 취소·실패 왕복(시험, 측정, 운영 확인은 Worker가 붙이는 표지를 주소에 넣어 봄), 운영 브라우저의 업데이트
      창(9.0.22·9.0.23 탭의 '나중에' 있는 창). 오너 기기 확인 후보(게이트 아님, 결과 없음): 휴대폰(iPhone Safari, Android)에서 기기
      언어로 `/translate`가 열리는지, App 언어를 브라우저와 다르게 고른 기기에서 언어 창의 번역 참여 링크가 그 언어로 여는지,
      실제 Google 로그인을 취소했을 때 제출 버튼 아래 한 줄이 보이고 주소가 정리되는지, 화면 낭독기가 그 상태 줄을 읽는지.
      Safari·WebKit·Firefox와 9.0.24 런타임의 전체 직렬 E2E도 보지 않았다. 9.0.24의 브라우저 근거는 exact-main CI의 Critical
      browser gate(Linux Chromium 후보 19(번역 E2E 6 포함), critical 100), 로컬 번역 E2E 6과 critical E2E 100(보고서 라운드
      6, Windows Chromium), 운영 빌드 측정(라운드 3과 7), 배포 뒤 운영 `/translate` 확인(Chromium)이다.
      [확인하지 않은 것](../design/translate-entry-2026-10-29.md#확인하지-않은-것),
      [QA 라운드 9](../design/translate-entry-2026-10-29.md#9-pr-ci-자동-리뷰-exact-main-ci-릴리스-공개-확인과-운영-translate-확인-2026-10-30).
- [ ] 통계에 안 잡히는 도착(오너 후속 결정 2026-10-29, 게이트 아님): 로더의 쿼리 규칙(애널리틱스 개인정보 경계)은 그대로
      두고, App 링크가 App 언어와 브라우저 맞추기가 같을 때 쿼리 없이 열려 세어진다. 여전히 세지 않는 것: App 언어가 브라우저와
      다를 때의 App 링크(`/translate?locale=…`), 로그인 복귀, 방문자가 언어나 문구를 골라 주소에 쿼리가 생긴 뒤 `/translate`에서
      연 같은 출처 페이지(referrer에 쿼리가 실려 그 페이지의 로더가 닫힘), 이미 `?locale`이나 `?phrase`가 든 주소로 다시 오는 것
      (고른 뒤의 새로고침, 북마크, 방문 기록 복원, 공유한 `?locale`·`?phrase` 링크). 배포 뒤 운영 확인은 쿼리 있는
      주소(`?locale=ja&accountAuth=cancelled`)에서 비컨 스크립트가 붙지 않음을 봤다(설계대로). 주소 문구 쪽 넘기기는 쪽만
      맞추고 목록의 자체 스크롤(높이 320px)은 그대로라, 쪽 안 다섯째 줄부터는 목록을 내려야 보인다(라운드 7 측정).
      [바꾸지 않은 것과 통계에 안 잡히는 도착](../design/translate-entry-2026-10-29.md#바꾸지-않은-것과-통계에-안-잡히는-도착).

### PRO 스냅샷 schemaVersion 2 보내기(Phase 5.5 R2, PRO 방 Worker만, App 9.0.23/v796 그대로) 배포 뒤 확인: 바닥 795 뒤 v2 보내기

- [ ] 범위와 상태(오너 승인 2026-10-29 약 04:20 KST, 계획 질문 2026-10-28 모두 권장 기본, PR #528): PRO Worker가 모든
      스냅샷 답을 PRO 스냅샷 schemaVersion 2로 보낸다. 코디네이터 시대 상수 키 넷(`presence.coordinatorParticipantId`,
      `viewer.coordinatorEligible`, `memberIdentityVersion`, `authorityVersion`)이 없고 `passwordRequired`와 `playlistSlots`를
      스냅샷 자신이 싣는다(덧붙이던 감싸개 삭제). 관리자 목록 답은 `{ administrators }`뿐이다. 모든 PREPARE와 transition
      COMMIT이 시작 종류 `timingMode`를 싣고 두 종류 모두 전환 마감 3000 ms와 COMMIT 앞섬 700 ms를 쓴다(zero-start의 699 ms
      앞섬 삭제, 그 앞 Worker가 저장한 2999 ms 전환은 계속 읽음). live LAN-direct의 `liveExpiresAt`은 저장과 모든 답에서
      null이다. Worker 주석과 서버 권한 ADR(R2-4), `.github/workflows/release.yml`의 PRO 최소 빌드 요구 값 795(런타임 경로
      밖, §3). 운영(PRO room 9.0.22 `71f5b96c`, App 9.0.23 `5a5afb0e`)과 견준 런타임 경로 변경은 PRO 방 1
      (`cloudflare/pro-room-worker.ts`)과 나머지 다섯 0이라 target `pro-room`이다. 앱 SemVer와 SW 캐시를 바꾸지 않아
      업데이트 창이 없다. D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 의존성은 바뀌지 않았고, 저장 모양은 대기
      transition과 outbox 기록의 선택 키 `timingMode`와 LAN-direct의 null만 바뀌었다. 자원 소유권 새 레코드 없음(RO-07,
      RO-03 문장만). 배포 전 운영 단계: Phase 5.5 F2가 App Build Floor `status` 40898835905, 같은 값 `set` 789 40898944192,
      `set` 795 40899114265('set to 795: changed (revision 2 before)'), `status` 40899323158로 최소 앱 빌드를 789에서 795로
      올렸고(2026-10-30 00:10 ~ 00:14 KST, 네 실행 모두 success, 저장·유효 795, revision 3), 그 직후 신호 입장 smoke가 `ok`
      true, `appBuild.build` 796으로 두 방의 방장·게스트 입장, `legacyCompatibility.refusedBelowAppBuildFloor` 795였다(§1
      '최소 앱 빌드'). 배포: head `7aecf6ce`의 PR #528(브랜치 `agent/p55-r2`, main `d3a9b66a` 위, 마지막 런타임 커밋은 R2-4
      `d50f01c3`이고 그 뒤는 기록, 문서, 시험뿐)이 F2 뒤 squash `0e5a9b87`(2026-10-30 00:20 KST, 부모 `d3a9b66a`)로 main에
      들어갔다. PR CI 40898997378이 success였고, 자동 코드 리뷰는 최종 head `7aecf6ce`에서 지적 없이 끝났다(보안 리뷰는
      돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로 따로 묻지 않고 exact-main CI
      40900603470 뒤, dispatch 직전 공개 상태(00:28:49 KST 생성: 저장·유효 795, revision 3, live App 796, App 보고 약 2초
      전으로 300초 안)를 다시 읽고(workflow `status` 실행이 아니고, 다른 바닥 실행이 돌거나 기다리지 않았다는 근거는 F2
      네 실행이 00:13:44 KST에 끝났다는 것뿐)
      [Release 40901986997](https://github.com/hiefny/MUSIXQUARE/actions/runs/40901986997)
      (target `pro-room`, Developer API D1 false, attempt 1)로 00:30 KST에 배포했다(§1). 'Check the App build floor the PRO
      Worker requires' 단계가 저장·유효 795를 읽고 진행했다. PRO room만 이 SHA의 버전(`6abc7131` → `ef882f7c`)이고 App(9.0.23
      `dddfabe3`)과 다른 넷(9.0.22 `71f5b96c`)은 그대로이며, 부분 릴리스 판정과 PRO 방 배포 직전 다시 확인이 compatible이었다.
      PRO media Range CORS와 PRO room smoke는 첫 시도에 통과했고 재시도는 없었다. 배포 뒤 공개 `/service-worker.js`는
      `CACHE_VERSION = "v796"` 그대로이고, 공개 상태는 저장·유효 795, live App 796이다. 배포 뒤 Drift Audit 40902373893은
      32 pass / 0 fail / 5 manual-only였다(§1). 되돌리기 경계는 §4 머리의 현재 경계 줄 (4), (6), (7)과 §4의 이 릴리스
      항목이다(기본은 런타임 변경을 되돌려 `pro-room`으로 다시 내는 코드 되돌리기, 급할 때는 checkpoint artifact
      12909218206의 9.0.22 PRO Worker `6abc7131`로 `lower` 없이, 그 앞 버전으로는 손으로도 되돌리지 않음, App을 795 아래로는
      PRO 먼저). 이 기록 PR은 §1을 덮어썼고, §4의 이 릴리스 항목과 현재 경계 줄 (6), hotfix-procedure의 계약 문장에 머지
      SHA와 Release ID를 채웠으며, 바닥 795에 맞춰 §4의 '`lower` 없이' 문장들을 고쳤고, `release-history.md`에 한 행을
      더했다(F2는 그 행에 적고 바닥 `set`의 행은 따로 두지 않음). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/phase5-5-r2-v2-send-2026-10-29.md),
      [배포 조건과 순서](../design/phase5-5-r2-v2-send-2026-10-29.md#배포-조건과-순서),
      [QA 라운드 4](../design/phase5-5-r2-v2-send-2026-10-29.md#4-운영-전제-f2와-신호-입장-smoke-2026-10-30),
      [QA 라운드 5](../design/phase5-5-r2-v2-send-2026-10-29.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포와-공개-확인-2026-10-30).
- [ ] R2 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 보고서의 배포 직후 합성 방 확인(블라인드)은 오너가 했다. 그
      절차가 처음 정한 방은 릴리스 smoke의 고정 PIN 방이었는데 그 방에는 오너 계정이 없고(공개 bootstrap
      `pin_required`) 다른 고정 smoke 방은 활성화 전이라(`activation_required`), 배포 뒤 절차를 오너가 가진 PRO 방으로
      고쳤다(통과 기준과 실패 처리는 그대로, 방 코드는 적지 않음). 오너가 2026-10-30 00:39 ~ 00:55 KST(첫 라운드는 Release
      run이 끝나고 약 9분 뒤)에 Windows 데스크톱의 Microsoft Edge 156.0.4314.42, App 9.0.23 / v796으로 그 방에서 절차를
      돌았고, 확인하는 사람에게는 절차만 주고 받은 관찰값을 릴리스 담당이 보고서의 통과 기준과 견줬다. 기준 1(schemaVersion
      2 스냅샷 적용)은 통과다: 문제없이 들어가 재생 목록과 참가자 목록이 보였고 오류 창, 토스트, `INVALID_RESPONSE`,
      presence 하트비트 실패 줄이 없었다. 기준 2(`timingMode` zero-start)는 새 시작 한 번에 통과다: 첫 라운드는 방이 이미
      재생 중이라 재생 중간 합류였고(소리는 2초 남짓 뒤), 후속 라운드(00:54, 기준 줄 이름을 모르는 채)의 트랙 바꾸기에서
      `[PRO YouTube] Zero-start playback released`가 전환 줄 2.85초 뒤 status `applied`, `rawReleaseLatenessMs` 8.4,
      `callToPlayingMs` 278.9로 한 번 찍히고 소리가 났다. 두 번째 시작은 근거가 없다. 오너는 바쁜 PC와 약한 Wi-Fi에서
      바꾼 뒤 약 3초 뒤 소리가 났다고 어림했고 그 약 3초를 받아들였다(zero-start 마감은 이 릴리스 전에도 2999 ms라 그
      지연은 이 릴리스가 바꾼 것이 아님). 기준 3(null LAN-direct)은 판정하지 않았다: 시스템 오디오 공유가 SFU 경로로
      갔으므로(`[ProSysAudioSFU] Published generation 1`) 'LAN-direct 미확인'으로 적는다(SFU 공유는 두 번째 기기에서
      2분 들렸고 공유하는 쪽 콘솔에 하트비트나 lease 경고가 없었음). 실패가 없어 PRO를 되돌리지 않았다. Edge DevTools 도구 막대의 오류
      1은 그 줄을 찾지 못해 귀속하지 못했다(앱 안 콘솔에는 없음). 뒤에 결함이 보이면 §4의 이 릴리스 항목대로 PRO를 손으로
      9.0.22 PRO Worker(`6abc7131`)로 되돌리고 기록한다(9.0.25가 2026-10-30 07:18 KST에 배포됐으므로 이제는 §4 현재 경계 줄
      (8)대로 App을 먼저,
      [9.0.25의 되돌리기](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#되돌리기)). PRO 방 smoke는 bootstrap 카나리아
      둘과 익명 스냅샷 거절만 보므로 null LAN-direct는 운영에서 아직 읽지 않았다. 실기기, iOS Safari, WebKit 레인 전체, Full E2E, 바닥 795 전에 열려
      전경에 남은 탭의 수(그 탭이 그 방의 시작을 3초 늦추는 비용은 2026-10-28 오너가 받아들임)도 보지 않았다. exact-main
      CI의 Critical browser gate와 로컬 Playwright(PRO 묶음, candidate, critical)는 App 런타임이 main과 같다는 레인 근거일
      뿐이고, e2e PRO 고정값은 그때 schemaVersion 1이었고(9.0.25가 v2로 옮김) PRO Worker를 띄우지 않아 이 Worker의 변경을
      지나지 않는다.
      [배포 직후 합성 방 확인](../design/phase5-5-r2-v2-send-2026-10-29.md#배포-직후-합성-방-확인-블라인드-게이트-아님),
      [확인하지 않은 것](../design/phase5-5-r2-v2-send-2026-10-29.md#확인하지-않은-것).
- [ ] 오너 기기 확인 후보(게이트 아님): 보고서의 둘은 이 기록까지 결과가 없다. PLE-03은 같은 LAN의 PRO 방에서 시스템
      오디오 LAN-direct 공유가 배포를 건너 끊기지 않고 `/debug`에 'Heartbeat state was not applied'와 'Lease heartbeat
      failed' 경고가 없는지, ZS-04는 PRO 방의 첫 재생과 다음 트랙 시작이 모두 zero-start로 풀리는지
      (`[PRO YouTube] Zero-start playback released` 줄) 본다(ZS-04는 §2 'PRO 시작 시계 현장 확인'과 이음). R2가 이미
      배포됐으므로 PLE-03은 이 릴리스로는 더 건널 수 없고, 건너려면 다른 PRO 배포(예: 다음 PRO 릴리스나 PRO 되돌리기)가
      필요하다. ZS-04는 위 배포 직후 합성 방 확인이 데스크톱 Edge 한 대에서 트랙 바꾸기 한 번만 봤다. 기기 확인은 보고서의
      절차와 기준대로 블라인드로 한다.
      [오너 기기 확인 후보](../design/phase5-5-r2-v2-send-2026-10-29.md#오너-기기-확인-후보-게이트-아님).

### UI 오너 결정 열차(9.0.23/v796) 배포 뒤 확인: 9.0.20이 남긴 항목의 오너 결정

- [ ] 범위와 상태(오너 결정 2026-10-29, PR #526): 9.0.20 보고서의 오너 항목 열둘. 7 ja 방 만들기 대기 알약
      `common.wait` '準備中...', 8 방 코드가 있는 게스트의 연결 끊김 창 본문(새 키 `dialog.session_lost_guest_msg` 42개 언어,
      ko·en은 오너 문구), 9·12 세션 나가기 확인 하나 [남아있기 \| 나가기](연결 탭, 로고, 뒤로가기)와 첫 프레임부터의 나가기
      위험 색조(방장 응답 없음 창의 세션 나가기도), 10 PRO 방 새로고침 필요(기능 파일 실패, 강제 업데이트가 맡은 입장 거절) 뒤
      뒤로를 기존 복구 함수로 살림, 13·19 ja·zh 제목의 낱말 지키기(ja `auto-phrase`, zh `keep-all`), 모든 제목의
      `overflow-wrap: anywhere`, ta 방장 응답 없음 제목 문구, 17 데모 4단계 아이콘 20px 고정과 ta·ml `demo.exit`, nb
      `demo.track_info` 'Sporinfo'와 sv 'Spårinfo'(둘 다 오너 승인, sv는 첫 PR CI의 Linux 글꼴에서 320px 2.50px 넘침으로
      더함), 18 데모 머리글 나가기 삭제와 머리글의 짧은 트랙 이름(한 줄 말줄임 안전망), 11 수동 싱크 [초기화 \| 완료]
      복귀(오너가 '나가기 왼쪽'을 대화상자 [취소 \| 행동] 짝으로 좁힘, 패널을 마치는 완료는 오른쪽), 1a와 6은 시험만. 새
      i18n 키 하나, 바뀐 값 여섯(ja `common.wait`, ta·ml `demo.exit`, nb·sv `demo.track_info`, ta
      `dialog.host_unresponsive_title`), 지운 키 없음. navigation-sinks `setup-guest.ts` 기준 3 → 2(내림), room-authority
      지문 한 줄(같은 읽기의 자리 이동), 자원 소유권 레지스트리 그대로(49 records / 447 files). 운영(여섯 Worker 모두
      9.0.22 `71f5b96c`)과 견준 런타임 경로 변경은 App 57, 나머지 다섯 Worker 0이라 target `app`이다. 앱 SemVer와 SW
      캐시가 바뀌어 업데이트 창이 뜬다(바닥 789 위의 9.0.16 ~ 9.0.22 탭에는 '나중에'가 있는 보통 창). Developer API D1과
      `raise_app_build_floor`는 둘 다 false였고 이 열차는 바닥에 기대는 것을 더하지 않았다. D1 스키마, 비밀, 바인딩,
      Wrangler 설정, CORS, 계약 표지, 통신 모양, 저장 데이터 모양, 의존성은 바뀌지 않았다. 배포: head `3c33888c`의
      PR #526(브랜치 `agent/ui-owner-920`, main `10f52178` 위 28커밋, 마지막 런타임 커밋은 bump `060dce82`이고 그 뒤는
      문서 커밋 셋뿐)이 squash `5a5afb0e`(2026-10-29 21:11 KST, 부모 `10f52178`)로 main에 들어갔다. 첫 PR CI 40865852264(head
      `7f00b9e2`)는 Critical browser gate의 데모 마무리 쌍 시험 하나로 실패했고(sv 'Spårinformation'이 Linux 글꼴 320px에서
      알약을 2.50px 넘음), 오너가 'Spårinfo'를 승인해 테스트 먼저 `1d1369e9`와 수정 `96a9a8f0`을 bump 앞에 두고 꼬리를 다시
      쌓았다. 최종 head의 PR CI 40867352886이 success였다. 자동 코드 리뷰는 앞 head `7f00b9e2`에서 지적 없이 끝났지만(보안
      리뷰는 돌지 않음) 최종 head `3c33888c`에서는 20분 안에 결과가 없었고, 배포 스크립트가 그 빈 상태에서 멈추지 않아 리뷰
      없이 머지했다. 그래서 바로 배포 원칙(2026-10-25)의 자동 게이트 가운데 최종 head의 자동 코드 리뷰가 빠졌다. 두 head의
      차이는 `src/i18n/sv.ts`의 `demo.track_info` 한 값, 그 `layout-fit-copy` 시험, 문서뿐이고 릴리스 담당이 손으로 diff를
      봤다(그 스크립트는 이제 head에 리뷰가 없으면 멈춤, §1 검증 범위). exact-main CI 40871276120 뒤
      [Release 40872467902](https://github.com/hiefny/MUSIXQUARE/actions/runs/40872467902)(target `app`, Developer API D1
      false, `raise_app_build_floor` false, attempt 1)로 21:22 KST에 배포했다(§1). 같은 SHA의 두 번째 dispatch
      40872498414는 낡은 배포 스크립트가 보낸 것이고 21:21:17 KST에 대기 중 취소돼 job이 돌지 않았다. App만 이 SHA의
      버전(`dddfabe3`)이고, 다른 다섯 Worker는 9.0.22 `71f5b96c`의 버전 그대로이며 부분 릴리스 판정과 App 배포 직전 다시
      확인이 모두 compatible이었다. 배포 전 App(9.0.22 / v795, `e8966418`)은 checkpoint(artifact 12897175278)가 보존한다.
      smoke는 모두 첫 시도에 통과했고 503·502 재시도는 없었다(Standard HTTPS `bridgeOpenMs` 방장 1,026ms·게스트 621ms).
      배포 뒤 공개 `/service-worker.js`는 `CACHE_VERSION = "v796"`이고, 공개 상태는 저장·유효 789, live App 796이다. 배포
      뒤 Drift Audit 40872861652는 32 pass / 0 fail / 5 manual-only였다(§1). 이 기록 PR은 §1을 덮어썼고, §4에 이 릴리스의
      되돌리기 경계를 더했으며(기본은 9.0.24 / v797 ~ 9.0.41 / v814가 나간 뒤로는 §1의 다음 번호 이상의 코드 되돌리기,
      checkpoint artifact 12897175278, 9.0.24 ~ 9.0.41의 기록은 아래 링크),
      `release-history.md`에 한 행을 더했고, 9.0.20 항목에서 이 열차가 구현한 오너 항목을 이 배포 근거로 닫았다(§2 최근
      해결 근거). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/ui-owner-923-2026-10-29.md),
      [QA 라운드 3](../design/ui-owner-923-2026-10-29.md#3-조립-검토-반영과-전체-검사-다시-060dce82-2026-10-29-1940--2016-kst),
      [QA 라운드 4](../design/ui-owner-923-2026-10-29.md#4-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29),
      [9.0.24 보고서의 되돌리기](../design/translate-entry-2026-10-29.md#되돌리기),
      [9.0.25 보고서의 되돌리기](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#되돌리기),
      [9.0.26 보고서의 되돌리기](../design/app-9-0-26-train-2026-10-30.md#되돌리기),
      [9.0.27 보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
      [9.0.28 보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
      [9.0.29 보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
      [Phase 6 6A 보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
      [9.0.31 보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
      [6B 보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
      [9.0.33 보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
      [9.0.34 열차 보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
      [9.0.35 열차 보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
      [9.0.36 열차 보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] 9.0.23 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 보고서의 오너 기기 확인 목록(8개)은 이 기록까지 결과가
      없다(관리자 Translations 단계는 아래 항목에서 할 일 없이 닫음). 실기기와 iOS Safari(WebKit에는 WebRTC가 없어 방 안 화면은 옮겨
      그린 값), Safari의 ja 제목, 실제 PRO 계정 충돌 흐름의 ja 제목 세 줄, 원어민 검토, 8번 실제 끊김 흐름(단위 시험과
      마크업 렌더로만 봄), WebKit E2E 레인 전체, 9.0.23 런타임의 전체 직렬 E2E, 화면 낭독기, 방장 응답 없음 창의 첫
      프레임(단위 시험만), 운영 브라우저의 업데이트 창(9.0.16 ~ 9.0.22 탭의 '나중에' 있는 창)과 운영에서 바뀐 화면은 보지
      않았다. Linux 글꼴은 PR CI와 exact-main CI의 critical E2E(Linux Chromium)가 데모 마무리 쌍, 수동 싱크 짝, PRO 등록
      라벨 등을 재는 만큼만 봤다(첫 PR CI가 sv 넘침을 찾음). 9.0.23의 브라우저 근거는 exact-main CI의 Critical browser
      gate(Linux Chromium 후보 19, critical 100)와 로컬 후보 19, critical 100, 관련 E2E 91(보고서 라운드 3, Windows
      Chromium, sv 한 쌍 앞 트리)이다.
      [확인하지 않은 것](../design/ui-owner-923-2026-10-29.md#확인하지-않은-것),
      [오너 기기 확인 목록](../design/ui-owner-923-2026-10-29.md#오너-기기-확인-목록).
- [ ] 오너가 정할 것과 오너 단계(게이트 아님): 원어민 확인(새 게스트 문장 한국어 밖 41개 언어, ja '準備中...', ta·ml
      체험 종료, ta 방장 응답 없음 제목, nb 'Sporinfo', sv 'Spårinfo'), 13·19의 남은 끊김(단계형 PIN 제목의 ja·zh 낱말 안
      끊김은 기존 단계형 규칙을 둠, Safari·iOS의 ja는 auto-phrase가 없어 개선 없음, ja `pro.claim_account_conflict_title`
      320px 2 → 3줄, ja 390px 'バック|グラウンド'), [남아있기 \| 나가기] 짝이 210경우 가운데 45에서 쌓임(설계된 배치). 9.0.20
      오너 항목 1b, 2, 3, 5, 14, 15, 16은 이번 결정에 없어 9.0.20 항목에 그대로 열려 있다. 관리자 Translations 오너 단계는 할 일 없이 닫았다: 2026-10-29 21:45 KST에 오너가 Translations의 Status All에서 'No suggestions.'를 봤고(관리자 목록은 응답이 정상이고 행이 0일 때만 그 글을 씀), 같은 날 21:5x KST 공개 목록 GET(`/api/translations/suggestions`, 인증 없음)이 42개 언어 모두 200에 0건이었다(2026-10-28에도 오너가 같은 화면을 봄, 9.0.20 보고서). 저장된 제안이 없으므로 오래됨이 될 승인 줄도 없다. 이 열차가 값을 바꾼 여섯 키(ja `common.wait`, ta·ml `demo.exit`, nb·sv `demo.track_info`, ta
      `dialog.host_unresponsive_title`)도 마찬가지다.
      [바꾸지 않은 것과 오너가 정할 것](../design/ui-owner-923-2026-10-29.md#바꾸지-않은-것과-오너가-정할-것).

### 구버전 제거 열차 3과 PRO 스냅샷 v2 받기(Phase 5.5 R1, 9.0.22/v795) 배포 뒤 확인: 바닥 789 뒤 보내기 정리와 v2 받기

- [ ] 범위와 상태(오너 승인 2026-10-29 약 04:20 KST, 계획 질문 2026-10-28 모두 권장 기본, PR #524): 보내는 쪽 열차
      3은 SESSION_FULL `message`와 OPERATOR_TOAST `text`, 게스트의 SFU 능력 표지와 그 메시지 종류(선언된 종류 102 → 101),
      Standard 첫 offer와 모든 answer의 `iceRestartVersion`, signaling peer-open의 표지 넷(`workerVersionId`만 남음), PRO
      presence/close의 세 필드(`baseRevision`, `currentQueueItemId`, `playback`)를 보내지 않고, 부르는 곳 없는
      `leavePresence`를 지웠다. PRO 스냅샷 v2 받기는 App이 스냅샷 schemaVersion 1과 2를 한 메모리 모양으로, PREPARE와
      COMMIT의 선택 필드 `timingMode`를, `liveExpiresAt` null인 live LAN-direct를 읽고, PRO Worker가 저장된 `timingMode`와
      null LAN-direct 마감을 읽는다(9.0.22의 PRO Worker의 쓰기는 v1 모양과 숫자 마감만, 새 모양 보내기는 R2가 시작). Worker와 App의 PRO 재생 전환 공유 시간 집
      `cloudflare/pro-room-playback-timing.ts`(RO-03)를 더했다. 9.0.20 기록이 다음 App 릴리스로 남긴 미디어 고르기 창
      포커스 경쟁 고침은 이 열차에서 뺐다(9.0.21이 실음). 운영(App 9.0.21 `3bfdffcb`, 다른 다섯 Worker 9.0.20
      `226219c5`)과 견준 런타임 경로 변경은 App 27, PRO 방 2, signaling 2, 나머지 0이라 target `all`이다. 앱 SemVer와 SW
      캐시가 바뀌어 업데이트 창이 뜬다(바닥 789 위의 9.0.16 ~ 9.0.21 탭에는 '나중에'가 있는 보통 창). Developer API D1과
      `raise_app_build_floor`는 둘 다 false였다. D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 저장 데이터
      모양, 의존성은 바뀌지 않았다. 자원 소유권 49 records / 446 files(새 공유 파일 +1), room-authority 직접 읽기 80 →
      79·구독 22·쓰기 13·PRO 읽기 0, bus-pairing 203 / 203. 선언된 메시지 종류 102 → 101은 R1-2의 테스트 먼저 커밋에서
      바뀐 받아들인 예외다(보고서 '정확한 개수 가드'). 배포 전 운영 단계: P2(#519)가 main `7241e89d`로 들어간 직후 그
      main에서 돌린 운영 remote-share smoke 두 형태(기본 08:26:45 KST, `--require-assertion` 08:27:10 ~ 08:27:34 KST)가
      모두 `ok` true, `roomUploadAssertionMode` `required`, whole-v1 왕복의 바이트 일치, 위조 정리 거절, 정리 200 뒤
      404였고 `assertionExplicitlyRequested`는 기본 false, `--require-assertion` true였다(방 코드는 적지 않음). 이어 Phase
      5.5 F1이 App Build Floor `status`
      40848023346, 같은 값 `set` 787 40848126333, `set` 789 40848295981('set to 789: changed (revision 1 before)'),
      `status` 40848436128로 최소 앱 빌드를 787에서 789로 올렸고(2026-10-29 18:13 ~ 18:17 KST, 네 실행 모두 success,
      저장·유효 789, revision 2), 그 직후 main `096da175`에서 `MXQR_EXPECTED_SIGNALING_VERSION` 없이 돌린 신호 입장
      smoke가 `ok` true, `appBuild.build` 794로 두 방의 방장·게스트 입장, `legacyCompatibility.refusedBelowAppBuildFloor`
      789였다(§1 '최소 앱 빌드', §2 최근 해결 근거). 배포: head `7630b1a9`의 PR #524(브랜치 `agent/p55-r1`, main
      `096da175` 위, 마지막 런타임 커밋은 bump `16d24d89`이고 그 뒤는 문서 커밋뿐)가 F1 뒤 squash `71f5b96c`(2026-10-29
      18:20 KST, 트리가 `7630b1a9`와 같고 부모는 `096da175`)로 main에 들어갔다. PR CI 40846753227이 success였고, 자동
      코드 리뷰는 최종 head `7630b1a9`에서 지적 없이 끝났다(보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두
      통과해 바로 배포 원칙(2026-10-25)대로 따로 묻지 않고 exact-main CI 40848810946 뒤, dispatch 직전 공개 상태(배포 세션
      로그의 18:29:42 KST 줄: 저장·유효 789, revision 2, live App 794, App 보고 56초 전으로 300초 안)를 다시 읽고(workflow
      `status` 실행이 아니고, 바닥 실행이 돌거나 기다리지 않았다는 근거는 없음, 보고서 '배포 조건과 순서'의 결과)
      [Release 40850068382](https://github.com/hiefny/MUSIXQUARE/actions/runs/40850068382)
      (target `all`, Developer API D1 false, `raise_app_build_floor` false, attempt 1)로 18:35 KST에 배포했다(§1). 여섯
      Worker 모두 이 SHA의 버전이고(App `e8966418`, PRO room `6abc7131`, signaling `36579bdf` 등), smoke는 모두 첫 시도에
      통과했으며 503·502 재시도는 없었다. 릴리스 안 신호 smoke의 `refusedBelowAppBuildFloor`는 789이고
      `admittedWithoutAppBuild`는 없었다. 그래서 signaling 배포 때 바닥 아래 방장을 다시 거른 근거가 있고, 오너가 정할
      target `signaling` 재배포는 없다. Remote Share host assertion smoke는 peer-open 확인서 표지를 광고하지 않는 새
      signaling 위에서 통과했다. 배포 뒤 공개 `/service-worker.js`는 `CACHE_VERSION = "v795"`이고, 공개 상태는
      저장·유효 789, live App 795다. 배포 뒤 Drift Audit 40850884347은 32 pass / 0 fail / 5 manual-only였다(§1).
      되돌리기 경계는 §4 머리의 현재 경계 줄과 이 릴리스 항목이다(기본은 9.0.23 / v796 ~ 9.0.41 / v814가 나간 뒤로는
      §1의 다음 번호 이상의 코드 되돌리기, checkpoint artifact 12886313200, 9.0.23 ~ 9.0.41의 기록은 아래 링크).
      이 기록 PR은 §1을 덮어썼고, §4에
      이 릴리스 항목을 더하고 머리 줄에 F1과 이 릴리스의 checkpoint를 채웠으며, `release-history.md`에 한 행을
      더했고(F1은 그 행에 적고 바닥 `set`의 행은 따로 두지 않음), 릴리스 A 항목의 '9.0.14 기기와의 혼합 방' 기기 확인을
      F1 근거로 닫았다(§2 최근 해결 근거). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md),
      [배포 조건과 순서](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#배포-조건과-순서),
      [QA 라운드 6](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#6-운영-전제-p2-smoke-f1-f1-신호-입장-smoke-2026-10-29),
      [QA 라운드 7](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#7-pr-ci-자동-코드-리뷰-exact-main-ci-배포와-공개-확인-2026-10-29),
      [9.0.23 보고서의 되돌리기](../design/ui-owner-923-2026-10-29.md#되돌리기),
      [9.0.24 보고서의 되돌리기](../design/translate-entry-2026-10-29.md#되돌리기),
      [9.0.25 보고서의 되돌리기](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#되돌리기),
      [9.0.26 보고서의 되돌리기](../design/app-9-0-26-train-2026-10-30.md#되돌리기),
      [9.0.27 보고서의 되돌리기](../design/app-9-0-27-train-2026-10-30.md#되돌리기),
      [9.0.28 보고서의 되돌리기](../design/app-9-0-28-train-2026-10-31.md#되돌리기),
      [9.0.29 보고서의 되돌리기](../design/app-font-inter-noto-2026-10-31.md#10-릴리스-담당이-할-일),
      [Phase 6 6A 보고서의 되돌리기](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#되돌리기),
      [9.0.31 보고서의 되돌리기](../design/app-font-baked-metrics-2026-11-01.md#10-릴리스-담당이-할-일),
      [6B 보고서의 되돌리기](../design/phase6-6b-start-ledger-readers-2026-11-01.md#되돌리기),
      [9.0.33 보고서의 되돌리기](../design/app-hangul-pretendard-2026-11-02.md#10-릴리스-담당이-할-일),
      [9.0.34 열차 보고서의 되돌리기](../design/phase6-6c-router-iframe-audio-arm-steps-2026-11-02.md#되돌리기),
      [9.0.35 열차 보고서의 되돌리기](../design/phase6-6d-recovery-pro-arm-2026-11-02.md#되돌리기),
      [9.0.36 열차 보고서의 되돌리기](../design/public-page-fonts-2026-11-02.md#10-되돌리기),
      [9.0.37 열차 보고서](../design/app-9-0-37-train-2026-11-04.md),
      [9.0.38 열차 보고서](../design/app-9-0-38-train-2026-11-04.md),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [9.0.40 열차 보고서](../design/app-9-0-40-train-2026-11-06.md),
      [9.0.41 열차 보고서(7C)](../design/phase7-7c-audio-recovery-owner-2026-11-10.md).
- [ ] 9.0.22 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 보고서의 오너 기기 확인 후보 둘은 아직이다. PRES-1은 9.0.22
      PRO 방에 두 기기로 들어가 한 기기의 탭을 닫았을 때 다른 기기의 참가자 목록에서 그 기기가 45초 presence 만료를
      기다리지 않고 곧 빠지는지(9.0.21까지와 같음), SAC-1 회귀 신호는 같은 LAN의 일반방에서 9.0.22 게스트가 시스템
      오디오를 받는 중 직접 경로가 실패하면 방장이 STOP으로 끝내지 않고 SFU로 넘기는지 본다. 기기 확인은 보고서의 절차와
      기준대로 블라인드로 한다. 실기기와 iOS Safari, WebKit 레인 전체, 9.0.22 런타임의 Full E2E, 운영 브라우저의
      업데이트 창(9.0.16 ~ 9.0.21 탭의 '나중에' 있는 창과 9.0.14·9.0.15 탭의 강제 창), signaling 배포 뒤 Standard 방의
      재연결과 신호 Durable Object 재시작 쓸기(Cloudflare 문서상 동작), 9.0.14·9.0.15 끝과의 혼합 방(바닥이 들이지
      않음), v2를 실제로 보내는 PRO Worker(R2가 2026-10-30에 배포, 그 배포 뒤 확인은 위 R2 항목, e2e PRO 고정값은
      9.0.25부터 v2 와이어)는 보지 않았다. 그때 보지 않은 2.3 s 준비 예산과 공유 시간 집의 순서 시험(Phase 0d C2-1)은 Phase 6
      6A(9.0.30 / v803, 위 6A 절)의 6A-3이 더했다: `src/pro-room/__tests__/pro-room-playback-timing.test.ts`의 App 2.3 s 준비
      예산이 3 s 장벽 안이라는 행과 그 사이 700 ms 행, 그리고 App 쪽 시간 집 `src/youtube/constants.ts`의 값과 받는 쪽 경계를 묶는
      `src/youtube/__tests__/start-timing-parity.test.ts`([보고서](../design/phase6-6a-start-constants-owner-queries-2026-10-31.md#6a-3-c2-1-시간-집-pre-10-pa-04--pa-06-rt-02)).
      9.0.22의 브라우저 근거는
      exact-main CI의 Critical browser gate(Linux Chromium 후보 19, critical 98)와 로컬 후보 19, critical 98, PRO
      Playwright 30, C5-0 랩 4(보고서 라운드 3과 5)다.
      [오너 기기 확인 후보](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#오너-기기-확인-후보-게이트-아님),
      [확인하지 않은 것](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#확인하지-않은-것),
      [R2 보고서의 배포 직후 합성 방 확인](../design/phase5-5-r2-v2-send-2026-10-29.md#배포-직후-합성-방-확인-블라인드-게이트-아님).
- [ ] Phase 5.5 완료(끝 조건 5 채움)와 런타임 의존성 동결 해제: F2 → R2 → R3 → R4가 모두 끝나 Phase 5.5(F1 바닥 789,
      R1 9.0.22, F2 바닥 795, R2 PRO Worker, R3 9.0.25, R4 PRO 정리)가 끝났다. F2(2026-10-30 00:10 ~ 00:14 KST)가 최소 앱
      빌드를 795(9.0.22, PRO 스냅샷 v2를 받는 첫 빌드)로 올렸고(`status`, 같은 값 `set min_app_build=789`,
      `set min_app_build=795`, `status`, revision 3), 그 직후 신호 입장 smoke가 `refusedBelowAppBuildFloor` 795, `appBuild.build`
      796(배포된 main의 빌드)으로 통과했다(위 R2 항목). 이어 R2(PR #528 squash `0e5a9b87`, Release 40901986997, 2026-10-30
      00:30 KST, target `pro-room`)가 PRO Worker의 스냅샷 v2, `timingMode`, null LAN-direct 마감 보내기를 시작했고(PRO room
      `ef882f7c`), 그 사이 9.0.24 / v797(03:20 KST)이 나간 뒤 R3(PR #532 squash `b8ae59e7`, Release 40964572017, 07:18 KST,
      target `app`)가 9.0.25 / v798로 App의 v1 받기를 그만뒀다. 9.0.26 / v799(13:08 KST) 뒤 R4(PR #537 squash `683074bc`,
      Release 41044220520, 19:56 KST, target `pro-room`)가 PRO Worker의 옛 2999 ms 전환 읽기와 CORS 허용 목록의 opt-in 머리글
      이름 둘을 지웠다(PRO room `e7657f88`, 위 R4 항목). 그 런타임 PR들이 적은 되돌리기 경계는 이제 §4 머리의 현재 경계 줄
      (7)(PRO를 9.0.22의 PRO Worker `6abc7131`보다 앞 버전으로 되돌리지 않음, R1-9 부모 실행이 R1 앞 PRO Worker의 동작을
      보임), (8)(9.0.25 뒤에는 그 바닥이 schemaVersion 2를 처음 보내는 PRO Worker `ef882f7c`로 오름, R4 뒤에도 그대로),
      (9)(App을 795 아래로는 App 먼저의 합친 순서)와 hotfix-procedure대로 유효하다. F2, R2, R3, R4의 기록과 배포 뒤 확인은
      위 R2, R3, R4 항목이 정본이다. 런타임 의존성 머지 동결(R3 배포부터 계획한 PRO 정리의 배포까지 Dependabot을 포함한
      런타임 의존성 변경을 머지하지 않음. 그 PRO 릴리스의 부분 게이트가 고르지 않은 App의 배포 SHA와 HEAD 사이 의존성 차이를
      거절하기 때문)은 이 기록으로 푼다. 근거: R4가 2026-10-30 19:56 KST에 배포됐고(§1, Release 41044220520), R3 배포부터 이
      배포까지 머지된 #533(문서), #534(9.0.26), #535(문서), #537(R4)은 런타임 의존성을 바꾸지 않았다
      (`git diff b8ae59e7 683074bc -- package.json package-lock.json`은 버전 줄 셋뿐). 이 기록이 main에 들어가면 Phase 5.5 끝 조건 5가 채워지고,
      Phase 6 첫 단계(시험·검사만)를 따로 '시작' 없이 시작한다(Phase 6 브리프 Q0). 그 뒤 런타임 의존성 변경(열린 Dependabot
      묶음 PR 포함)의 머지는 이 동결에 묶이지 않는다. 다만 머지하면 App 릴리스가 그 변경을 배포할 때까지 App을 고르지 않는
      부분 릴리스(`pro-room` 등)는 같은 부분 게이트에 막힌다. 그래서 위 R4의 늦은 배포 직후 확인이 기록되기 전에 런타임
      의존성 변경을 머지하면, R4 결함의 기본 되돌리기(런타임 변경을 되돌려 `pro-room`으로 다시 내기)도 막혀 그 의존성
      변경을 App과 함께 싣는 `all` 수리 릴리스나 손 되돌리기(PRO를 checkpoint의 `ef882f7c`로, 다음 수리 릴리스는 `all`)만
      남는다.
      [배포 조건과 순서](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#배포-조건과-순서),
      [R1-9 부모 실행](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#r1-9-pro-worker가-저장된-시작-종류와-null-lan-direct-마감을-읽음-zs-02-ple-02),
      [R2 보고서 QA 라운드 4](../design/phase5-5-r2-v2-send-2026-10-29.md#4-운영-전제-f2와-신호-입장-smoke-2026-10-30),
      [R3 보고서의 오너 결정과 순서](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#오너-결정과-순서),
      [R3 보고서 QA 라운드 5](../design/phase5-5-r3-v1-receive-stop-2026-10-30.md#5-pr-ci-자동-코드-리뷰-exact-main-ci-배포-공개-확인과-배포-직후-확인-2026-10-30),
      [R4 보고서의 배포 조건과 순서](../design/phase5-5-r4-pro-cleanup-2026-10-30.md#배포-조건과-순서).

### UI 후속 열차(9.0.21/v794) 배포 뒤 확인: 잠깐 뜨는 글자 600, 칩 한 줄, 미디어 고르기 창 포커스 경쟁

- [ ] 범위와 상태(오너 결정 2026-10-29, PR #522): 굵기 W1 ~ W4(토스트 글자 이름표 600(9.0.19 굵기), 화면 보호기
      트랙 제목 500 → 600, 잠깐 뜨는 글자(토스트, 불러오기·기다리기 줄, 전체 화면 세션 안내, 진행·결과 줄, 흐린 패널 위
      모드 안내)와 빨간 오류 줄은 이름표 600이고 늘 있는 글은 본문 400이라는 규칙(앱, `/events`, 디자인시스템, UI 키트),
      `/events`의 쉬는 닉네임 힌트 650 → 400), 칩 한 줄 C1 ~ C5(14묶음 × 42개 언어 HarfBuzz 칩 폭 가드 시험, 설정·시작
      화면 역할 칩이 데모의 짧은 역할 단어를 읽고 `role.left`, `role.right`, `role.subwoofer`, `role.center` 넷을 42개
      언어에서 지움(168줄), 38개 언어 152줄 문구 줄이기(데모 단계 90줄, 영어 '3. Effects', 줄인 '고급'은 그 언어의
      '수동'), 데모 역할 버튼 아이콘 문턱 340 → 448px, 타밀어 '수동' கைமுறை(오너 확정)), 조립 A1 ~ A5(도움말 역할 목록의
      이름을 칩 단어로(42개 언어와 `index.html` 대체 글 둘), 칩 가드 검토 반영(상자의 근거 CSS 선언 고정, 예외를
      화면별로, 글자 간격 토큰), 터키어 4단계 '4. Turu bitir', Node 24.22.2와 qs 6.16.1, 미디어 고르기 창 포커스 경쟁
      고침). 운영(여섯 Worker 모두 9.0.20 `226219c5`)과 견준 런타임 경로 변경은 App 58개이고 PRO 방, signaling,
      remote-share, Developer API facade, Developer API는 0개라 target `app`이다. 앱 SemVer와 SW 캐시가 바뀌어 업데이트
      창이 뜬다(9.0.14 ~ 9.0.20 탭에는 '나중에'가 있는 보통 창). Developer API D1과 `raise_app_build_floor`는 둘 다
      false이고 최소 앱 빌드는 787 그대로다. 의존성과 버전 요구: Node 고정값이 24.20.0 → 24.22.2다(`.node-version`,
      `package.json`의 `engines.node`와 lockfile 루트, `README.md`. 24.22.1(2026-10-20)이 보안 릴리스이고 24.22.2
      (2026-10-27)가 지금의 24 LTS 패치, 오너 승인 2026-10-29. exact-main CI와 릴리스의 setup-node가 `.node-version`을
      읽어 24.22.2로 돌았다). 개발 의존성 경로(peer → express)의 `qs` override가 6.16.0 → 6.16.1이다(Dependabot alert 33,
      GHSA-6pq8-jhm2-2vcw. GitHub이 main의 lockfile을 읽으면 닫힐 것으로 보며, 이 기록은 닫힌 것을 확인하지 않았다). 칩
      폭 가드의 계산기가 쓰는 개발 의존성 `harfbuzzjs` 1.6.3과 `wawoff2` 2.0.1을 직접 둔다(`subset-font`와 `fontverter`를
      거쳐 lockfile에 이미 있던 판 그대로라 `npm ci`가 새로 받는 것이 없고, install 스크립트가 없음). 앱 런타임 의존성,
      D1 스키마, 비밀, 바인딩, Wrangler 설정, CORS, 계약 표지, 통신 모양, 저장 키, 저장 데이터 모양은 바뀌지 않았다. 새
      문구 키는 없고 지운 키는 `role.*` 넷이다. 자원 소유권은 그대로다(49 records / 445 files, A5는 이미 있는 0초
      타이머의 콜백 안 조건 하나). 배포: head `19dc9e3a`의 PR #522(브랜치 `agent/ui-921`, `0bbd077e` 위, 마지막 런타임
      커밋은 bump `a538da11`이고 그 뒤는 문서 커밋뿐)가 squash `3bfdffcb`(2026-10-29 15:11 KST, 부모 `0bbd077e`)로 main에
      들어갔다. PR CI 40826746972가 success였고, 자동 코드 리뷰는 최종 head `19dc9e3a`에서 지적 없이 끝났다(보안 리뷰는
      돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로 따로 묻지 않고 exact-main CI
      40827745219 뒤 [Release 40828643393](https://github.com/hiefny/MUSIXQUARE/actions/runs/40828643393)(target `app`,
      Developer API D1 false, `raise_app_build_floor` false, attempt 1)로 15:23 KST에 배포했다(§1). App만 이 SHA의
      버전(`06e79397`)이고, 다른 다섯 Worker는 9.0.20 `226219c5`의 버전 그대로이며 부분 릴리스 판정과 App 배포 직전 다시
      확인이 모두 compatible이었다. 배포 전 App(9.0.20 / v793, `50d6557f`)은 checkpoint(artifact 12877807019)가 보존한다.
      smoke는 모두 첫 시도에 통과했고 503·502 재시도는 없었다(Standard HTTPS `bridgeOpenMs` 방장 1,115ms·게스트 401ms).
      배포 뒤 공개 `/service-worker.js`는 `CACHE_VERSION = "v794"`, `/`의 bootstrap 쿼리는 `cache=v794`이고, 공개 상태는
      저장·유효 787, live App 794다. 배포 뒤 Drift Audit 40828970768은 32 pass / 0 fail / 5 manual-only였다(§1). 이 기록
      PR은 §1을 덮어썼고, §4에 이 릴리스의 되돌리기 경계를 더했으며, `release-history.md`에 한 행을 더했고, '다음 App
      릴리스의 런타임 고침' 항목(미디어 고르기 창 포커스 경쟁)과 9.0.20 항목의 배포 뒤 오너 결정·칩 계획 몫을 이 배포
      근거로 닫았다(§2 최근 해결 근거). Phase 5.5 F1(바닥 789, 2026-10-29 18:16 KST)과 R1(9.0.22 / v795, 18:35 KST
      배포)은 이 기록 뒤에 나갔다(§2 맨 위 9.0.22 항목,
      [R1 보고서](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md)). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/ui-followup-921-2026-10-29.md),
      [QA 라운드 5](../design/ui-followup-921-2026-10-29.md#5-조립-검토-반영-뒤-전체-검사-a538da11-2026-10-29-1419--1452-kst),
      [QA 라운드 6](../design/ui-followup-921-2026-10-29.md#6-pr-ci-자동-리뷰-exact-main-ci-릴리스와-공개-확인-2026-10-29).
- [ ] 9.0.21 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 실기기와 iOS Safari, Linux 글꼴 힌팅(가드는 같은 글꼴 파일로
      재지만 화면에 그려진 폭은 다를 수 있고, 받아들인 글자 14개(9.0.38 / v811 열차의 배포(2026-11-05 06:14 KST)부터 12개, 9.0.39 / v812 열차의 배포(2026-11-05 21:22 KST)부터 11개, 아래 항목)는 4px 여유가 없음), 바뀐 화면의 관련 E2E와 WebKit 레인
      전체, 9.0.21 런타임의 전체 직렬 E2E, A1 도움말 역할 이름과 A3 터키어 4단계의 브라우저 화면(시험과 계산기로만 봄),
      화면 낭독기(ml·ta 언어 칩의 바뀐 이름), 원어민 검토(152줄과 A1의 도움말 역할 이름), 실제 Chromium 79 TV
      (`guard:legacy-tv-build` 정적 검사만, exact-main CI에서도 통과), 화면 보호기의 실제 Google Sans 600 면, 실기기와
      하드웨어 키보드에서 A5의 경쟁은 보지 않았다. 운영 브라우저의 업데이트 창(9.0.14 ~ 9.0.20 탭의 '나중에' 있는 창)과
      운영에서 바뀐 화면도 보지 않았다. 9.0.21의 브라우저 근거는 exact-main CI의 Critical browser gate(Linux Chromium
      후보 19, critical 98), 로컬 후보 19와 critical 98(Windows Chromium, 보고서 라운드 4와 5), 조립 전 `986f0c35`와
      9.0.20 런타임을 견준 로컬 Chromium·WebKit QA(라운드 3), A5의 WebKit 반복 실행과 탐침(라운드 5)이다. 라운드 3의
      WebKit은 RTCPeerConnection과 AudioContext가 없어 대역과 옮겨 그린 데모로 쟀고 굵기는 계산된 값만 봤다. 오너가 볼
      것은 보고서의 오너 기기 확인 목록(9개)이다.
      [확인하지 않은 것](../design/ui-followup-921-2026-10-29.md#확인하지-않은-것),
      [오너 기기 확인 목록](../design/ui-followup-921-2026-10-29.md#오너-기기-확인-목록),
      [9.0.38 열차 보고서의 역할 버튼](../design/app-9-0-38-train-2026-11-04.md#31-의도한-변경),
      [9.0.39 열차 보고서의 데모 단계 버튼](../design/app-9-0-39-train-2026-11-05.md#51-켜진-단계의-숨은-번호-접기8afced6c).
- [ ] 오너가 정할 것과 오너 단계(게이트 아님): 보고서의 '바꾸지 않은 것과 오너가 정할 것'에서 열린 것은 원어민 확인
      일곱(vi 'Âm vòm', tr 'Çevresel', pl 'Soprany', ml 'സമാപനം'(대안 'ഫിനിഷ്'), ta 'நிறைவு', ar 'المحيطي', ml
      'സെറ്റിംഗ്'), 4px 여유 아래의 받아들인 글자 14개(결정 (d)(e)의 열, 타밀어 '수동' 둘, 720x360 데모 역할 버튼의
      el·pt-br 둘. 모두 한 줄이고 잘리지 않지만 iOS Safari와 Linux의 글자 폭 차이를 흡수할 4px 여유가 없음. 9.0.38 / v811 열차(위
      9.0.38 절, 2026-11-05 06:14 KST 배포)가 데모 역할 버튼을 `clamp(12px, 1vw, 14px)`로 바꿔 720x360의 el·pt-br 둘이 4px을 넘으므로 그 배포부터 12개.
      9.0.39 / v812 열차(위 9.0.39 절, 2026-11-05 21:22 KST 배포)가 데모의 켜진 단계 버튼에서 숨은 번호의 폭을 접어 오너가 2026-10-28에 둔 한국어 3단계가 4px을 넘으므로
      그 배포부터 11개), 448px
      아이콘 문턱 하나가 한국어와 영어에서도 아이콘을 숨기는 범위(421 ~ 532px 휴대폰, 851 ~ 1120px 두 열 화면. 그 열차부터는 문턱 440px로
      421 ~ 524px 휴대폰, 851 ~ 1100px 두 열 화면), th·vi의
      설정 칩과 데모 효과 카드가 같은 효과를 다르게 부르는 것과 es 칩 Encendido / Apagado 대 토스트 activado /
      desactivado, YouTube 상태 줄 검사가 문자열 키만 읽는 것(선택 후속), 디자인시스템 견본의 Subwoofer다. 관리자 Translations 오너 단계는 할 일 없이 닫았다: 2026-10-29 21:45 KST에 오너가 Translations의 Status All에서 'No suggestions.'를 봤고(관리자 목록은 응답이 정상이고 행이 0일 때만 그 글을 씀), 같은 날 21:5x KST 공개 목록 GET(`/api/translations/suggestions`, 인증 없음)이 42개 언어 모두 200에 0건이었다(2026-10-28에도 오너가 같은 화면을 봄, 9.0.20 보고서). 저장된 제안이 없으므로 오래됨이 될 승인 줄도 없다. 그래서 이 열차가 바꾼 194값과 지운 키 넷에 남길 정리도 없다(9.0.23 기록에서 닫음).
      [바꾸지 않은 것과 오너가 정할 것](../design/ui-followup-921-2026-10-29.md#바꾸지-않은-것과-오너가-정할-것),
      [9.0.38 열차 보고서의 역할 버튼](../design/app-9-0-38-train-2026-11-04.md#31-의도한-변경),
      [9.0.39 열차 보고서의 데모 단계 버튼](../design/app-9-0-39-train-2026-11-05.md#51-켜진-단계의-숨은-번호-접기8afced6c).

### UI 후속 열차(9.0.20/v793) 배포 뒤 확인: 대화상자 나가기, 굵기 역할, PRO 영수증 원장 결정 (1)(2)

- [ ] 범위와 상태(오너 결정 2026-10-27 ~ 2026-10-29, PR #516): 9.0.19 UI 묶음이 남긴 넷(V1 숨은 설정 기기 목록
      칸과 내보내기 아이콘의 효과 없는 opacity 삭제, V2 잠긴 리버브·EQ·가상 효과 그룹의 설명 문장(42개 언어 두 키,
      번역 가이드 규칙 10), V3 짧은 화면의 수동 싱크 패널(높이 360px 이하 여백, 350px 이하 44px 알약)과 두 열 사이드바
      로고 문턱 370 → 360px, V4 멤버 내보내기 아이콘의 키보드 포커스 빨강), 9.0.18이 남긴 영수증 원장 결정 (1)(2)(B1:
      원장이 찬 PRO 방에서 사람이 누른 재생 조작이 거절되면 기존 토스트 `pro.room_state_limit`. B2: PRO 방 Worker가 용량
      거절 이유를 원인별로 나누고 브라우저 경로의 재생목록 바이트 한도만 `PLAYLIST_CAPACITY_EXCEEDED`로 답함), V5
      Developer API 재생 영수증 문구(공개 OpenAPI와 개발자 안내), PRO 방 등록 창 주 버튼 '등록'(42개 언어), 대화상자
      나가기(F1 ~ F15와 검토 반영 넷: 바깥 클릭으로 닫히는 창은 휴대폰 채팅 시트뿐, 나갈 수 있는 상태마다 왼쪽에 보이는
      나가기, Esc는 모든 창에서 뒤로가기와 같음), 글자 굵기 다섯 역할(제목 700, 고른 것 700, 고르지 않은 것 500, 이름표
      600, 본문 400)과 문자별 제목 자간, 머리글 로딩 줄 이름표 600(오너 결정 2026-10-29, 9.0.19와 같은 굵기). 운영(App
      9.0.19 `1a99fe49`, PRO 방 열차 A `7824d301`, 나머지 넷 9.0.18 `53a4f397`)과 견준 런타임 경로 변경은 App 98개, PRO
      방 2개, signaling 1개(B2가 고친 `cloudflare/pro-room-diagnostics.ts`), remote-share·Developer API facade·Developer
      API 0개라 target `all`이다. 앱 SemVer와 SW 캐시가 바뀌어 업데이트 창이 뜬다(9.0.14 ~ 9.0.19 탭에는 '나중에'가 있는
      보통 창). Developer API D1과 `raise_app_build_floor`는 둘 다 false이고 최소 앱 빌드는 787 그대로다. 신규
      의존성·D1·비밀·바인딩·Wrangler 설정·CORS·계약 표지·저장 키·저장 데이터 모양 변경은 없고, 자원 소유권은 주인이
      그대로다(RO-23, RO-30 문장, navigation-sinks `peer.ts` 1 → 2, 49 records / 445 files). 배포: head `a40da6ff`의 PR
      #516(브랜치 `agent/release-920`, `91aa77bb` 위 87커밋, 마지막 런타임 커밋은 bump `e1e638bf`)이 squash
      `226219c5`(2026-10-29 05:19 KST, 트리가 `a40da6ff`와 같고 부모는 `91aa77bb`)로 main에 들어갔다. PR CI
      40760987030이 11/11 통과했고(Linux Chromium 후보 19와 critical 98), 자동 코드 리뷰는 최종 head `a40da6ff`에서
      지적 없이 끝났다(👍, 보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로
      따로 묻지 않고 exact-main CI 40762329260 뒤 배포했다. 같은 후보의 Production Release 세 번 가운데 앞의 둘
      ([40763682462](https://github.com/hiefny/MUSIXQUARE/actions/runs/40763682462), [40765051286](https://github.com/hiefny/MUSIXQUARE/actions/runs/40765051286))은 PRO room,
      remote-share, signaling을 배포한 뒤 signaling smoke(WebSocket 업그레이드 HTTP 503, 그다음
      `protected host closed 1006`)에서 실패했다. 두 번 모두 App 배포 전이었고, 실패 자동 복구가 세 Worker를 직전
      버전으로 되돌리고 signaling Custom Domain 기준을 복원했으며 독립 recovery job도 success였다. 세 번째
      [Release 40766362722](https://github.com/hiefny/MUSIXQUARE/actions/runs/40766362722)(target `all`, Developer API D1 false,
      `raise_app_build_floor` false, attempt 1)가 05:52 KST에 성공했다(§1). 여섯 Worker 모두 이 SHA의 버전이고(App
      `50d6557f`, PRO room `35d4e294`, signaling `d212819f` 등), 이 실행의 smoke는 모두 첫 시도에 통과했다(Standard HTTPS
      `bridgeOpenMs` 방장 1,720ms·게스트 644ms). 방 코드 재사용 표지는 첫 실행부터 약 22분 `disabled`였다가
      `ready`(release `226219c5`)로 돌아왔다. 배포 뒤 공개 `/`와 SW는 v793, `/developers/openapi.yaml`과 `/developers`는 V5
      문구이고, 공개 상태는 저장·유효 787, live App 793이다. 배포 뒤 Drift Audit 40767274998은 32 pass / 0 fail / 5
      manual-only였다(§1). 이 기록 PR은 §1을 덮어썼고, §4에 이 릴리스의 되돌리기 경계를 더했으며,
      `release-history.md`에 실행마다 한 행(셋)을 더했고, '운영·보안' 영수증 원장 항목의 (1)(2)와 UI 묶음 항목의 오너
      항목 셋을 이 배포 근거로 닫았다(§2 최근 해결 근거). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA 보고서](../design/ui-followup-920-2026-10-29.md),
      [QA 라운드 3](../design/ui-followup-920-2026-10-29.md#3-최종-검사와-릴리스-준비-bump-e1e638bf-2026-10-29-0253--0359-kst),
      [QA 라운드 5](../design/ui-followup-920-2026-10-29.md#5-pr-ci-자동-리뷰-exact-main-ci-세-번의-릴리스와-공개-확인-2026-10-29).
- [ ] 9.0.20 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 실기기, iOS Safari, 화면 낭독기, 실제 Chromium 79 TV, 원어민
      검토(V2 두 키 42개 언어, 등록 라벨 40개 언어), V1 운영 빌드의 계산된 `display`와 V4 키보드 포커스 프레임은 보지
      않았고, 배경을 누른 뒤의 Esc와 방 권한 없는 데모 게스트 나가기를 다루는 커밋한 E2E는 없다. WebKit은 #518 뒤
      main `edd6ee94`의 Full E2E 40773241908에서 Linux WebKit(iPhone 에뮬레이션) 93 통과·5 건너뜀과 운영 빌드 SW 시험 1
      통과가 있고(§1 Full E2E), 두 번째 Windows 기계의 로컬 비교가 있다(Windows WebKit 26.6, iPhone 13 에뮬레이션, bump
      `e1e638bf` 대 9.0.19 `91aa77bb`, 보고서 QA 라운드 6). 그 스위트에서 9.0.20의 실패는 모두 9.0.19에서도 실패하거나
      #518이 고친 것이다(SW 시험 하나는 Windows WebKit에서만 실패했고 시험만 고친 #520이 그 허용 목록을 고침, §1 Full
      E2E). 탐침은 9.0.19보다 나쁜 곳 10곳(굵기 역할 셋은 아래 오너 항목. 제목 자간 일곱은 2026-10-28 자간 규칙의 결과로 제목이 한 줄
      늘 뿐 잘림이 없고, 로컬 비교는 줄 수를 바꾸지 않기를 권하며, 늘어난 줄 수는 보고서 오너 항목 3·13·19로 열려
      있음)과 나아진 곳(배경을 눌러도 창이 열려 있고 Esc가 맨 위 창만 닫아 뒤로가기와 같음, 640x350 수동 싱크 패널이
      다섯 언어 모두 화면 안)을 찾았고, 다섯 언어만 봤다. 운영 브라우저의 업데이트 창(9.0.14 ~ 9.0.19 탭의 '나중에' 있는
      창)과 운영에서 바뀐 화면도 보지 않았다. signaling은 세 실행에서 배포 셋과 되돌리기 둘로 버전이 다섯 번
      바뀌어(05:32 ~ 05:50 KST) 열린 Standard 방이 신호 연결을 여러 번 다시 이었을 수 있는데, 운영에서 관찰하지
      않았다(바닥 787 아래 방장은 재연결에서 거절). 두 signaling smoke 실패의 원인은 미확정이다(signaling Worker 소스와
      smoke 스크립트는 9.0.19 때와 같음, 같은 시각 Cloudflare 공개 상태의 Ashburn(IAD) 네트워크 성능 문제, 9.0.5와 같은
      모양, §1). 원장을 채운 운영 PRO 방(B1)과 3 MiB 재생목록(B2)은 운영에서 일부러 만들지 않는다. 9.0.20 런타임의 전체
      직렬 E2E는 #518 뒤 main `edd6ee94`의 Full E2E 40773241908이 통과했다(§1 Full E2E, §2 최근 해결 근거). 오너가 볼
      것은 보고서의 오너 기기 확인 목록(16개)이다. 그 가운데 4(휴대폰 채팅 시트의 왼쪽 위 닫기)는 2026-10-30 오너가
      기기에서 보고 그 닫기를 지우기로 한 결정으로 답했다(§2 위 채팅 시트 항목, App 9.0.26 / v799로 2026-10-30 13:08 KST
      배포, 오너 iPhone에서 닫기 없음 확인).
      [확인하지 않은 것](../design/ui-followup-920-2026-10-29.md#확인하지-않은-것),
      [오너 기기 확인 목록](../design/ui-followup-920-2026-10-29.md#오너-기기-확인-목록),
      [9.0.26 열차 보고서](../design/app-9-0-26-train-2026-10-30.md),
      [QA 라운드 6](../design/ui-followup-920-2026-10-29.md#6-9019와-견준-로컬-webkit-비교-2026-10-29).
- [ ] 오너가 정할 것과 오너 단계(게이트 아님): 보고서의 오너 항목 19개 가운데 항목 4(영어 360px 'Center Speaker'
      칩)와 항목 13의 고른 700 몫(설정 칩, 데모 효과 칩, ml 320px 아래 탭 '설정', 데모 단계 알약의 말줄임)은 9.0.21이
      짧은 역할 단어와 칩 문구로 고쳐 닫았다. 2026-10-29 오후 오너 결정으로 9.0.23이 구현해 같은 날 21:22 KST에 배포한
      몫도 닫았다(§2 최근 해결 근거, §2 맨 위 9.0.23 항목): 1의 등록 라벨 시험 기준과 ru 16자(1a), 두 열 사이드바 시험의
      3px 여유(6), 9.0.19에서 이어진 일본어 시작 화면 알약(7), 8 ~ 12, 13·19의 ja·zh 제목 낱말과 제목 넘침(조립한 브랜치의
      전수 측정이 새로 찾은, 처음 잰 창의 ta 320px 제목 넘침 포함), 17의 데모 마무리 쌍(9.0.18부터의 320px 타밀어 넘침),
      18(조립한 브랜치의 전수 측정이 새로 찾은 데모 머리글 트랙 제목 두 줄). 열려 있는 것은 등록 버튼의 tr·fr 뜻(1b, tr
      'Kaydet', fr 'Enregistrer'), 관리자 목록의 접속 중 구분이 색뿐인 것(2), 굵기 역할과 제목 자간이 늘린 줄 수(3의
      한국어 390px 미디어 고르기 제목, 5의 320px 탭 제목 잘림, 13의 제목 자간·이름표 600·연쇄 줄, 19의 처음 잰 창 제목이
      8개 언어에서 한 줄 느는 것), Google 로그인 버튼 500(14), 커닝 범위(15), V2 태국어와 원어민 검토(16), 17의 다른
      9.0.19 이어진 항목이다. 13·19의 남은 끊김(단계형 PIN 제목의 ja·zh, Safari·iOS의 ja, ja 한 제목 세 줄)은 §2 맨 위
      9.0.23 항목에 있다. V1이 지운 두 키(`common.connected`, `settings.devices_title`)의 남은 제안 줄을 거절하는 오너 단계는 할 일 없이
      닫았다(9.0.23 기록에서 닫음): 2026-10-29 21:45 KST에 오너가 Translations의 Status All에서 'No suggestions.'를 봤고(관리자 목록은 응답이 정상이고 행이 0일 때만 그 글을 씀), 같은 날 21:5x KST 공개 목록 GET(`/api/translations/suggestions`, 인증 없음)이 42개 언어 모두 200에 0건이었다(2026-10-28에도 오너가 같은 화면을 봄, 9.0.20 보고서). 저장된 제안이 없으므로 오래됨이 될 승인 줄도 없다. 배포 뒤 더한 오너 결정(2026-10-29 오전: 토스트 글자 600,
      잠깐 뜨는 글자와 빨간 오류 줄 600 규칙, 화면 보호기 트랙 제목 600, 칩 한 줄 계획과 역할 칩의 짧은 말)과 로컬
      WebKit 탐침(QA 라운드 6)이 찾은 굵기 역할의 둘(고른 설정 칩이 두 줄이 되는 ar 320x568·ml 390x844, ml 아래 탭
      '설정'의 말줄임)은 9.0.21이 구현해 2026-10-29 15:23 KST에 배포했으므로 닫았다(§2 최근 해결 근거). 제목 자간과
      이름표 600 쪽의 줄 수는 그대로 열려 있다.
      [바꾸지 않은 것과 오너가 정할 것](../design/ui-followup-920-2026-10-29.md#바꾸지-않은-것과-오너가-정할-것),
      [9.0.21 보고서의 오너 항목 8](../design/ui-followup-921-2026-10-29.md#바꾸지-않은-것과-오너가-정할-것),
      [9.0.23 보고서의 오너 결정](../design/ui-owner-923-2026-10-29.md#오너-결정-2026-10-29).

### PRO 영수증 후속 열차 A(PRO 방 Worker만, App 9.0.19/v792 그대로) 배포 뒤 확인: 끝난 삭제와 끝난 예약의 영수증 놓기

- [ ] 범위와 상태(오너 결정 2026-10-28 아침, 9.0.18이 남긴 영수증 원장 결정의 3번, PR #512): 명시적 삭제를 마치는
      커밋은 진행 중 영수증을 원장 주인(`releaseIdempotencyRecord`)으로 놓고 최종 영수증을 쓰지 않는다. 예약 영수증은
      asset이 없거나, `reserved`가 아니거나, 삭제 중이면 놓는다(`releaseSettledReserveReceipts`, 완료는 자기 예약의 자리를
      완료 커밋 안에서 돌려받음). 그래서 R2 삭제가 성공하는 한 일괄 삭제는 원장을 채우지 않고, 업로드는 파일마다 2분짜리
      영수증 하나라 2분에 약 256개까지 받는다. 바뀌는 답은 앱이 보내지 않는 같은 key 재전송뿐이다(끝난 삭제는 바로 404
      `ASSET_NOT_FOUND`, 예약 상태를 벗어난 asset의 예약은 새 예약). 원장 한도 256, 영수증 모양, 시간 집은 그대로다.
      RO-53은 같은 주인을 넓혔고 새 기계는 없다. 바뀐 런타임 파일은 `cloudflare/pro-room-worker.ts` 하나라 target
      `pro-room`(Developer API D1 false, `raise_app_build_floor` false)이고, App은 9.0.19 / v792 그대로라 업데이트 창이
      없다. 배포: head `b0530a8f`의 PR #512가 squash `7824d301`(2026-10-28 21:53 KST, 트리가 `b0530a8f`와 같고 부모는
      `2bed0a50`)로 main에 들어갔다. PR CI 40690273621이 11/11 통과했고, 자동 코드 리뷰는 최종 head `b0530a8f`에서 지적
      없이 끝났다(👍, 보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로 따로
      묻지 않고 exact-main CI 40691518768 뒤
      [Release 40692809244](https://github.com/hiefny/MUSIXQUARE/actions/runs/40692809244)(target `pro-room`, Developer API
      D1 false, `raise_app_build_floor` false, attempt 1)로 22:03 KST에 배포했다(§1). PRO room만 이 SHA의
      버전(`a04acac1`)이고, App은 9.0.19의 `5a4284d6`, 다른 넷은 9.0.18 `53a4f397`의 버전 그대로이며 부분 릴리스 판정과 PRO
      방 배포 직전 다시 확인이 모두 compatible이었다. 배포 전 PRO room(9.0.18의 `61e60919`)은 checkpoint가 보존한다.
      PRO room smoke는 첫 시도에 새 버전을 읽었고 실패한 smoke와 재시도는 없었다. 배포 뒤 공개 상태는 저장·유효 787, live
      App 792이고, 공개 `/`와 SW는 9.0.19의 v792 그대로다. 배포 뒤 Drift Audit 40693134645는 32 pass / 0 fail / 5
      manual-only였다(§1). 이 기록 PR은 §1을 덮어썼고, §4에 이 릴리스의 되돌리기 경계를 더했으며, `release-history.md`에
      한 행을 더했고, 아래 '운영·보안' 영수증 원장 항목의 (3)을 이 배포 근거로 닫았다(§2 최근 해결 근거). 순서: 9.0.19 뒤,
      9.0.20 앞으로 나갔다. 9.0.20(UI 후속 열차, target `all`)은 열차 A가 들어간 main에서 만들어 2026-10-29 05:52 KST에
      배포됐고(맨 위 항목, Release 40766362722), 그 checkpoint가 열차 A의 PRO 방 Worker(`a04acac1`)를 직전 버전으로
      보존한다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA·되돌리기 보고서](../design/pro-receipt-followup-a-2026-10-28.md),
      [QA 라운드 2](../design/pro-receipt-followup-a-2026-10-28.md#qa-라운드-29019-main-위-로컬),
      [QA 라운드 3](../design/pro-receipt-followup-a-2026-10-28.md#qa-라운드-3pr-ci-자동-리뷰-exact-main-ci-배포와-공개-확인).
- [ ] 열차 A 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 운영 방의 원장 상태는 바깥에서 읽을 수 없어, 운영 방에서 파일
      수백 개 일괄 삭제가 원장을 채우지 않는 모습, 작은 파일 일괄 업로드가 2분에 약 256개까지 받는 모습, 배포 뒤 첫 prune이
      9.0.18이 남긴 끝난 asset의 예약 영수증을 놓는 모습은 보지 않았다(아래 '운영·보안' 항목). R2 장애 중의 일괄 삭제는
      지금처럼 원장을 채울 수 있고 런타임은 바꾸지 않았다. 운영 PRO 방 Worker를 9.0.18로 실제로 되돌려 보지는
      않았다(되돌리기는 `53a4f397` Worker 코드로 한 번만 확인, §4). 실기기와 열차 A 런타임의 전체 직렬 E2E도 없다(§1 Full
      E2E).
      [확인하지 않은 것](../design/pro-receipt-followup-a-2026-10-28.md#확인하지-않은-것),
      [한계](../design/pro-receipt-followup-a-2026-10-28.md#한계),
      [9.0.18 Worker 코드로 한 번 확인](../design/pro-receipt-followup-a-2026-10-28.md#9018-worker-코드로-한-번-확인).

### UI 묶음(9.0.19/v792) 배포 뒤 확인: 버튼 라벨 역할표, 알약 간격, 호버 관문 하나, 위험 빨강 역할, 이름·힌트 문구

- [ ] 범위와 상태(오너 지시 2026-10-27 07:15 KST, PR #510): UI 감사와 힌트 문구 감사의 추천 방향을 전부 한 묶음으로 반영해 배포한다(오너
      부재, 바로 배포 원칙). 최종 오너 결정(2026-10-28 오전, U14, 앞선 15px / 700 하나와 좁은 칸 예외 U12 ~ U13 보완,
      대화상자 버튼 사이 12px을 대체): 운영 9.0.18에 미리보기 스크립트를 얹은 로컬 미리보기가 최종 초안이다(700은 다크
      모드에서 뭉쳤고 한국어가 특히 심했으며, 아이콘 위계 때문에 700을 두자던 결정은 거둠). 버튼 라벨은 역할표를 따른다:
      CTA(모든 액션 버튼) 15px / 600 / 1.25 / 기본 자간, 칩(`.ch-opt`) 14px, 탭(데스크톱 설정 하위 탭) 13px, 루트 토큰
      `--button-label-size`, `-weight`, `-line-height`, `-letter-spacing`, `--button-label-chip-size`,
      `--button-label-tab-size`. 9.0.18보다 나빠지는 좁은 칸만 역할 안에서 푼다: `.btn-label-compact`(719px 이하 칩 크기
      14px)를 로그아웃·계정 삭제(언제나 같은 크기)와 미디어 고르기 선택지 셋이, 420px 이하 탭 크기 13px을 데모 마무리
      쌍과 효과 선택 카드가 쓴다. 동기화·미디어와 미디어 선택지의 자간 −0.3px, 600 복원 예외들, 계정 삭제 14px, 데모 카드
      13.5px은 없다. 미디어 선택지 라벨은 낱말 단위로 줄을 바꾼다(한국어 keep-all, 일본어 auto-phrase). 최종 검사 반영(U15):
      시작 실패 화면의 다시 시도도 다른 액션 버튼처럼 CTA 역할(15px / 600 / 1.25 / 기본 자간)이다(결정 B). 일본어 시작
      화면 액션 알약의 구절 단위 줄바꿈은 라운드 11에서 시도했다가 뺐다(결정 A, 아래 오너가 정할 것). PR CI 수정(U16):
      Linux Chromium이 장치 배율 1에서 Pretendard를 힌팅해(14px 소문자가 15px 전진폭으로, BETA 배지가 2.5px 넓게) 미디어
      선택지 라벨이 9.0.18보다 많이 줄바꿈되던 것을 선택지 버튼(`#media-source-overlay .file-select-btn`, BETA 배지 포함,
      재생 탭 동기화·미디어는 아님)의 `text-rendering: geometricPrecision`으로 고쳤다(오너 결정은 그대로). 알약 사이는 옆
      10px, 아래 12px이고 360px 이하 대화상자 알약 좌우는 24px, 알약은 56px이다. 한국어 화면 글 `초대 링크 복사하기`,
      `{{name}}님의 권한`, 데모 단계 칩(`1. 기기 연결하기` 등)은 9.0.18 값으로 되돌렸다. 그 밖의 묶음: 빨간 글자·아이콘은
      역할 `--danger-foreground` 하나, 호버는 `src/ui/hover-pointer.ts`가 주인인 관문 하나(모든 `:hover`가
      `:where(html[data-hover-pointer])` 아래, 호버 미디어 쿼리 0), 재생목록 − 는 화살표 굵기와 약 9.2px, 힌트는
      `src/ui/control-hint.ts` 하나, − 이름 고정과 선택 개수 상태 칸, 이름·힌트 명사형(42개 언어, 언어 검토 포함). 위험
      빨강은 기본 두 테마가 운영 `#ff3b30`과 9.0.18 색조이고 라이트 대비 강화만 `#a4001d`다(4.5:1 계약은 대비 강화 두
      팔레트만). 계정 삭제는 기본 두 테마에서 9.0.18 표면(새 `--control-danger-dialog` 토큰 셋)이다(U11). 영어 화면 글은
      바뀌지 않는다(`common.youtube_video`는 9.0.18 `YouTube Video`). 도달할 수 없던 빨간 '연결 끊김' 배지와 42개 언어
      `common.disconnected`를 지웠고, 5B 기록이 넘긴 주석은 `31766f7c`에서 고쳤다(주석만). main은 9.0.18 / v791
      (`6a23c46e`)까지 합쳤다(`2eaaf4c5`). 마지막 코드 커밋은 U16 Linux 힌팅 끄기 `af713563`(테스트 먼저 `0d5db253`)이고
      그 앞은 U15 시작 실패 다시 시도 `901439c0`(테스트 먼저 `dccad926`), U14 역할표 `5f15d017`(테스트 먼저 `520ba501`), 간격 시험 고침 `023832de`, 한국어 글 `aff570bd`(테스트 먼저
      `9b619da0`), 간격 `4e8d9e5e`(테스트 먼저 `bb5615d3`)다. 라운드 11의 두 U15 커밋(`6f5102d9`, `4b42ccd5`)과 그
      테스트(`ee2352ef`, `615c246f`)는 결정 A·B로 바뀌거나 빠졌다. bump
      `c2ef3d97`(9.0.19 / v792, 앱 빌드 792, 버전 거울 여섯 파일, 같은 내용을 다시 얹은 bump)이 마지막
      런타임 커밋이며 문서 커밋 아홉(`f35b2704` ~ `26045c75`)만 뒤따른다. 받아들인 한계: Chromium 79 TV는 호버 효과가 없다
      ([허용 위험 #20](../known-accepted.md#20-chromium-79-tvs-show-no-hover-effects)). 운영 9.0.18(`53a4f397`)과 견준
      런타임 경로 변경은 App 84개이고 나머지 다섯 Worker는 0개라 target은 `app`이다. 앱 SemVer와 SW 캐시가 바뀌어
      업데이트 창이 뜬다. Developer API D1과 최소 앱 빌드 올리기는 둘 다 false다(바닥 787 그대로). 신규 의존성·D1·비밀·
      바인딩·계약 표지·통신 모양·저장 키 변경은 없고 자원 소유권 기록도 그대로다(49 records / 445 files). 라운드 10
      (`4df505a1`): 9.0.18(`6a23c46e`) 대비 42개 언어 × 320 ~ 390px 실제 앱 측정(26,628개 경우)에서 순수 CTA의 나쁜 곳 셋을
      역할 안의 좁은 칸으로 고친 뒤 나쁜 경우 0, 두 버튼 창 쌓임은 모두 9.0.18보다 적거나 같음(수동 싱크 말라얄람어 다섯은
      U8 탓이고, 그중 320·340px은 9.0.18이 한 줄로 패널을 넘던 곳이라 쌓임이 고침). 라운드 13(`c2ef3d97`, U16 뒤
      브랜치를 `901439c0`부터 다시 쌓음): 테스트 먼저 1 failed 뒤 통과, 로컬 Linux 에뮬레이션(FreeType 힌팅 전진폭을 구운
      글꼴, CI의 10개를 그대로 재현)에서 CI의 19개 크기와 480px 나쁜 경우 0(Windows와 모든 경우가 같음), bump 내용은
      `5e37f177`과 같음(`git range-diff`), 단위 688 files / 16,372, `tsc`, `typecheck:tests`, lint, `format:check`, SW 캐시·릴리스 식별 가드를 포함한 `build:checked` 전체 통과(eager JS 456.5 KiB gzip), 후보 E2E 19, critical E2E 94, `adaptive-actions`·`component-cascade`·`app-entrance`·`system-audio-controls` 61 통과. 앞선 라운드 1 ~ 12(라운드 11의 일본어 알약 측정 포함)와 증분별 테스트 먼저 근거는 보고서에 있다. PR #510의 첫 CI(run
      40536929572, head `1524c1d4`)는 핀란드어 `Synkronoi` 두 줄로 실패했고 U12가 고쳤다. 두 번째 CI(run 40649663894,
      head `c23a1fc1`)에서는 그 320px 시험과 데모 마무리 쌍 탐침이 Linux에서 통과했고, 좁은 칸 탐침이 340·360·375·421px에서
      미디어 선택지 라벨 10개로 실패해 U16이 고쳤다. 배포: head `26045c75`의 PR #510이 squash `1a99fe49`(2026-10-28
      19:07 KST, 트리가 `26045c75`와 같고 부모는 `6a23c46e`)로 main에 들어갔다. U16을 push한 뒤의 PR CI 40665779233이
      11/11 통과했고, 그 Critical browser gate가 Linux Chromium에서 후보 19와 critical 94(좁은 칸 탐침 19개 크기 포함)를
      통과해 U16을 실제 Linux에서 확인했다. 자동 코드 리뷰는 PR을 연 head `1524c1d4`에서만 지적 없이 끝났고(👍, 보안
      리뷰는 돌지 않음), U12 ~ U16을 담은 그 뒤 head(최종 `26045c75` 포함)에는 결과가 없다(§1 검증 범위). 오너 지시(바로
      배포 원칙)대로 따로 묻지 않고 exact-main CI 40669668612 뒤
      [Release 40670881163](https://github.com/hiefny/MUSIXQUARE/actions/runs/40670881163)(target `app`, Developer API
      D1 false, `raise_app_build_floor` false, attempt 1)로 19:19 KST에 배포했다(§1). App만 이 SHA의 버전(`5a4284d6`)이고,
      다른 다섯 Worker는 9.0.18 `53a4f397`의 버전 그대로이며 부분 릴리스 판정과 App 배포 직전 다시 확인이 모두
      compatible이었다. 배포 전 App(9.0.18 / v791, `c7a0d90f`)은 checkpoint가 보존한다. smoke의 503·502 재시도와 실패는
      없었다. 계정 경계 smoke가 페이지 읽기 strict 787을, Standard HTTPS smoke가 바닥 787 위에서 빌드 792 방장·게스트
      입장을(`bridgeOpenMs` 방장 830ms·게스트 357ms) 봤다. 배포 직전 floor `status`는 돌리지 않았고, 배포 뒤 공개 상태는
      저장·유효 787, live App 792다. 배포 뒤 Drift Audit 40686792254는 32 pass / 0 fail / 5 manual-only였다(§1). 이 기록
      PR은 §1을 덮어썼고, §4에 이 릴리스의
      되돌리기 경계를 더했으며, `release-history.md`에 한 행을 더했다. Phase 5.5(구버전 제거 열차 3과 PRO 스냅샷 v2)는
      9.0.20 뒤 오너 승인(2026-10-29)으로 시작했다(§1 마지막 프로덕션 변경). 로컬 결과는 exact-main-SHA 후보를 대신하지
      않았다.
      [변경·QA 보고서](../design/ui-bundle-2026-10-27.md),
      [QA 라운드 13](../design/ui-bundle-2026-10-27.md#13-pr-ci-실패와-수정-u16-bump-c2ef3d97-2026-10-28-1755--1835-kst),
      [QA 라운드 14](../design/ui-bundle-2026-10-27.md#14-pr-ci-자동-리뷰-exact-main-ci-배포와-공개-확인-2026-10-28).
- [ ] 9.0.19 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 실기기(컨버터블 자세 전환 포함), WebKit과 iOS Safari, 화면
      낭독기(NVDA, VoiceOver, TalkBack), 실제 Chromium 79 TV, 실제 Windows 고대비 테마, 40개 언어 원어민 검토는 하지
      않았다. 운영 브라우저의 업데이트 대화상자(9.0.14 ~ 9.0.18 탭의 '나중에' 있는 창)와 운영에서 바뀐 화면도 보지
      않았다. 9.0.19 런타임의 전체 직렬 E2E는 main `c37220df`에서 손으로 돌린 40708045873 하나이고, 실패 여섯이
      있었다(다섯은 시험만 고친 #518 뒤 main의 Full E2E 40773241908에서 통과, `complex-scenarios` 하나는 9.0.20이 고침,
      §2 최근 해결 근거). 오너가 볼 것은
      보고서의 오너 기기 확인 목록(15개)이다.
      [확인하지 않은 것](../design/ui-bundle-2026-10-27.md#확인하지-않은-것),
      [오너 기기 확인 목록](../design/ui-bundle-2026-10-27.md#오너-기기-확인-목록).
- [ ] 오너가 정할 것(게이트 아님, 보고서의 오너 항목): 미리보기 스크립트가 함께 바꾼 버튼 속 내용·제목·배지(언어·재생목록
      칸 이름, 재생목록 제목 전환, 트랙 이름·번호, 역할 배지,
      초대 코드 묶음, 인사말 제목, 관리자 권한 창의 '기본 포함' 배지 등)를 미리보기처럼 바꿀지, 미리보기와 다른 크기 둘(폭
      719px 이하 compact 멤버 다섯 14px, 미리보기는 15px. 데모 효과 카드 420px 이하 13px, 미리보기는 13.5px), 데스크톱
      프로필의 좁은 시스템 오디오 라벨이 9.0.18보다 나쁜 폭(U16의 320 ~ 719px 1px 간격 측정에서 테마마다 열아홉: 한국어가
      낱말을 지키느라 한 줄 많은 열, 남는 폭 30px 안팎에서 한 줄 많고 6.25px 더 넘치는 일곱, 중국어(번체) `系統音訊`가
      `音訊` 가운데서 끊기는 둘. Windows와 Linux 에뮬레이션이 같고 CI 크기에는 없음), 시작 화면 뒤로 옆 알약의 일본어
      잠시만요(`お待ちください...`)가 320 ~ 347px에서 9.0.18처럼 알약 안에서 두 줄인 것(322 ~ 347px의 줄바꿈 자리는 9.0.18과
      같은 `お待ちくださ|い`, 320 ~ 321px만 9.0.18의 `お待ちくだ|さい`와 다름. U15가 시도한 구절 단위 줄바꿈은 알약을 320px에서
      111.6px로 넓혀 뒤로·알약 묶음을 화면 가운데에서 오른쪽으로 12.8px 밀어 시작 화면 가운데 정렬 결정 8.11.16에 어긋나서
      뺐다. 이대로 둘지, 가운데 정렬을 지키는 다른 방법으로 한 줄을 만들지), 이동·복사 창의 아주 짧은 화면 압축, 언어 목록 줄의
      라이트 호버, 추천표에서 손대지 않은 넷, 9.0.18부터 있던 320px 데모 쌍 타밀어 나가기 넘침(4.80px). 잠긴 음향 설정
      그룹의 이어 읽기(보고서 오너 항목 4), 숨은 설정 기기 목록 칸 삭제(오너 항목 5), 말라얄람어 수동 싱크 패널의 높이
      360px 이하 압축(오너 항목 8)은 9.0.20이 고쳐(V2 설명 문장, V1 삭제, V3 짧은 화면 단계) 2026-10-29 05:52 KST에
      배포했으므로 닫았다(§2 최근 해결 근거). 나머지는 그대로 열려 있다.
      [바꾸지 않은 것과 오너가 정할 것](../design/ui-bundle-2026-10-27.md#바꾸지-않은-것과-오너가-정할-것),
      [9.0.20 보고서의 V1 ~ V3](../design/ui-followup-920-2026-10-29.md#v1-숨은-설정-기기-목록-삭제).

### PRO 방 영수증 보관 시간 줄이기(9.0.18/v791) 배포 뒤 확인: 다시 보낼 수 있는 동안만 두는 브라우저 영수증과 원장이 찼을 때의 안내

- [ ] 범위와 상태(오너 결정 2026-10-27 "보관 시간 줄이기", PR #508): PRO 방의 브라우저 영수증 원장(256개, 방 전체가
      함께 씀)에 영수증을 앱이 같은 요청을 다시 보낼 수 있는 동안만 둔다. 재생목록 편집·전환·이동/복사, 예약, 파일 삭제,
      BOT 컨텍스트·실행은 2분, 재생 명령은 2분(설정한 presence가 길면 2 × (presence + 6초)), 업로드 완료는
      재생목록이 asset을 가리키면 바로 해제하고 길어야 완료 시각 + GC 유예(운영 15분)다. 9.0.17이 남긴 24시간
      영수증은 배포 뒤 첫 prune에서 잘린다. 별도인 Developer 원장의 변경 영수증(BOT 내부 key와 발급 key)은 24시간,
      명령 영수증(BOT 재생 명령 포함)은 10분 그대로이고(변경 영수증은 BOT 추가의 유일한 중복 방지이자 공개 계약),
      원장 한도 256도 그대로다(9.0.17은 256을 넘는 방을 불러오지 못함). 원장이 찼을 때 재생목록 편집·전환·이동/복사와
      끌어 옮기기는 "재생목록이 변경됐어요"(끌어 옮기기는 "트랙 위치를 바꾸지 못했어요") 대신 새 토스트
      `pro.room_state_limit`(42개 언어)을 보여 주고, 업로드는 대화상자 문장 `pro.upload.room_state_limit` 그대로다.
      자원 소유권 RO-53을 새로 두었다. 운영 `53a66d65`(9.0.17)와 견준 런타임 경로 변경은 App 51개(`src` 46개, 새
      시간 집 `cloudflare/pro-room-receipt-timing.ts`, bump의 버전 거울 4개)와 PRO 방 2개(`cloudflare/pro-room-worker.ts`와
      같은 시간 집), 나머지 네 Worker 0개라 target은 `all`이고 업데이트 창이 뜬다. 신규 의존성·D1·비밀·바인딩·Wrangler
      설정·계약 표지 변경은 없고, 영수증 모양도 그대로이며 만료만 짧아진다. 브랜치 `agent/pro-receipt-ttl`은 9.0.17
      배포 기록 `809c9466`(#507, 문서만)까지 main을 합쳤고(`d572aef1`, 보고서 QA 라운드 4), bump `faaa8735`(9.0.18 / v791,
      앱 빌드 791)가 마지막 런타임 커밋이며 문서 커밋 `77c4930a`, `eac2e014`, `bfd6f49d`만 뒤따른다. 테스트 먼저 근거
      (`53a66d65`에서 Worker 12개·클라이언트 9개 실패)와 로컬 QA 라운드 1~6(bump 뒤 라운드 5: 단위 16,249, Worker 3,237
      커버리지 포함, 핵심 커버리지 3,462, `build:checked` 전체, critical 65·PRO 30·후보 19 E2E, eager JS gzip +21 B)은
      보고서에 있다. 배포: head `bfd6f49d`의 PR #508이 squash `53a4f397`(2026-10-27 18:00 KST, 트리가 `bfd6f49d`와 같고
      부모는 `809c9466`)로 main에 들어갔다. PR CI 40476469429가 11/11 통과했고, 자동 코드 리뷰는 최종 head `bfd6f49d`에서
      지적 없이 끝났다(👍, 보안 리뷰는 돌지 않음, §1 검증 범위). 자동 게이트가 모두 통과해 바로 배포 원칙(2026-10-25)대로
      따로 묻지 않고 exact-main CI 40477540323 뒤
      [Release 40478660296](https://github.com/hiefny/MUSIXQUARE/actions/runs/40478660296)(target `all`, Developer API
      D1 false, `raise_app_build_floor` false, attempt 1)로 18:14 KST에 배포했다(§1). 여섯 Worker 모두 이 SHA의
      버전이다(PRO room `61e60919`, App `c7a0d90f`, 그리고 바뀐 경로가 0인 remote-share·signaling·Developer API
      facade·Developer API도 다시 배포됨). 배포 전 여섯 Worker(모두 9.0.17 `53a66d65`)는 checkpoint가 보존한다. smoke의
      503·502 재시도와 실패는 없었다. 신호 smoke와 Standard HTTPS smoke가 바닥 787 위에서 빌드 791 방장·게스트 입장을
      (`bridgeOpenMs` 방장 1,015ms·게스트 401ms), 계정 경계 smoke가 페이지 읽기 strict 787을 봤다. 배포 직전 floor
      `status`는 돌리지 않았고, 배포 뒤 공개 상태는 저장·유효 787, live App 791이다. 이 기록 PR은 §1을 덮어썼고, §4에 이
      릴리스의 되돌리기 경계를 더했으며, `release-history.md`에 한 행을 더했다. 순서(2026-10-27 같은 날 바뀜): 오너는
      이 열차를 UI 묶음 다음에 두었으나, 오너 부재 중 UI 묶음이 아직 다른 작업에서 구현 중이라 바로 배포 원칙에 따라
      이 열차를 먼저 냈다. UI 묶음(UI 감사와 힌트 문구 감사의 권고)은 이 기록 #509를 합쳐 2026-10-28 19:19 KST에 9.0.19 /
      v792(target `app`, Release 40670881163, 위 UI 묶음 항목)로 뒤따랐고, Phase 5.5(구버전 제거 열차 3과 PRO 스냅샷 v2)는
      9.0.20 뒤 오너 승인(2026-10-29)으로 시작했다(§1). 아래 '운영·보안'의 영수증 원장 한도 항목은 배포 뒤
      확인이 남아 열어 둔다(오너 결정과 후속은 그 항목에 있음). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA·되돌리기 보고서](../design/pro-receipt-retention-2026-10-27.md),
      [QA 라운드 5](../design/pro-receipt-retention-2026-10-27.md#qa-라운드-5릴리스-준비-bump-뒤),
      [QA 라운드 7](../design/pro-receipt-retention-2026-10-27.md#qa-라운드-7pr-ci-자동-리뷰-exact-main-ci-배포와-공개-확인).
- [ ] 9.0.18 배포 뒤 확인(게이트 아님, 2026-10-25 결정): 운영 방의 원장 상태는 바깥에서 읽을 수 없어 배포 뒤 첫 prune이
      9.0.17의 24시간 영수증을 자르는 모습은 보지 않았다(아래 '운영·보안' 항목). 실제 기기에서 멈춘 페이지가 보내는 늦은
      재생 둘째 시도(가짜 시계와 presence 유지로만 확인), 아주 작은 파일을 많이 올리는 일괄 업로드가 실제 Worker 원장을
      얼마나 쓰는지(보고서의 어림만 있음), 새 토스트 `pro.room_state_limit` 42개 언어의 원어민 검토, 운영 브라우저의
      업데이트 대화상자(9.0.14~9.0.17 탭의 '나중에' 있는 창), signaling 재배포(18:12 KST) 뒤 Standard 방의 재연결도
      확인하지 않았다. 운영 PRO Worker를 9.0.17로 실제로 되돌려 보지는 않았다(되돌리기는 `53a66d65` Worker 코드로 한 번만
      확인, §4). 9.0.18 런타임의 전체 직렬 E2E도 없다(§1 Full E2E).
      [확인하지 않은 것](../design/pro-receipt-retention-2026-10-27.md#확인하지-않은-것),
      [9.0.17 Worker 코드로 한 번 확인](../design/pro-receipt-retention-2026-10-27.md#9017-worker-코드로-한-번-확인).

### PRO 업로드 신뢰성(9.0.17/v790) 배포 뒤 확인: 업로드 완료의 R2 내부 복사, 재시도, 실패 안내와 권한 확인 중 안내

- [ ] 범위와 상태(오너 요청과 승인 2026-10-27, PR #503): 운영에서 대용량 업로드 완료 실패(171,657,316 B WAV가 App
      facade의 5초 응답 기한에서 502)와 용량 초과 파일의 일반 실패 안내를 재현한 뒤 고쳤다(보고서 QA 라운드 1). 브라우저
      업로드 완료는 R2 내부 CopyObject와 원본 ETag 핀·최종 HEAD 검증으로 Worker의 전체 파일 읽기·재전송을 없앤다. 복사가
      검증된 최종 객체를 남기지 못하면 9.0.16까지 쓰던 바인딩 복사로 대체하고(원본 변경이 확인되면 쓰지 않음), 시도마다
      `media_copy`·`media_copy_fallback` 진단을 남긴다(자원 소유권 RO-52). 이미 전송한 파일의 완료 재시도는 같은
      asset·key·본문을 재사용한다. 실패 목록은 실제로 생기는 코드마다 대화상자 문장으로 안내하고(용량 초과·빈 파일, 방의
      파일 수 한도, 방 영수증 원장이 가득 찬 경우 등), 재생목록 전환으로 끝난 업로드는 다시 시도 없이 올린 asset을 바로
      해제한다. Standard/PRO의 권한 확인 중 안내를 확정된 거절과 구분한다(보고서 QA 라운드 5·6·9). 복사는 8초, 완료
      facade는 10초, 나머지 제어는 5초다. 신규 의존성·비밀·바인딩·D1 이주·CORS 변경은 없고, 기존 asset에 선택적 원본
      ETag 핀, tombstone에 final 키를 더하며 기존 정리 소유권을 유지한다. Developer API는 기존 스트림 복사를 유지한다.
      브랜치는 5B 기록 `0228276e`(#506)까지 main을 합쳤고(`d88cbb3b`, 보고서 QA 라운드 7), 그 뒤 런타임 수정
      `79886708`(테스트)·`cd071fdd`(영수증 원장 안내, 확정 머리글 용어, 루마니아어 용어)와 다시 만든 bump
      `a233dd7b`(9.0.17 / v790, 앱 빌드 790)가 마지막 런타임 커밋이다(라운드 8의 bump `28178b15`는 최종 히스토리에
      없음). bump 뒤 최종 로컬 검사(보고서 QA 라운드 9): 단위 681 files / 16,222, Worker 67 files / 3,220, critical E2E
      65/65, `e2e/pro-upload-recovery.test.ts` 4/4, 후보 Playwright 19/19, 핵심 커버리지 3,452, 초기 JS 466,797 B(운영
      main `a930030a` 대비 +1,145 B). 배포: head `6064a195`의 PR #503이 squash `53a66d65`(2026-10-27 13:28 KST, 트리가
      `6064a195`와 같고 부모는 `0228276e`)로 main에 들어갔다. PR CI 40447427779가 11/11 통과했다. 자동 코드 리뷰는 처음
      런타임 `f2f25d90`에서만 결과가 있고(지적 없음, 👍), 그 뒤 head(최종 `6064a195` 포함)에는 결과가 없다(§1 검증
      범위). 오너가 2026-10-27에 이 PR의 병합·배포를 정식 절차대로 승인했으므로 따로 묻지 않고(자동 코드 리뷰는
      최종 head에 결과가 없고, 나머지 자동 게이트는 통과했다) exact-main CI 40449960573 뒤
      [Release 40450793853](https://github.com/hiefny/MUSIXQUARE/actions/runs/40450793853)(target `all`, Developer API
      D1 false, `raise_app_build_floor` false, attempt 1)로 13:42 KST에 배포했다(§1). 여섯 Worker 모두 이 SHA의
      버전이다(PRO room `30535561`, signaling `2ba5a053`, App `b851d58c`, 그리고 바뀐 경로가 0인 remote-share·Developer
      API facade·Developer API도 다시 배포됨). 배포 전 여섯 Worker(App은 9.0.16 / v789 `317f176f`)는 checkpoint가
      보존한다. smoke 503 실패는 없었다. 신호 smoke와 Standard HTTPS smoke가 바닥 787 위에서 빌드 790 방장·게스트
      입장을(`bridgeOpenMs` 방장 1,000ms·게스트 349ms), 계정 경계 smoke가 페이지 읽기 strict 787을 봤다. 배포 직전 floor
      `status`는 돌리지 않았고, 배포 뒤 공개 상태는 저장·유효 787, live App 790이다. 이 기록 PR은 §1을 덮어썼고, §4에 이
      릴리스의 되돌리기 경계를 더했으며, `release-history.md`에 한 행을 더했다. 순서(2026-10-27 같은 날 바뀜, 오너 지시는 UI 묶음이 먼저였으나 오너 부재 중 바로 배포 원칙에 따라 바꿈): UI
      묶음(UI 감사와 힌트 문구 감사의 권고)이 아직 구현 중이라 PRO 방 영수증 보관 시간을 줄이는 자기 열차(위 9.0.18 항목,
      아래 운영·보안의 영수증 원장 항목)가 이 기록 #507을 합쳐 2026-10-27 18:14 KST에 9.0.18 / v791(target `all`,
      Release 40478660296)로 먼저 나갔다. UI 묶음은 2026-10-28 19:19 KST에 9.0.19 / v792(target `app`, Release
      40670881163)로 뒤따랐고, Phase 5.5(구버전 제거 열차 3과 PRO 스냅샷 v2)는 9.0.20 뒤 오너 승인(2026-10-29)으로
      시작했다(§1). 로컬
      결과는 exact-main-SHA 후보를 대신하지 않았다.
      [변경·QA·복구 보고서](../design/pro-upload-reliability-2026-10-27.md),
      [QA 라운드 9](../design/pro-upload-reliability-2026-10-27.md#9-검토-지적-정리와-다시-만든-bumpa233dd7b7-9017--v790-2026-10-27),
      [QA 라운드 10](../design/pro-upload-reliability-2026-10-27.md#10-pr-ci-자동-리뷰-exact-main-ci-배포와-공개-확인-2026-10-27).
- [ ] 9.0.17 배포 뒤 오너 확인(게이트 아님, 2026-10-25 결정): 실제 수정본으로 운영 업로드를 하지 않았다. (1) 운영 PRO
      방에서 대용량 파일 업로드(2026-10-27 06:10 KST에 실패한 171 MB WAV와 같은 크기, 파일 한도 200 MiB 안)가 확정
      단계에서 facade 시간 초과 없이 끝나 재생목록에 한 행으로 들어가는지, 한도를 넘는 파일이 대화상자에서 파일 크기
      이유로 안내되고 다시 시도가 없는지 본다. (2) 그 업로드가 남긴 첫 실제 `media_copy` 기록(대체 경로가 돌았다면
      `media_copy_fallback`도)을 읽는다. 읽는 곳: Cloudflare 대시보드의 `musixquare-pro-room` Worker 로그(Observability,
      이 Worker는 `head_sampling_rate` 1)에서 `diagnostic = pro_room`과 `event`로 찾고, 이유·상태 코드·경과 ms·MiB 크기
      구간을 본다. 로컬 wrangler 토큰은 `workers_tail` 권한뿐이라 지난 로그는 대시보드에서 본다. 복사 성공(`ok`)은
      창마다 첫 상세 하나만 남고 나머지는 분 요약 집계에 세어진다. 서명한 CopyObject 요청은 이 배포 전 실제 R2에서
      실행된 적이 없으므로, 첫 기록이 서명 요청과 결과 파서의 운영 근거다. 대체 경로를 없앨지는 운영 `media_copy`
      기록으로 복사가 믿을 만하다고 본 뒤의 오너 결정이다. 새 번역과 바꾼 번역(42개 언어)의 사람 검수, 운영 브라우저의
      업데이트 대화상자, signaling 재배포 뒤 Standard 방의 재연결도 확인하지 않았다.
      [PRO 진단 계약과 읽는 법](../design/pro-admission-repair-2026-10-13.md#진단-계약),
      [대시보드 조회 제약](../design/standard-signaling-bridge-diagnostics-2026-10-20.md#다음-실패를-읽는-법),
      [복사 진단](../design/pro-upload-reliability-2026-10-27.md#복사-안전장치-바인딩-대체-경로와-복사-진단),
      [보고서의 한계](../design/pro-upload-reliability-2026-10-27.md#limits-and-deferred-live-confirmation).

### 구조 개선 Phase 5 5B(9.0.16/v789) 배포 뒤 확인: 시스템 오디오 수신 슬롯의 틈 고치기와 시스템 오디오 옛 버전 항목

- [ ] 5B 범위와 상태(오너 결정 2026-10-25 약 04:00 KST의 P5-D5 A와 P5-D11 B, 답이 없는 P5-D10은 기본값 A, P5-D12와
      P5-D13은 기본값 A. 옛 버전 정책 약 16:40 KST, 열차 2와 병렬 2026-10-26 약 14:10 KST): 앱 업데이트 두 번(P5-D3 A)
      가운데 둘째인 동작 열차다. 5A가 만든 수신 슬롯(registry RO-04)에서 C4-0이 오늘 동작으로 고정한 틈을 라벨 붙인
      묶음 여섯으로 고쳤다. 5B-G1 붙이기 울타리(틈 2, 3), 5B-G2 PRO force-stop과 후속 주인 정리(4, 5), 5B-G3 일반방
      SFU 재발행(1, 바로 `receive_failed`로 끝내지 않고 슬롯의 30초 마감으로 넘김), 5B-G4 공유자 자신의 claim(6), 5B-G5
      중첩 end의 복원점(7), 5B-G6 슬롯이 듣는 경로 닫힘(11은 end, 12는 interrupt)이다. 5B-C4-13은 숨김 중 공유 끝 뒤
      복귀 수리를 한 번만 arm한다(틈 10, F3 단위 재현이 실패 테스트, RO-21 owner-in-place, RO-41 삭제). 같은 파일의 옛
      버전 항목(5B-OV1 OV-A04와 코디네이터 잔재, 5B-OV2 OV-B05와 OV-B06, 5B-OV3 OV-A08의 시스템 오디오 부분)과 죽은 채널
      인자(SA-9)를 지웠다. 틈 8, 9, 13, 14와 SA-2는 그대로이고 SA-8은 범위 밖이다. 수신 패리티는 바꾸지 않고 RO-04에
      표로 적었다. 브랜치 `agent/phase5-5b`(`4d7650c0`에서 시작, origin/main `cb159851`을 `2fc81c70`으로, 그 뒤 main에
      머지된 릴리스 A `5dd7cc1f`를 `0d59df41`로, 릴리스 A 배포 뒤 그 기록 `1ff7fdf2`(#504, 문서만)를 `08509f84`로 합침.
      글자 충돌은 `docs/README.md`와 이 절뿐이고, room-authority 경계 테스트의 기준치는 두 갈래가 따로 내린 읽기를
      합쳐 80으로 내림. 기록 합침 뒤 가드 기준값은 그대로): 증분마다 테스트 먼저와 코드 한 쌍(5B-G1 `1f8c7a66` →
      `e74e10da`, 5B-G2 `09a5743f` → `bf80584d`와 리뷰 `b0234155`, 5B-G3 `0e451e80` → `a2894382`, 5B-G4 `c29dc8ec` →
      `8a2c7164`와 리뷰 `98c4b040`, 5B-G5 `fefac7a7` → `b4b724b9`, 5B-G6 `9336aeb2` → `95b04ea3`와 리뷰 `99b335b6`,
      5B-C4-13 `29e5fb72` → `c852c465`, 5B-OV1 `3fd45d5b` → `7293697f`, 5B-OV2 `43b21ea1` → `04f07124`, 5B-OV3 `1ab5f0b8` →
      `fddbda0a`, 중립 `c0b86b62`). 테스트 먼저 행은 부모 코드에서 실패했고(G1 13, G2 8, G3 3, G4 7, G5 2, G6 3, C4-13 1,
      OV2 18, OV3 2), 열차 끝에 기준과 모든 코드 커밋에서 시스템 오디오 묶음 26 files를 다시 돌렸다(744에서 800 tests까지,
      실패 없음). 릴리스 A 합침 뒤 로컬 검증(`0d59df41`): 단위 680 files / 16,108, Worker 67 files / 3,182, 핵심 커버리지
      87 files / 3,444, typecheck(전체)·`check:workers`·lint·format, 가드(resource-ownership 47 records / 442 files와 수신
      슬롯 쓰기 3·3·3·1, dead-exports 20/20·76/76, bus-pairing 202/202, import-graph, lifecycle-writes,
      room-authority-boundaries 직접 읽기 80, transport-health), `build:checked` 전체, SW 앱 셸 96 자산, critical E2E
      61/61, `e2e/system-audio-controls.test.ts` 5/5(G1과 G3 커밋에서도 5/5), 초기 JS 465,651 B(main `5dd7cc1f` 465,767 B
      대비 -116 B) PASS. 첫 합침 `2fc81c70`에서도 같은 묶음이 PASS였다(보고서 QA 라운드 5). `guard:sw-cache-version`은
      합침 커밋을 bump로 읽어 PASS로 나오지만 bump는 여전히 필요하다(보고서 QA 라운드 5의 관찰). 릴리스 A의 배포
      (2026-10-27 06:20 KST)와 기록 PR #504 뒤 main을 다시 합쳤다(QA 라운드 7). 마지막 런타임 커밋은 bump `198b8cf8`
      (9.0.16 / v789, 앱 빌드 789, 올리기 직전 fetch한 origin/main `1ff7fdf2`는 9.0.15 / v788)이고 그 뒤는 문서뿐이다.
      bump 뒤 최종 검사(`198b8cf8`, QA 라운드 8): `guard:release-identity` 9.0.16·v789, `guard:sw-cache-version` PASS(실제
      bump를 읽음), typecheck(전체)·`typecheck:tests`·`check:workers`·lint·format, 단위 680 files / 16,108, Worker 67 files /
      3,182, `build:checked` 전체(SW 앱 셸 96 자산), 가드(room-authority 직접 읽기 80·구독 22·쓰기 13, resource-ownership
      47 records / 442 files와 슬롯 쓰기 3·3·3·1, dead-exports 20/76, bus-pairing 202/202, import-graph, lifecycle-writes,
      navigation-sinks), critical E2E 61/61, 핵심 커버리지 87 files / 3,444, 후보 Playwright 19/19, `e2e/system-audio-controls.test.ts`
      5/5, 초기 JS 465,652 B(운영 main `5dd7cc1f` 465,767 B 대비 −115 B, 유지 상한까지 25,916 B) PASS. 운영 `5dd7cc1f`와
      견준 런타임 경로 변경은 App 17개, 다른 다섯 Worker 0개라 target `app`이다. 배포: head `e9dc1ed3`의 PR #505가 squash
      `a930030a`(2026-10-27 10:06 KST, 트리가 `e9dc1ed3`와 같고 부모는 `1ff7fdf2`)로 main에 들어갔다. PR CI 40429668105가
      11/11 통과했고, Codex는 `e9dc1ed3`에서 지적 없이 끝냈다(👍, §1 검증 범위). 리뷰는 증분마다 둘, 열차 끝 셋, 릴리스
      준비 둘이 모두 승인했다(PR #505 설명). 5B 리뷰의 낮음 지적 하나(`system-audio-sfu.ts`의 주석이 게스트의 SFU 능력
      표지를 읽는 방장을 9.0.13까지로 적지만 9.0.14와 9.0.15 방장도 읽음)는 코드 주석이라 이 기록 PR(문서만)에서 고치지
      않았고, UI 묶음 `31766f7c`(주석만)에서 고쳐 2026-10-28 19:19 KST에 9.0.19 / v792(Release 40670881163)로 나갔다.
      오너 결정대로 자동 게이트가 통과해 따로 묻지 않고 exact-main CI 40430571006 뒤
      [Release 40431540366](https://github.com/hiefny/MUSIXQUARE/actions/runs/40431540366)(target `app`, Developer API D1 false,
      `raise_app_build_floor` false, attempt 1)로 10:18 KST에 배포했다(§1). App만 이 SHA의 버전(`317f176f`)이고, 다른 다섯
      Worker는 릴리스 W의 `a3893f04` 버전 그대로이며 부분 릴리스 판정과 App 배포 직전 다시 확인이 모두 compatible이었다. 배포
      전 App(9.0.15 / v788, `389fef92`)은 checkpoint가 보존한다. smoke 503 실패는 없었다. 배포 직전 floor `status`는 돌리지
      않았고, 릴리스 안의 계정 경계 smoke가 페이지 읽기 strict 787을, Standard HTTPS smoke가 빌드 789 방장·게스트 입장을
      봤으며, 배포 뒤 공개 상태는 저장·유효 787, live App 789다. 이 기록 PR은 §1을 덮어썼고, §4에 이 릴리스의 되돌리기
      경계(바닥 787에 기대는 옛 버전 항목 포함)를 더했으며, `release-history.md`에 한 행을 더했다. 순서(오너 지시
      2026-10-27): PR #503(PRO 업로드 신뢰성)이 이 기록 #506을 합쳐 2026-10-27 13:42 KST에 9.0.17 / v790(target `all`,
      Release 40450793853)으로 나갔다(위 9.0.17 항목). 그다음은 같은 날 바뀐 순서대로 PRO 방 영수증 보관 시간 줄이기
      열차(위 9.0.18 항목)가 2026-10-27 18:14 KST에 9.0.18 / v791(Release 40478660296)로 나갔고, UI 묶음(UI 감사와 힌트
      문구 감사의 권고)이 2026-10-28 19:19 KST에 9.0.19 / v792(Release 40670881163)로 뒤따랐으며, Phase 5.5(구버전 제거
      열차 3과 PRO 스냅샷 v2)는 9.0.20 뒤 오너 승인(2026-10-29)으로 시작했다(§1). 열차 3(보내는 쪽)의 바닥은 릴리스 A와
      5B 보고서의 규칙 max(릴리스 A 빌드 788, 5B 빌드 789), 곧 789다(두 빌드 모두 배포됨). 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [5B 보고서](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md),
      [QA 라운드 6](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#6-릴리스-a-합침-뒤-다시-돌리기-0d59df41-2026-10-27),
      [QA 라운드 7](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#7-릴리스-a-기록-합침-08509f84-2026-10-27),
      [QA 라운드 8](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#8-bump-뒤-최종-검사-198b8cf8-9016--v789-2026-10-27),
      [QA 라운드 9](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#9-pr-ci-codex-exact-main-ci-배포와-공개-확인-2026-10-27).
- [ ] 5B 호환(AGENTS.md: 호환이 바뀜): 시스템 오디오 계약 표지 `single-stereo-v3+heartbeat-state-v1`, D1, 비밀,
      바인딩은 그대로다. 보내는 프레임 변화는 OV-B06 하나다. 이 빌드의 방장은 직접 경로가 실패한 원격 피어에 READY
      `{ audience: 'remote', handoffFromDirect: true }`를 보낸다(전에는 `'all'`). 9.0.12~9.0.15 게스트가 'direct'와
      'unselected' 두 경로에서 받는다. OV-B05: 방장은 `SYSTEM_AUDIO_SFU_CAPABILITY`를 처리하지 않고(검사 뒤 버림) 모든
      LAN 피어를 SFU 가능으로 본다. 9.0.14와 9.0.15 방장이 읽으므로 게스트는 9.0.21까지 표지를 계속 보냈고, 바닥 789
      뒤의 구버전 제거 열차 3(9.0.22)부터 보내지 않는다(OV-F06 나머지). OV-A08: 이 빌드의 수신기는
      `surface` 없는 START와 `audience` 없는 SFU_READY를 거절한다(9.0.12~9.0.15의 보내는 쪽은 모두 둘 다 넣고, 모르는
      짧은 surface는 계속 'display'로 읽음). OV-A04: PRO 시스템 오디오 컨트롤러의 인증 없는 피어 fan-out 수신 경로를
      지웠다(8.3.72부터 운영 호출자 없음). G1~G6, C4-13, SA-9, 코디네이터 잔재는 프레임을 바꾸지 않는다(G6은 로컬 전송
      콜백 하나). 이 빌드가 보내는 모든 프레임은 9.0.12~9.0.15 정확한 키 수신기가 받는다. 최소 빌드 787 아래는 새 입장과
      재접속에서 거절되므로 운영의 혼합은 9.0.14, 9.0.15, 5B(9.0.16, 2026-10-27 10:18 KST부터)와 5B를 담은 9.0.17(13:42 KST부터), 9.0.18(18:14 KST부터)과 9.0.19(2026-10-28 19:19 KST부터) 사이다. 옛 버전 항목이 floor 아래
      클라이언트에서 가져가는 것(8.4.37 이하 LAN 게스트의 직접 실패 뒤 STOP 대신 30초 뒤 `receive_failed`, 8.4.38~8.4.39
      원격 게스트의 늦은 직접 통화 울타리, 8.4.29 전 방장이 floor 전에 연 방의 START 거절)은 보고서의
      [호환과 혼합 버전](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#호환과-혼합-버전)에 있다.
- [ ] 5B 배포 뒤 실기기 확인(게이트 아님, 2026-10-25 결정): 5B 코드로 실제 기기를 돌리지 않았다. 기기 기대값은 결과보다
      먼저 보고서에 고정했고, 그 통과와 퇴행 기준은 메인 세션이 결과와 견줄 때만 쓴다. 오너는 5A 보고서의 기기 시트만
      보고 돌린다(블라인드). 바뀜이 예상되는 단계는 5P-5(C4-13)와 PRO LAN-direct 청취자의 공유 중지(5B-G6 틈 11)이고,
      선택 확인 둘은 PRO SFU 공유가 두 시간 제한에 닿을 때(5B-G6 틈 12)와 PRO 데스크톱 공유자의 SFU 발행자 복구(5B-G4)다.
      그 밖의 Set 5S·5P 단계는 바뀜 예상이 없고, 그 단계의 퇴행은 5B 퇴행 후보다. 아래 5A 항목의 기기 세션 없이 5B가
      배포됐으므로(2026-10-27 10:18 KST) 첫 세션은 5B 뒤이고, 5P-5 값은 고친 뒤 근거로만 적는다. 혼합 버전 기기 행은 하지 않는다(P5-D9 C).
      [기기 기대값](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#기기-기대값-결과보다-먼저-고정),
      [실기기로 확인하지 않은 것](../design/phase5-5b-receive-slot-behaviour-2026-10-26.md#실기기로-확인하지-않은-것).

### 구버전 호환 코드 제거 열차 2 릴리스 A(9.0.15/v788) 배포 뒤 확인: 바닥 787 아래만 섬기던 앱 쪽 호환 코드

- [ ] 범위와 상태(오너 정책 2026-10-25 약 16:40 KST, 바닥 결정 약 18:30 KST, 작은 통신 필드 2026-10-26 약 00:10 KST, 5B와 병렬 약 14:10 KST): 최소 앱
      빌드 787(2026-10-26 16:15 KST부터 켜짐) 뒤에야 지울 수 있는 앱 쪽 호환 코드. 브랜치 `agent/old-version-removal-2a`(origin/main `dd9c9d4d`에서
      시작, 릴리스 W 배포 뒤의 origin/main `a3893f04`(#499, #500)를 합침 `bbc4d9bd`에서 받음)의 앱 증분 여섯마다 테스트 먼저, 코드, 기록 커밋이 있고, 마지막 런타임
      커밋은 bump `8407046a`(9.0.15 / v788, 앱 빌드 788, 올리기 직전 fetch한 origin/main `a3893f04`는 9.0.14 / v787)다. A-1 C5-12 Inc
      3(`23690c92`, 복구 뒤 미리받기가 방장의 경로 재판정 없이 같은 짝의 본 레인에 물러나고 경로 허락 기계를 지움, 기기 근거 세 줄은 바이트가 같음), A-2(`e1d4a25a`, bulk
      수신확인과 제어 격리가 상대 hello를 기다리고 1초 대체를 지움, `restart-capable` 광고를 보내지 않음), A-3(`59cdda6d`, 신호 클라이언트가 Worker peer-open 표지와
      첫 SDP 재시작 표지를 읽지 않음, 재개 확인 ping의 `guestTime` 삭제, 원격 공유 확인서는 'required'만), A-4(`18fd2d85`, DEMO_PLAY `hostPlayAt`과
      `FILE_R2_CAPABILITY` 보내기 중단으로 일반방 메시지 종류 103 → 102, SESSION_FULL `message`와 OPERATOR_TOAST `text`를 선택으로 받음, 열차 1이 남긴
      받기 허용 정리), A-5(`ac04a57c`, PRO 클라이언트의 9.0.4 표지 아래 PRO Worker용 재시도·대체와 부르는 곳 없는 PRO API, 문구 키 다섯 삭제), A-6(`789848bc`,
      SW 활성화의 옛 runtime 캐시 청소와 루트 영문 매니페스트, 고아 문구 키 셋, 개발 프록시의 playlist-entry 경로 삭제, 업데이트 재로드 대체 갈래와 쿨다운 상한은 말만). 잃는 것:
      운영의 787 이상 클라이언트는 없다. 787 아래 상대는 유효 바닥이 0인 창에서만 미리받기 뒤 '파일 요청 중' 멈춤, 8.11.22 이하와의 bulk 멈춤, 8.11.25~9.0.12와의 보조 경로 끊김
      때 닫힘, 9.0.12 이하 데모 게스트의 데모 시작 실패, 9.0.12 이하 방장의 아홉째 로컬 게스트 REMOTE_FILE_UNAVAILABLE을 겪는다(오너 정책이 수용). 릴리스 W는
      2026-10-27 03:34 KST에 배포됐고([Release 40378059253](https://github.com/hiefny/MUSIXQUARE/actions/runs/40378059253),
      target `all`, `a3893f04`) W 직후 같은 값 `set`
      [40379025557](https://github.com/hiefny/MUSIXQUARE/actions/runs/40379025557)이 통과했다(stored 787, effective 787, live
      App 787, client read 787). 로컬 검증: 테스트 먼저(여섯 테스트 커밋이 부모 코드에서 의도한 행만 FAIL), 증분마다 typecheck(테스트
      포함)·`check:workers`·lint·format·가드 묶음(room-authority 직접 읽기 82 → 81로 내림)과 단위, 열차 끝 레인 검사(`d184518c`)의 C5-0 랩
      `--repeat-each=2` 19/20(보조 경로 행의 한 반복이 회복 뒤 보조 채널 첫 데이터를 기다리다 일시정지 3초 창을 넘김, 앱 오류·유실 없음, 열차 1과 같은 랩 시간 여유 문제로 판독, 그
      행만 다시 이 갈래 4/4와 main `dd9c9d4d` 4/4), 합친 트리(`bbc4d9bd`)의 typecheck·단위·가드 다시 검사(기준치 변화 없음). bump 뒤 최종 검사(`8407046a`,
      2026-10-27): `guard:release-identity`(9.0.15, v788)·`guard:sw-cache-version` PASS, typecheck(테스트
      포함)·`check:workers`·lint·format, 단위 680 files / 16,052, Worker 67 files / 3,182, `build:checked` 전체 PASS(SW 앱 셸 96
      자산), 가드 묶음(room-authority 직접 읽기 81·구독 22·쓰기 13, resource-ownership 48 records / 442 files, dead-exports 20/76,
      bus-pairing 202/202), critical E2E 61/61, 핵심 커버리지 87 files / 3,403, 후보 Playwright 19/19, PRO Playwright 26/26, C5-0
      랩 `--repeat-each=2` 20/20(보조 경로 행 2/2, 회복 뒤 보조 채널 첫 수신 0.5~2.5초), 초기 JS 465,767 B(운영 main `a3893f04` 466,874 B 대비
      −1,107 B, 유지 상한까지 25,801 B). 운영 `a3893f04`와 견준 런타임 경로 변경은 App 79개, 다른 다섯 Worker 0개라 target `app`이다. 릴리스 W 기록 #501(`cb159851`, 문서만)은 bump 뒤 합침 `f5663ffe`에서 받았다. 배포: head `5b045bfc`의 PR #502가 squash
      `5dd7cc1f`(2026-10-27 06:09 KST, 트리가 `5b045bfc`와 같음)로 main에 들어갔다. PR CI 40400583218이 11/11 통과했고, Codex는
      `5b045bfc`에서 지적 없이 끝냈다(👍, 보고서 QA 라운드 7). 리뷰는 증분마다 둘, 열차 끝 둘, 릴리스 준비 둘이 모두 승인했고(PR #502
      설명), 릴리스 준비 리뷰의 낮음 지적 하나(보고서 '배포 대상' 문단의 bump 거울)는 기록 PR #504에서 고쳤다. 오너 결정대로 자동
      게이트가 통과해 따로 묻지 않고 exact-main CI 40401928388 뒤
      [Release 40403240275](https://github.com/hiefny/MUSIXQUARE/actions/runs/40403240275)(target `app`, Developer API D1 false,
      `raise_app_build_floor` false, attempt 1)로 06:20 KST에 배포했다. App 버전, smoke, 공개 확인은
      [릴리스 이력](../release-history.md)의 2026-10-27 06:20 행과 보고서 QA 라운드 7에 있다(§1은 그 뒤 2026-10-27 5B, 9.0.17, 9.0.18과 2026-10-28 9.0.19, PRO 영수증 후속 열차 A(PRO 방 Worker만)로 덮어썼다).
      배포 때 App만 이 SHA의 버전(`389fef92`)이었고, 다른 다섯 Worker는
      릴리스 W의 `a3893f04` 버전 그대로이며 부분 릴리스 판정과 App 배포 직전 다시 확인이 모두 compatible이었다. 배포 전 App(9.0.14 /
      v787, `c1538002`)은 checkpoint가 보존한다. smoke 503 실패는 없었다. 배포 직전 floor `status`는 돌리지 않았고, 릴리스 안의 계정
      경계 smoke가 페이지 읽기 strict 787을, Standard HTTPS smoke가 빌드 788 방장·게스트 입장을 봤으며, 배포 뒤 공개 상태는 저장·유효
      787, live App 788이었다. 기록 PR #504는 §1을 덮어썼고('의존성·호환'에는 4B C5-12의 9.0.4~9.0.8 게스트 남은 위험 문장을 두지
      않았다, 그 게스트는 바닥 아래), §4에 이 릴리스의 되돌리기 경계를 더했으며, `release-history.md`에 한 행을 더했다. 순서: 이
      릴리스는 릴리스 W 다음으로 나갔다. 5B는 기록 PR #504 뒤 origin/main을 합치고 가드 기준값을 다시 재고 bump 뒤 최종 검사를
      돈 다음 2026-10-27 10:18 KST에 9.0.16 / v789로 배포됐다(위 5B 항목, Release 40431540366). 열차 3(보내는 쪽)의 바닥은
      max(릴리스 A 빌드 788, 5B 빌드 789), 곧 789다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [보고서](../design/old-version-removal-2a-app-2026-10-26.md),
      [QA 라운드 7](../design/old-version-removal-2a-app-2026-10-26.md#7-pr-ci-codex-exact-main-ci-배포와-공개-확인-2026-10-27).
- [ ] 배포 뒤 실기기 확인(게이트 아님, 2026-10-25 약 01:50 KST 결정): 와이파이에서 LTE로 바꾸는 중 미리받기(A-1,
      `?mxqrLog=info`, 본 레인이 이미 그 짝을 잡은 경우 방장 줄은 `Resuming` 없이 `Paused`와 `Yielding`만), 강제 업데이트
      창의 적용 뒤 방장의 제자리 재로드가 창 없이 끝나는지(A-6). 9.0.14 기기와의 혼합 방 두 방향(로컬 파일 재생과
      미리받기, 데모 시작, 방 가득 참, 관리자 알림, 보조 경로 재시작)은 Phase 5.5 F1(최소 앱 빌드 789, 2026-10-29)이
      9.0.14의 새 입장과 재접속을 거절하므로 닫았다(§2 최근 해결 근거).
      [확인하지 않은 것](../design/old-version-removal-2a-app-2026-10-26.md#확인하지-않은-것),
      [R1 보고서 QA 라운드 6(F1)](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#6-운영-전제-p2-smoke-f1-f1-신호-입장-smoke-2026-10-29).

### 구버전 호환 코드 제거 열차 2 릴리스 W(Worker만, 9.0.14/v787 그대로) 배포 뒤 확인: 최소 빌드 787 아래 앱의 요청 모양을 Worker에서 정리

- [ ] 범위와 상태(오너 정책 2026-10-25 약 16:40 KST·약 18:30 KST, 작은 통신 필드 2026-10-26 약 00:10 KST, 열차 2와
      5B 병렬 2026-10-26 약 14:10 KST): 최소 앱 빌드 787(2026-10-26 16:15 KST, App Build Floor `set` 40284593490)이 켜져
      787 아래 앱은 새 입장과 재접속에서 거절된다. 이 릴리스는 그 아래 앱만 보내던 요청 모양을 Worker 넷에서 지웠다. 브랜치
      `agent/old-version-removal-2w`(origin/main `dd9c9d4d`에서 시작): W-1 Remote Share(OV-W04) `a121040c` → `cc83cfa7`,
      W-2 PRO(OV-W01, OV-F07 PRO 쪽, presence/close 세 필드 선택 받기) `6b03ed43` → `6812c8b1`(리뷰 반영 `074c0f70`,
      `4e86ab7d`, `f9c4f804`), W-3 Signaling(OV-W03, smoke·floor 도구의 옛 Signaling Worker 재시도 갈래) `430da8c6` →
      `6f5b4aea`(리뷰 반영 `4b0a8e14`, `9754402a` → `7a683476`), W-4 App Worker(OV-W02의 SK-12·13·15·16, OV-F07 facade,
      지표 이름표) `e2cb7dd9` → `110ac9dd`, 열차 끝 리뷰 반영 `d5385500` → `a0b858fc`(PIN이 든 만료 대기 이전 레코드를
      남기고 PIN만 버림), `b3f9c69d`(9.0.14 App Worker와의 혼합 버전 saga 행). 바뀐 것: Remote Share는 v3 세션 본문만
      받고 `optional` 확인서 모드는 무효 설정(503)이다. PRO는 opt-in 머리글 없이도 `passwordRequired`와 `playlistSlots`를
      싣고, 임시 PIN 활성화, `{pin}` 입장, 이전 PREPARE의 `newPin`, 참가자 id 내보내기, 제어 버전 ticket 본문을 400으로,
      `/effects`, 명령 ACK, `DELETE /sessions/current`를 404로 답하며, presence/close의 `baseRevision`,
      `currentQueueItemId`, `playback`을 선택으로 받는다(있으면 검사, fingerprint 바이트 그대로). 기록이 모두 만료된 저장
      이주 셋을 지웠고, 9.0.4 전 PRO가 쓴 PIN이 든 대기 이전 레코드는 남기며 그 PIN만 읽지 않고 지운다(만료된 대기
      레코드는 지우는 곳이 없어 새 PREPARE나 commit 전까지 이전 소유자 연결을 들고 있다). Signaling은 `host-auth`에
      `desiredRoomPassword`와 `pinMutationId`, room-password-set에 `pinMutationId`를 요구하고 `legacy-<uuid>` PIN 울타리를
      지웠다. App Worker는 `/api/youtube-playlist-entry`를 내리고(404), 세 필드 관리자 공지 본문과 `newPin` 이전 본문을
      400으로 거절하며, `{pin}` 입장에도 5초 기한을 두고, 이전 commit에 opt-in 머리글을 넘기지 않는다. 9.0.14 이상 App의
      요청과 답은 그대로다. release smoke와 floor 도구는 같은 증분에서 고쳤다(PRO 카나리아와 floor PRO 증명이 opt-in
      머리글을 보내고 `000001`의 일관된 쌍을 받음, 모든 `host-auth`가 PIN 두 필드를 실음, 첫 프레임 무효는 두 원인을 적고
      재시도 없이 즉시 실패. 신호 smoke 출력에서 `appBuild.hostAuthShape`가 빠져 hotfix 절차의 첫 바닥 증명 문장을 고침).
      SemVer와 SW 캐시는 그대로라(`guard:release-identity` 9.0.14·v787, `guard:sw-cache-version` PASS) 업데이트 창이 없다.
      운영 `dd9c9d4d`와 견준 런타임 경로 변경은 remote-share 1, signaling 3, PRO room 2, App 3(`app-worker.ts`와 App
      경로에도 든 신호 파일 둘), Developer API facade·API 0이라 target `all`이다. 계약 표지, D1, 비밀, 바인딩 변경은 없다.
      로컬 검증(보고서 QA 라운드 1~4): 테스트 먼저(테스트 커밋 다섯이 부모 코드에서 새 행만 FAIL, W-2는 `074c0f70`
      고정값 정정을 얹어. 고정값 커밋 둘은 부모에서도 PASS), 열차 끝 레인 `110ac9dd`(단위 680 files / 16,065, Worker 67
      files / 3,176, smoke·floor 묶음 22 files / 585, `build:checked` 전체와 초기 JS 변화 0, 가드와 커버리지, critical
      E2E 61/61, `e2e/youtube.test.ts` 9/9, Worker 번들 dry-run), 열차 끝 리뷰(`4f6be4c8`, safety·quality-docs 렌즈) 반영
      뒤 `a0b858fc` 런타임(새 두 행이 `4f6be4c8` 코드에서 FAIL, 단위 680 files / 16,069, Worker 67 files / 3,180, 혼합
      버전 saga 14/14). 가드 기준치와 registry 기록 수는 바뀌지 않았다(RO-07·RO-09 문장만). 배포: origin/main
      `9e02d2df`(#499, 문서만)를 합친 head `d43ebea7`의 PR #500이 squash `a3893f04`(2026-10-27 03:21 KST, 트리가
      `d43ebea7`와 같음)로 main에 들어갔다. PR을 연 03:09 KST에 `pull_request` CI가 시작되지 않아 03:11 KST에 닫았다 다시
      열었고, 먼저 생긴 실행 40375556361은 동시성 그룹에 취소됐으며 40375563912가 11/11 통과했다. Codex는 `d43ebea7`에서
      completed, 리뷰 댓글 없음이었다(지적 값 null, 보고서 QA 라운드 5). 오너 결정대로 자동 게이트가 통과해 따로 묻지 않고 exact-main CI
      40377031462 뒤 [Release 40378059253](https://github.com/hiefny/MUSIXQUARE/actions/runs/40378059253)(target `all`,
      Developer API D1 false, `raise_app_build_floor` false, attempt 1)로 03:34 KST에 배포했다. 여섯 Worker의 버전, smoke, 공개
      확인은 [릴리스 이력](../release-history.md)의 2026-10-27 03:34 행과 보고서 QA 라운드 5에 있다(§1은 그 뒤 2026-10-27 릴리스 A, 5B,
      9.0.17, 9.0.18과 2026-10-28 9.0.19, PRO 영수증 후속 열차 A(PRO 방 Worker만)로 덮어썼다. 다섯 Worker는 9.0.17의 `all` 릴리스(13:42 KST)가 여섯 Worker를 모두 다시 배포할 때까지 이 릴리스의
      버전이었다). 배포 때 여섯 Worker 모두 이
      SHA의 버전이었고, 배포 전 기준은 여섯 모두 9.0.14 `dd9c9d4d`였으며 checkpoint가 그대로 보존한다. smoke 503 실패는
      없었다. 배포 직전 floor `status`는 돌리지 않았고, 릴리스 안의 신호 smoke와 계정 경계 smoke가 바닥 787을 읽었다. 신호
      smoke는 바닥 787이 켜진 운영에서 빌드 787 방장·게스트 입장과 빌드 없는 방장의 정확한 거절을 처음 봤다(아래 강제
      업데이트 항목). 같은 값 `set`(W-verify, 40379025557)은 통과했다(최근 해결 근거). 이 릴리스의 되돌리기 경계는 §4에
      더했고, §4 'PRO 공개방 입장 보호' 문단의 presence-close 영수증 문장을 W-2 뒤 동작으로 고쳤다. 순서: 이 릴리스는
      App 릴리스 A보다 먼저 나갔다. 릴리스 A는 이 기록 PR(#501) 뒤 origin/main을 합쳐 2026-10-27 06:20 KST에 9.0.15 / v788로
      배포됐다(위 항목, Release 40403240275). 5B는 릴리스 A 기록 PR(#504) 뒤 origin/main을 합쳐 2026-10-27 10:18 KST에
      9.0.16 / v789로 배포됐다(위 5B 항목, Release 40431540366). 9.0.17(target `all`)은 5B 기록 뒤 2026-10-27 13:42 KST에
      배포됐다(위 9.0.17 항목, Release 40450793853). 9.0.18(target `all`)은 9.0.17 기록 뒤 18:14 KST에 배포됐다(위 9.0.18
      항목, Release 40478660296). 9.0.19(target `app`)는 9.0.18 기록 뒤 2026-10-28 19:19 KST에 배포됐다(위 UI 묶음 항목,
      Release 40670881163). PRO 영수증 후속 열차 A(target `pro-room`, App 9.0.19 그대로)는 9.0.19 기록 뒤 2026-10-28
      22:03 KST에 배포됐다(위 열차 A 항목, Release 40692809244). 9.0.20(target `all`)은 열차 A 기록 뒤 2026-10-29 05:52
      KST에 배포됐다(맨 위 항목, Release 40766362722, 같은 SHA의 앞선 두 실행은 signaling smoke 실패 뒤 자동 복구). W가
      배포돼 App 열차를
      부분 릴리스 게이트에서 막던 조건은 풀렸다. 로컬 결과는 exact-main-SHA 후보를 대신하지 않았다.
      [릴리스 W 보고서](../design/old-version-removal-2w-workers-2026-10-26.md),
      [QA 라운드 5](../design/old-version-removal-2w-workers-2026-10-26.md#5-pr-ci-codex-exact-main-ci-배포와-w-verify-2026-10-27).
- [ ] 배포 뒤 확인(게이트 아님): 운영에서 일반방 방장 암호 설정과 '모두 재입장'이 그대로인지, PRO 탭을 닫으면 참가자
      목록에서 바로 빠지는지(presence/close) 본다. PRO 소유권 이전 링크 확인은 아래 Phase 2 9.0.4 묶음의 소유권 이전 항목에 적힌
      오너 결정대로 다음 실제 이전 때 한다. [확인하지 않은 것](../design/old-version-removal-2w-workers-2026-10-26.md#확인하지-않은-것).

### 강제 업데이트 열차(9.0.14/v787) 배포 뒤 확인: 최소 앱 빌드와 C5-12 Inc 1

- [ ] 범위와 상태(오너 정책 2026-10-25 약 16:40 KST, 결정 약 18:30 KST의 Q1~Q4, 약 22:00 KST 시작·복귀 확인 추가,
      설계 Q-A는 A): 클라이언트가 빌드 번호(SW 캐시 epoch 정수)를 Standard `host-auth`·`guest-auth`(재접속 포함)의 선택 키
      `appBuild`와 모든 PRO 요청의 헤더 `X-MXQR-App-Build`에 싣고, Signaling Worker(첫 인증 프레임, 입장 전)와 PRO
      앞문(bootstrap, sessions, presence/enter)이 유효 최소 빌드보다 낮은 새 입장을 거절한다(signaling은 그 소켓에만
      `app-update-required` 오류 프레임과 close 1008, PRO는 426). 유효 최소 빌드는 service-control 객체의 저장값과 App
      Worker가 매분 보고하는 live App 빌드 중 낮은 값이고 보고가 5분 넘으면 0이다(registry RO-50). 맺어진 세션은
      닫지 않는다. 거절되거나 시작·전경 복귀 때 읽은 최소 빌드(`GET /api/app-build-floor/effective`, 엣지 캐시 30초)보다
      낮은 9.0.14+ 페이지는 같은 업데이트 대화상자를 '나중에' 없이 연다(RO-22. Back으로 닫히지 않음, 방·데모는
      `/CODE`로, worker가 없으면 `registration.update()` 뒤 재로드, sessionStorage `mxqr-forced-apply`로 재로드 루프
      막음). 복귀 때 창은 강제 창 > 오디오 복구 창 > 오래 백그라운드 경고 하나다(새 기록 RO-51). 설정은 GitHub
      Actions OIDC(`app-build-floor.yml`, Production Release 입력 `raise_app_build_floor`)로만 하고 관리자 대시보드는
      내리기만 한다. 새 비밀·바인딩·D1 스키마는 없다. C5-12 Inc 1: 미리받기를 기다리는 이 열차 게스트는 방장이 직접
      허락한 자기 세션의 본 레인 머리를 어느 경로에서든 받는다(RO-18 경로 2와 '요청 전' 틈이 새 게스트에게서 닫힘,
      옛 게스트와 방장은 그대로). 브랜치 `agent/forced-update`(`244aca48` 위): Inc 1 `beb3369c`, Inc 2 `93aa4f5f`,
      Inc 3 `20b446c3`, Inc 4 `45754035`, Inc 5 `2229356e`(리뷰 `fa55e2a0`·`2c0a55ed`), Inc 6 `ebf4c0ff`, Inc 7
      `c8b2cf38`, C5-12 Inc 1 `7ee16397` → `21e20806`, 5A 합침 `ac114b37`(글자 충돌 없음)과 5A 기록 #495 합침
      `f66195cd`(문서만), 리뷰 반영 `efd2ed11`(floor 도구), 구버전 제거 열차 1 합침 `63027a68`(문서 둘의 글자 충돌, 두
      열차 항목을 모두 둠), 이름 커밋 `3c301881`(보고서 이름과 주석·문서의 번호, 런타임 동작 없음), 마지막 PWA
      런타임 커밋인 bump `2077ef60`, 문서(구버전 제거 열차 1 기록 #497 합침 `ac29f691`, §2 제목 하나만 충돌), Codex
      P1 반영(ops 경로의 OIDC가 호출 workflow를 `workflow_ref`로 확인하고 재사용 workflow 안에서 만든 토큰은 거절)
      테스트 `345ca05e` → 수정 `66c90420`(Worker 파일만이라 다시 올리지 않음. 단위 680 files / 16,062, Worker 67 files /
      3,176, `build:checked` PASS, 보고서 라운드 6)는 PR #498 squash `dd9c9d4d`(2026-10-26 15:56 KST, 트리는 PR head
      `ceb96ea0`와 같음)로 main에 들어갔다.
      5A가 9.0.12 / v785를(2026-10-26 10:34 KST 배포), 구버전 제거 열차 1이 9.0.13 / v786을(#496,
      Release 40265098681로 배포, 기록 #497) 먼저 썼으므로 bump `2077ef60`에서 `9.0.14` / `v787`로 SemVer와 SW 캐시 epoch를 함께
      올렸다(올리기 직전 fetch한 origin/main은 `4d7650c0`). bump 뒤 최종 로컬(`2077ef60`): release-identity(9.0.14,
      v787)·sw-cache-version, 단위 680 files / 16,038, Worker 67 files / 3,152, critical coverage 87 files / 3,405,
      typecheck(테스트 포함)·`check:workers`·lint·format, `build:checked` 전체, 가드 묶음(resource-ownership 48 records /
      442 files, navigation-sinks의 `SKIP_WAITING` 보내기 2·sink 호출 4, 직접 읽기 82), critical E2E 61/61, PRO 426
      Playwright 2/2, 후보 Playwright 19/19(시작·복귀 확인 2행 포함), C5-0 랩 전체 `--repeat-each=2` 20/20
      (`forced-update.lab.ts` 4/4) PASS. 초기 JS 466,874 B(main `4d7650c0` 464,588 B 대비 +2,286 B, 유지 상한까지
      24,694 B). 오너 결정대로 자동 게이트(로컬 검사, 리뷰, PR CI, Codex, exact-main CI, 릴리스 smoke)가 통과해 따로
      묻지 않고 2026-10-26 16:10 KST [Release 40283632968](https://github.com/hiefny/MUSIXQUARE/actions/runs/40283632968)
      (target `all`, Developer API D1 false, `raise_app_build_floor` false, attempt 1)로 배포했다. 여섯 Worker
      모두 이 SHA의 버전이고 Signaling이 App보다 먼저 나갔다. 배포 전 기준은 App `4d7650c0`, 나머지 다섯 Worker는 9.0.5
      `572880a2`였고 checkpoint가 그대로 보존한다. signaling smoke 503 실패는 없었다. PR head의 Codex는 PR을 연 head
      `401d3196`에서 P1 하나(OIDC `workflow_ref`)를 냈고 위 테스트 먼저 쌍으로 고쳐 답했으며, 마지막 head `ceb96ea0`에는
      결과가 없다. 그 수정은 배포 뒤 floor workflow `check`의 실제 토큰으로 처음 증명됐다. 첫 최소 빌드
      787은 16:15 KST에 켰다(§1 '최소 앱 빌드', §2 최근 해결 근거). 이 열차의 복구 경계는 §4에 더했다. 로컬 결과는
      exact-main-SHA 후보를 대신하지 않는다. exact-main CI, Release 실행, 배포 SHA, Worker 버전은
      [릴리스 이력](../release-history.md)의 2026-10-26 16:10 행과 보고서 QA 라운드 7에 있다(§1은 그 뒤 2026-10-27
      릴리스 W(App 9.0.14 / v787 그대로), 릴리스 A(9.0.15 / v788), 5B(9.0.16 / v789), 9.0.17(9.0.17 / v790), 9.0.18(9.0.18 / v791), 2026-10-28 UI 묶음(9.0.19 / v792), PRO 영수증 후속 열차 A(PRO 방 Worker만, App 9.0.19 / v792 그대로)로 덮어썼다). 설계 질문 Q-B(60분
      업데이트 확인 tick에서도 최소 빌드를 읽을지)는 오너가 2026-10-26 약 14:05 KST에 기본 No 유지로 답했고, 구현 세부(보고서의 '구현과 리뷰
      중 정한 세부')는 오너 확인을 기다린다(게이트 아님). [보고서](../design/forced-update-9-0-14-2026-10-25.md).
- [ ] 오너 확인(게이트 아님, 첫 최소 빌드 뒤): 실제 9.0.13 이하 탭(업데이트하지 않은 탭)이 방 만들기나 입장에서
      일반 오류를 한 번 보이고, 닫고 다시 열면 새 버전으로 들어가는지 본다. 그 거절은 아직 코드 읽기와 랩(빌드 없는 날
      소켓), 아래 릴리스 smoke의 빌드 없는 방장 거절로만 확인했다. 이 항목의 다른 절반인 Signaling의 787 입장은
      운영에서 확인됐다. 방장 쪽은 오너가 2026-10-26 약 16:33 KST에 9.0.14로 일반방을 만들고 정상으로 들어갔다
      ([오너 기기 확인 A](../design/forced-update-9-0-14-2026-10-25.md#오너-기기-확인-게이트-아님)의 결과). 방장과 게스트
      모두의 첫 운영 증명은 2026-10-27 구버전 제거 열차 2 릴리스 W의 신호 smoke다
      ([Release 40378059253](https://github.com/hiefny/MUSIXQUARE/actions/runs/40378059253), 03:32 KST, W-3 Signaling
      `2407c10c` 위): 바닥 787이 켜진 운영에서 빌드 787과 PIN 두 필드를 실은 방장과 게스트로 두 방(암호 없는 방과 보호된
      방)의 입장, 재접속, offer·answer 중계를 통과했고, 빌드 없는 방장은 `legacyCompatibility.refusedBelowAppBuildFloor`
      787로 정확히 거절됐다. 같은 릴리스의 Standard HTTPS 신호 smoke도 빌드 787 방장·게스트를 입장시켰다. 그 전의 근거는
      `set` 40284593490의 Signaling 786 거절(787 입장은 보지 않음)과 바닥 0일 때의 9.0.14 릴리스 smoke뿐이었다. 실제
      기기의 게스트 입장은 따로 보지 않았다. 방장이 거절되면 곧바로 `lower`다. 첫 최소 빌드(지금 787)는 0으로 내리고,
      이후 올리기(열차 3 등)는 0이 아니라 직전에 확인된 바닥으로 내린 뒤 신호 smoke를 다시 돌려 방장이 여전히 거절되거나
      그 `lower`가 실패할 때만 0으로 내린다(§4 '9.0.14 최소 앱 빌드', [운영](../hotfix-procedure.md#app-build-floor)). [오너 기기 확인 A](../design/forced-update-9-0-14-2026-10-25.md#오너-기기-확인-게이트-아님),
      [릴리스 W 보고서 QA 라운드 5](../design/old-version-removal-2w-workers-2026-10-26.md#5-pr-ci-codex-exact-main-ci-배포와-w-verify-2026-10-27).
- [ ] 배포 뒤 실기기 확인(게이트 아님): 맺어진 세션 유지(첫 최소 빌드 전에 연 방이 계속 재생하고 9.0.14 게스트가
      들어갈 수 있음), 그리고 다음 올리기 때 홈 화면 앱·Android·Windows의 복귀 강제 창(나중에 없음, Back으로 닫히지
      않음, 방에서 `/CODE`, 방장은 제자리, 오프라인 복귀는 창 없음, 1분 안 여러 번 오가도 창 하나, 60초 넘은 방 복귀는
      강제 창 하나). 그 다음 올리기는 Phase 5.5 F1(2026-10-29 18:16 KST, 787 → 789)과 F2(2026-10-30 00:12 KST, 789 →
      795)였고 두 번 모두 기기 근거는 이 기록에 없다(다음 기회는 그다음 올리기). 실제 PWA 복귀, 운영 브라우저의 강제
      창, 여러 colo의 엣지 캐시, 릴리스 deploy job의 OIDC 토큰(올리기 입력)은 아직 확인하지 않았다. GitHub OIDC 끝까지(floor workflow의 토큰, `check` 40284513979)와 운영 매분 cron 보고
      (`status` 40284433812와 `set`의 새 보고), 한 colo의 페이지 읽기(`set`의 client read 787)는 첫 최소 빌드에서 확인했다.
      [오너 기기 확인](../design/forced-update-9-0-14-2026-10-25.md#오너-기기-확인-게이트-아님),
      [R1 보고서 QA 라운드 6(F1)](../design/phase5-5-r1-train3-v2-accept-2026-10-29.md#6-운영-전제-p2-smoke-f1-f1-신호-입장-smoke-2026-10-29),
      [R2 보고서 QA 라운드 4(F2)](../design/phase5-5-r2-v2-send-2026-10-29.md#4-운영-전제-f2와-신호-입장-smoke-2026-10-30).
- [ ] (낮음) 배포 직후 공개 최소 빌드 상태의 503: 배포 세션이 본 대로 App 배포(16:10:11 KST) 뒤
      `GET /api/app-build-floor`가 16:11:17, 16:11:48, 16:12:19 KST에 503 `APP_BUILD_FLOOR_UNAVAILABLE`이었고, 첫 매분
      cron 보고(그때 본 `reportedAt` 07:12:47Z) 뒤 16:12:49 KST에 200이 됐다. 그동안 페이지 읽기는 `effectiveMinAppBuild`
      0을 답했다(최소 빌드가 0이었으므로 사용자 영향 없음). 코드 판독: 보고가 한 번도 없는 객체도 HEAD 상태에 유효한
      헤더(`revision` 0, 최소 0, `updatedAt`·live 빌드·보고 시각 `null`, state `valid`)를 싣고,
      `appBuildFloorFromHeaders`(`cloudflare/service-maintenance.ts`)가 그것을 live로 받아 상태 경로(`handleAppBuildFloorStatus`,
      `cloudflare/app-worker.ts`)가 200과 `reportedLiveAppBuild` null을 답한다. 실제 객체로 도는 단위 테스트('treats ... as
      no live build and reads it again later')가 그 경로다. 그래서 '보고 없음' 자체는 원인이 아니다. 상태 경로는 읽기가
      live가 아닐 때만 503이고, 그것은 객체가 floor 헤더 없이 답하거나(404·405면 floor 경로가 없는 옛 객체로 보고
      unsupported) 실패, 2초 시한 초과, 헤더 검증 실패일 때다. 가설: PRO Worker 배포(16:07:29 KST) 뒤 몇 분 동안
      service-control Durable Object가 9.0.14 전 코드(floor 경로 없음)로 답했고, 같은 까닭으로 그 전의 매분 보고도
      실패했으며, 객체가 새 코드로 다시 시작한 뒤 첫 보고가 들어갔다. 확인하지 않음: App Worker 로그의
      `[App build floor] live App build report failed` 경고와 그 시각 객체의 응답 상태. 같은 창에서는 Signaling과 PRO
      앞문도 최소 빌드를 0으로 읽는다(fail-open). 그래서 다음에 PRO Worker를 함께 배포하는 릴리스가
      `raise_app_build_floor`를 켜면 커밋 표지 뒤의 올리기가 이 창에 닿아 실패할 수 있고(릴리스는 커밋된 채 남고
      standalone `set`으로 다시 함), 최소 빌드가 켜진 동안 PRO Worker를 배포하면 그 몇 분 동안 강제가 꺼질 수 있다(둘
      다 추론). 코드는 바꾸지 않았다. 다음 PRO 배포 때 App 로그와 공개 상태를 함께 보면 가설을 가를 수 있다.
      2026-10-27 릴리스 W는 바닥 787이 켜진 채 PRO Worker를 배포했다(03:30:56 KST). 약 1~2분 뒤 신호 smoke(03:32:02~03:32:38
      KST)가 빌드 없는 방장을 787에서 거절했으므로 그때 Signaling의 강제는 켜져 있었다. 그 사이의 공개 상태와 App
      Worker 로그는 보지 않아 가설은 아직 가르지 못했다.
      [보고서 QA 라운드 7](../design/forced-update-9-0-14-2026-10-25.md#7-pr-ci-exact-main-ci-배포와-첫-최소-빌드-2026-10-26),
      [릴리스 W 보고서 QA 라운드 5](../design/old-version-removal-2w-workers-2026-10-26.md#5-pr-ci-codex-exact-main-ci-배포와-w-verify-2026-10-27).

### 구버전 호환 코드 제거 열차 1(9.0.13/v786) 배포 뒤 확인: 이미 있는 바닥 아래만 섬기던 호환 코드

- [ ] 범위와 상태(오너 정책 2026-10-25 약 16:40 KST, 병렬 결정 약 22:30 KST, 통합 순서 변경 2026-10-26 약 05:10
      KST): 옛 앱 버전은 더 이상 설계 제약이 아니다. 이 열차는 옛 버전 호환 조사(2026-10-25)의 항목 가운데
      클라이언트 바닥이 필요 없고 강제 업데이트·5A 열차의 파일과 겹치지 않는 것만 실었다(OV-A01~A03, OV-A05~A17(A08은
      시스템 오디오 밖, A12는 신호 파일 밖, A15는 방장 쪽), OV-A21·A24, OV-B01·B02 1단계·B03·B04·B07 1단계·B08, TR-15는
      다시 보고 남김). 이미 있는 바닥 셋(신호 8.0.8,
      일반방 입장 bootstrap 8.3.16, PRO 하트비트 9.0.0)이 대상 송신자를 막고 있어 강제 업데이트 없이 지웠다. 브랜치
      `agent/old-version-removal-1`(origin/main `244aca48`에서 시작, `2d605739`를 `9a05077b`로, 5A와 그 기록 `dea1432a`를 `0ea38375`로 합침)는
      PR #496 squash `4d7650c0`로 main에 들어갔다. 증분 여덟(R1~R8)마다
      테스트 먼저와 코드 커밋, 이 열차 자신의 마지막 런타임 커밋 `e37c7992`. 마지막 런타임 커밋 bump `3acfefc8`에서
      `9.0.13` / `v786`로 올렸고 2026-10-26 12:41 KST [Release 40265098681](https://github.com/hiefny/MUSIXQUARE/actions/runs/40265098681)(target `app`)에 배포됐다(§1). 통합 순서 변경으로 5A와 이 열차는 준비되는 대로 나갔고, 5A가 `9.0.12` / `v785`로 같은 날 10:34 KST 먼저, 이 열차가 바로 다음이었다. 바뀌는 것:
      일반방 P2P 메시지 종류 121 → 103(코디네이터 시대 PRO 메시지 넷, 원자적 설정 동기화 전의 효과별 메시지 14),
      지금 모든 송신자가 넣는 필드(PAUSE `reason`, FILE_PREPARE `size`, DEVICE_LIST 행, OPERATOR_GRANT 목록,
      REMOTE_FILE_* `delivery: 'r2'`, 유튜브 `hostClock`, zero-start v2)를 필수로, PRO 방이 브라우저 데이터 연결을 거절
      (보안 강화), 로컬 파일 게스트를 방 크기로만 나눔(8명 이하 direct, 9명 이상 R2, 아홉 번째 게스트가 잠깐
      REMOTE_FILE_UNAVAILABLE을 받던 경쟁 제거), 보조 경로 재시작이 상대 광고를 기다리지 않음(광고는 계속 보냄).
      통신: 9.0.10·9.0.11이 보내는 프레임은 모두 받고, 이 빌드가 보내는 프레임은 그 빌드들이 모두 받는다(5A의
      9.0.12는 이 열차가 건드린 프레임의 송신 코드를 바꾸지 않는다). 예외 하나는 그 방장들이 설정 스냅샷 뒤에 붙이는 효과별 프레임 14개를 이 게스트가 모르는 종류로 버리는
      것이고, 같은 값의 스냅샷이 먼저 적용되므로 값은 같다. 어느 방향이든 잃는 것은 오래됐거나 같은 순서 번호로 충돌해 거부된
      스냅샷 뒤의 재적용뿐이고(이 빌드의 방장은 그 프레임을 보내지 않는다), 방장 페이지가 바뀌면 게스트도 새 세션이라 설정 기억이 새로 시작하므로 지금은 닿는 길이
      없다(보고서 R4). 수용한 옛 탭의 나빠짐(오너 정책): 8.3.16~8.6.52의
      PLAY 시각(약 200 ms 일찍 시작 뒤 드리프트 보정), 8.3.16~8.6.53 데모 방장의 데모를 새 게스트가 따라가지 못함,
      8.4.58 이하 방장의 같은 파일 약 3초 먼저, 8.11.23 전 방장의 START를 앞지른 미리받기 청크 버림(느린 트랙 전환),
      8.3.30 전 탭의 id 없는 펄스 무시, 8.11.23 상대와의 보조 경로 끊김이 최대 15초 늦게 `side-failed:expired`로 닫힘.
      §1 '의존성·호환'에 보조 경로가 이제 READY 뒤 모든 상대와 재시작한다는 것과 위 통신 예외, 나빠짐을 실었다.
      로컬 검증(`e37c7992`, 열차 끝 리뷰 반영 테스트 한 행 `fe77b416` 뒤 단위·가드 다시 PASS): 테스트 먼저(테스트 커밋 여덟이 부모 코드에서 의도한 행만 FAIL),
      `npm run typecheck`·`typecheck:tests`·`check:workers`·lint·format, 단위 666 files / 15,524, Worker 60 files /
      2,914, 핵심 커버리지 79 files / 3,072, 가드(dead-exports 20/20·76/76 그대로, bus-pairing 204/204, import-graph,
      room-authority-boundaries 직접 읽기 84 → 83·쓰기 16 → 13으로 내림, resource-ownership 47 records / 437 files
      그대로), `build:checked`(bump 전이라 `guard:sw-cache-version`만 설계대로 FAIL, 나머지 PASS), critical E2E 61/61,
      C5-0 랩 `--repeat-each=2` 16/16, 초기 JS 464,581 B(main 478,186 B 대비 −13,605 B, 유지 상한까지 26,987 B).
      5A 합침(`0ea38375`): 충돌 세 곳(`browser/classic-runtime/admin.ts`는 main의 버전 줄, 문서 둘은 두 열차의
      항목을 모두 남김)을 풀고, 텍스트 충돌 없이 FAIL하는 room-authority 직접 읽기 기준치를 83에서 82로 내렸다(두
      갈래가 서로 다른 읽기를 하나씩 지움). 합친 트리에서 typecheck(테스트 포함)·`check:workers`·lint·format, 단위
      672 files / 15,637, 가드(직접 읽기 82, dead-exports 20/20·76/76, bus-pairing 202/202, resource-ownership 46
      records / 439 files) PASS. bump 뒤 최종 로컬(`3acfefc8`): release-identity(9.0.13, v786)·sw-cache-version, 단위
      672 files / 15,637, Worker 60 files / 2,914, 핵심 커버리지 87 files / 3,276, typecheck(테스트 포함)·`check:workers`·
      lint·format·`build:checked` 전체, 가드(직접 읽기 82, dead-exports 20/20·76/76, bus-pairing 202/202,
      resource-ownership 46 records / 439 files), critical E2E 61/61, C5-0 랩 `--repeat-each=2` 첫 실행 15/16(보조 PC
      회복 뒤 보조 채널 데이터가 약 3초 늦어 랩 행의 일시정지 3초 창을 넘김, 앱 오류 없음, main 9.0.12에서도 같은 지연,
      보고서 라운드 7) 뒤 다시 돌려 16/16, 초기 JS 464,588 B(운영 9.0.12 main `dea1432a` 478,198 B 대비 −13,610 B, 유지
      상한까지 26,980 B). 코드 주석과 registry RO-06의 '9.0.12 and older'는 이 열차가 5A 바로 다음 9.0.13으로 나갔으므로 맞다.
      오너 결정대로 자동 게이트(로컬 검사, 리뷰, PR CI, Codex, exact-main CI, 릴리스 smoke)가 통과해 따로 묻지 않고
      target `app`, Developer API D1 `false`로 배포했다(부분 릴리스 판정과 재판정 compatible, 운영 `78e9ee98` 대비 다른
      Worker의 런타임 경로 변경 0). PR head `01cccb0d`의 Codex 리뷰는 지적이 없었다(§1 검증 범위).
      건너뛴 항목(강제 업데이트·5A 파일, 바닥이 필요한 OV-F, Worker OV-W)과 맡을 열차, 리뷰 낮음 후속은 보고서에 있다.
      로컬 결과는 exact-main-SHA 후보를 대신하지 않는다. exact-main CI, Release 실행, 배포 SHA는 §1에 있다.
      [구버전 제거 열차 1 보고서](../design/old-version-removal-1-2026-10-25.md).
- [ ] 구버전 제거 열차 1 배포 뒤 확인(게이트 아님, 2026-10-25 약 01:50 KST 결정): 이 열차는 2026-10-26 12:41 KST에
      배포됐지만 이 열차 코드로 실제 기기와 실제 옛 빌드를 아직 돌리지 않았다. 현재 클라이언트 혼합 방을 두 방향,
      9.0.12(없으면 9.0.11) 방장과 9.0.13 게스트, 그리고 9.0.13 방장과 9.0.12(없으면 9.0.11) 게스트로 열어(옛 쪽은
      업데이트 창에서 '나중에'를 고른 탭) 로컬 파일 재생·일시정지, 설정 변경(효과·EQ·리버브), 유튜브 동기화, 운영자 승격과 업로드가
      그대로인지, 로컬 게스트 9명 이상 방이 처음부터 R2로 받는지, 데모 시작이 따라가는지를 본다. 첫 최소 빌드
      787(2026-10-26 16:15 KST, 맨 위 강제 업데이트 항목) 뒤로는 9.0.13 이하 탭이 새 입장에서 거절되므로 이 혼합 방을
      운영에서 새로 열 수 없다(최소 빌드를 내리지 않는 한). 9.0.14는 이 열차 코드를 담으므로 혼합 방이 아닌 단계는
      9.0.14 기기끼리의 방으로 볼 수 있다. 혼합 방 단계를 어떻게 닫을지는 오너가 정한다.
      [확인하지 않은 것](../design/old-version-removal-1-2026-10-25.md#확인하지-않은-것).

### 구조 개선 Phase 5 5A(9.0.12/v785) 배포 뒤 확인: 시스템 오디오 수신 슬롯을 주인 하나로, 동작 그대로

- [ ] 5A 범위(오너 결정 2026-10-25 약 04:00 KST, Phase 5 추천안 전부. 배포 시점은 약 01:50 KST 결정, 순서는
      약 22:30 KST 결정): 앱 업데이트 두 번(P5-D3 A) 가운데 첫째인 중립 열차다. `9.0.12` / `v785`(마지막
      런타임 커밋 `96c1b83f`)로 2026-10-26 10:34 KST [Release 40254651587](https://github.com/hiefny/MUSIXQUARE/actions/runs/40254651587)(target `app`)에 배포됐다(§1). 기기 하나의 시스템 오디오
      수신 자리(registry RO-04)에 지연 전용 주인 `src/network/system-audio-receive-slot.ts`를 두고(P5-D4 A),
      일반방 직접 통화, 일반방 SFU 게스트, PRO 코디네이터가 시작, 경계 대기, 붙이기, interrupt, handoff,
      마감 만료, adopt, 끝을 그 슬롯으로 부른다(C4-2~C4-8. C4-6은 버스 쌍 둘을 슬롯 입력으로, P5-D7 A).
      매체 값은 `src/network/system-audio-media.ts` 한 집으로(C4-1), PRO 발행 정리는 이름 붙인 연산
      셋으로(C4-12, registry RO-40 삭제). PRO 서비스는 Standard 수신 어댑터를 import하지 않는다(import-graph
      RULE D). 동작, MSG 리터럴과 프레임, 계약 표지, 기기 판독 줄, `/debug sa`, 타이머 이름은 그대로이고,
      C4-0이 오늘 동작으로 고정한 틈 14개는 5B 몫이다(P5-D5 A, C4-13은 P5-D11 B로 5B). 브랜치
      `agent/phase5-5a`(`bd94075c`에서 시작, origin/main을 `aa62fe34`·`aab3628b`·`c344b46f`에서 합침)는
      PR #494 squash `78e9ee98`로 main에 들어갔다. 준비 T2·T3 `8b34a24e`, T4 `c30c17a5`, T5 `470227ca`, T6 `8244531f`, 증분마다 테스트 먼저와 코드 한
      쌍(C4-1 `da3ff369`, C4-2 `d1f22a61`, C4-3 `ab5bc996`, C4-4 `830bfb2d`, C4-5 `a7735b92`, C4-6
      `3233ac10`, C4-7 `bde907e0`, C4-8 `e9a9e731`, C4-12 `cc2510ce`). 로컬 검증(`c344b46f`): 단위 672
      files / 15,706, 핵심 커버리지 87 files / 3,277(슬롯 96.02/91.3/100/97.77), typecheck(전체)·lint·
      format, 가드(resource-ownership 46 records / 439 files와 수신 슬롯 쓰기 3·3·3·1, dead-exports
      20/20·76/76 그대로, bus-pairing 202/202, import-graph RULE D, room-authority-boundaries 직접 읽기 83),
      빌드와 초기 전송 예산(초기 JS 478,210 B, 같은 기계의 main `2d605739` 478,186 B 대비 +24 B, 코드 없음,
      유지 상한까지 13,358 B), SW 앱 셸 106 PASS. 최종 계약 묶음 넷(116 tests)과 판독 줄·튜닝·START 묶음
      다섯(47 tests)은 main `2d605739`의 9.0.11 런타임에서도 PASS다. 리뷰 반영 `f45b6a70`(마감 만료가 경로
      반응의 예외를 버스처럼 가둠, RO-04 문구): 단위 672 files / 15,707, 핵심 커버리지 87 files / 3,278(슬롯
      96.07/91.3/100/97.82), 같은 가드, 초기 JS 478,190 B, SW 앱 셸 106 PASS. `guard:sw-cache-version`은 bump
      전이라 설계대로 FAIL이다. C4-7 뒤 청크 변화(새 지연 청크 `system-audio-receive-slot` gzip 약 2.9 KB,
      첫 로딩 +4 B는 미리 읽기 목록의 청크 이름이고 코드는 없음, 시스템 오디오 늦은 청크 셋 합 +322 B)는
      P5-D4 A 선택지의 다시 묻기 조건('새 청크가 생기거나 첫 로딩이 늘면 멈추고 수치를 들고 다시 묻는다')에
      걸렸고, 오너가 2026-10-26 약 09:10 KST에 '이대로 배포'로 답했다. 그래서 `manualChunks` 다른 안은 쓰지
      않고 배포를 막던 다시 묻기 항목은 지웠다([P5-D4 A 다시 묻기와 오너 답](../design/phase5-5a-receive-slot-2026-10-25.md#p5-d4-a-다시-묻기와-오너-답)).
      오너가 맡긴 판단으로 정한 그 밖의 세부(PRO 코디네이터는 경로 하나, 경로마다 정한 수신 시작 규칙,
      붙이기는 다시 prime하지 않음, `RECOVERY_DELAY_MS`는 나누지 않음)는 보고서에 있고 오너 확인을
      기다리지만 게이트는 아니다. 출시 순서는 2026-10-26 통합에서 바뀌어 5A가 강제 업데이트 열차보다 먼저
      나갔고 9.0.11 다음 번호를 썼다(약 22:30 KST 결정의 '9.0.12와 그 floor가 먼저'를 바꿈). 그래서 5A는
      floor 없이 나갔고, 혼합 방은 그때 known-accepted #13 그대로였으며 5A는 프레임을 바꾸지 않는다. 강제 업데이트
      열차와 옛 버전 제거 1차는 5A 뒤에 main을 합치기로 했다(같은 파일 registry,
      `scripts/check-room-authority-boundaries.mts`와 그 테스트, `src/types/index.ts`, `vite.config.ts`,
      `docs/qa-domains.md`, `file-prepare-pause.test.ts`는 시험 합침에서 글자 충돌이 없었지만 그쪽 가드 수를
      다시 맞춰야 할 수 있음). 옛 버전 제거 1차는 5A와 그 기록을 `0ea38375`로 합치고(room-authority 직접 읽기
      기준치 82) 9.0.13 / v786으로 2026-10-26 12:41 KST 배포됐다(위 항목). 강제 업데이트 열차는 9.0.14 / v787로
      2026-10-26 16:10 KST 배포됐고 첫 최소 빌드 787이 16:15 KST에 켜졌다(맨 위 항목). 9.0.11은 배포됐으므로 SemVer와 SW 캐시 epoch를 마지막 런타임 커밋
      `96c1b83f`에서 `9.0.12` / `v785`로 함께 올렸다(올리기 직전 fetch한 origin/main은 여전히 `2d605739`).
      bump 뒤 최종 로컬(`96c1b83f`): release-identity(9.0.12, v785)·sw-cache-version, 단위 672 files /
      15,707, Worker 60 files / 2,914, 핵심 커버리지 87 files / 3,278(슬롯 96.07/91.3/100/97.82),
      typecheck(테스트 포함)·`check:workers`·lint·format·`build:checked` 전체, 가드(dead-exports 20/20·76/76,
      bus-pairing 202/202, resource-ownership 46 records / 439 files, 직접 읽기 83, transport-health 은퇴 이름
      24), critical E2E 61/61, 프로덕션 빌드 두 번의 초기 JS 478,198 B(main `2d605739` 478,186 B 대비 +12 B,
      코드 없음, 유지 상한까지 13,370 B) PASS. 오너 결정대로 자동 게이트 가운데 로컬 검사, 리뷰, PR CI,
      exact-main CI, 릴리스 smoke가 통과해 따로 묻지 않고 target `app`, Developer API D1 `false`로 배포했다. PR head `fbd1dc6b`의 Codex
      리뷰는 머지 스크립트의 20분 상한 안에 끝나지 않아 결과 없이 머지했고, 그 뒤로도 끝나지 않았다(2026-10-26
      13:42 KST에도 Codex 요약은 `fbd1dc6b`를 running으로 두고 PR에 리뷰와 리뷰 댓글이 없다). 그 대신 배포된
      변경을 독립 검토 넷이 다시 읽었고 결함이 없었다(5A 보고서 QA 라운드 6). 로컬 결과는
      exact-main-SHA 후보를 대신하지 않는다. exact-main CI, Release 실행, 배포 SHA는 5A 보고서의 QA 라운드 5와
      [릴리스 이력](../release-history.md)에 있다. [5A 보고서](../design/phase5-5a-receive-slot-2026-10-25.md).
- [ ] 5A 배포 뒤 실기기 확인(게이트 아님, 2026-10-25 결정): 5A 코드로 실제 기기를 돌리지 않았다.
      Phase 5 기기 절차(2-8 기록 추가, Set 5S, Set 5P)는 Phase 4 세션 2에 붙여 오너가 고르는 때에 한다(P5-D2
      A). 5A 전 기기 기준선이 없어 전후 비교는 없다. '5A 뒤' 기준선 세션 없이 5B(2026-10-27 10:18 KST)가
      배포돼 첫 세션 값은 5B 뒤 값이고, 비교는 위 5B 기기 항목을 따른다. 혼합 버전 기기 행은 하지 않는다(P5-D9
      C). 이 절 아래의 시스템 오디오 열린 항목(9.0.3 G6, 9.0.2 G5, 9.0.1의 PRO 구독 실패 지속 부분, 9.0.0 PRO
      하트비트, D01, 8.11.25 공유 중지 버튼, 4A 항목의 PRO 시스템 오디오 부분)은 5A(2026-10-26 10:34 KST)와 그
      위의 5B가 배포됐으므로 이제 5B 코드로 확인하게 된다. C4-13의 기기 보조 근거(flight recorder의 같은
      revision 두 줄)는 준비 T8에서 음성이라 없다. 판정 기준은 결과 전에 고정해 따로 보관한다.
      [실기기로 확인하지 않은 것](../design/phase5-5a-receive-slot-2026-10-25.md#실기기로-확인하지-않은-것).

### 구조 개선 Phase 4 4D(9.0.11/v784) 배포 뒤 확인: 보조 경로의 끊김 기한도 연결 생존 주인으로

- [ ] 4D 범위(오너 결정 2026-10-25 약 16:30 KST): 허용 위험 #18이 오너의 와이파이→LTE 실기기 확인(운영
      9.0.10, 2026-10-25, #491)으로 은퇴한 뒤, 오너가 Phase 4 밖(P4-D6 A, registry RO-35)에 두었던 C5-9를
      그 ratchet(C5-10의 제어 격리 부분)과 함께 네 번째 앱 열차 4D로 내기로 했다. 코드로는 위험이 높지만 쓰는
      데는 위험이 높지 않다는 판단이고, 나중의 기기 확인이 실패하면 9.0.10의 보조 경로 동작으로 돌아가는
      forward revert를 낸다(미리 정한 되돌리기 계획). `9.0.11` / `v784`(마지막 런타임 커밋 `cf555b01`)로
      2026-10-25 21:30 KST [Release 40193266364](https://github.com/hiefny/MUSIXQUARE/actions/runs/40193266364)(target `app`)에 배포됐다(§1). 바뀌는 것(중립): 보조(격리 제어) 경로 PC의 끊김
      기한(끊김당 15초, 원래 경로가 끊긴 동안 미룸, 원래 경로 회복 뒤 15초로 다시 걸되 끊김 시작에서 30초
      상한, READY 전처럼 재시작할 수 없는 경로의 15초 유예와 그 끝의 거절·fallback)이 `ControlIsolation`에서
      `LinkLiveness`로 옮기고, 제어 격리는 재시작 통신(시도, 창, epoch, 후보, fence, READY)만 갖는다. 기기
      근거 세 줄(`Restarting isolated control ICE (n/m)`, `Isolated control ICE recovered`,
      `Isolated control ICE did not recover; closing its logical connection`)은 바이트·수준·쓰는 끝이
      같고, 닫힘 원인 낱말, `RESTART_WINDOW_MS`·`RESTART_CAP_MS` 리터럴, 통신은 그대로이며, 동결 fixture
      `control-isolation-c9.ts`는 바뀌지 않았다. registry RO-35는 지웠고 RO-15가 `owner-in-place`가 됐다. 브랜치 `agent/phase4-4d`
      (origin/main `a8dfd2ac`에서 시작)는 PR #492 squash `244aca48`로 main에 들어갔다. D0 테스트 먼저 `ea6a5781`·`72cdce0d`(9.0.10 코드에서 통과하는 두 연결
      통합 묶음 34행), D1 C5-9 `d5c66b9a`, D2 가드 `b385fad0`(transport-health 은퇴 이름 16 → 24). 로컬
      검증(`b385fad0`): D0 묶음을 9.0.10 런타임 파일 위에서 다시 34/34, 단위 666 files / 15,594, 핵심 커버리지
      79 files / 3,074(`link-liveness.ts` 100), 가드(transport-health, dead-exports 20/20·76/76 그대로,
      resource-ownership 47 records / 437 files), 빌드 두 번과 초기 전송 예산(초기 JS 478,196 B, main
      478,015 B 대비 +181 B, 유지 상한까지 13,372 B) PASS. origin/main #491은 `b7927afb`에서 합쳤다(registry
      RO-35는 삭제를 지키고, 최근 해결 근거의 #18 문단 끝을 4D로 고침). 리뷰(코드 승인, 문서 지적) 반영으로
      snapshot의 `controlOpen`을 필수 필드로 하고(타입만, 내보내는 JS 같음), 이 기록의 Phase 4 게이트 편차와
      4C 범위 항목을 4D 결정에 맞추고, registry RO-15 문장을 코드와 가드 테스트에 맞췄다(단위 666 files /
      15,594, 핵심 커버리지 79 files / 3,074, 가드 PASS, 보고서 QA 라운드 3). 구현 중 정한 세부(기한 값을
      `RTC_INTERRUPTION_GRACE_MS`에서 끌어내 유예를 바꾸면 보조 경로 끊김 창과 상한도 함께 움직이고 peer 창은
      그대로임, 관리 타이머로 바꾸지 않음, 원래 경로를 읽는 자리)는 오너가 맡긴 판단이고 오너 확인을 기다린다
      (게이트 아님). 9.0.10은 배포됐으므로 SemVer와 SW 캐시 epoch를 마지막 런타임 커밋 `cf555b01`에서
      `9.0.11` / `v784`로 함께 올렸다(올리기 직전 fetch한 origin/main은 여전히 `f91c538e`). bump 뒤 최종 로컬
      검증(`cf555b01`): release-identity(9.0.11, v784)·sw-cache-version, 단위 666 files / 15,594(D0 묶음, 기기
      근거 세 줄 고정, 동결 C9 fixture 포함), Worker 60 files / 2,914, typecheck(테스트 포함)·`check:workers`·
      lint·format, `build:checked` 전체, 가드(dead-exports 20/20·76/76 그대로, transport-health 은퇴 이름 24,
      resource-ownership 47 records / 437 files), 핵심 커버리지 79 files / 3,074(`link-liveness.ts` 100),
      critical E2E 61/61, C5-0 랩 `--repeat-each=2` 16/16(보조 PC failed 뒤 offerer의 재시작 줄 하나와
      회복 줄, did-not-recover 경고와 닫힘 원인 줄 없음. F4는 두 번 모두 본 레인 23,040,044 B 한 번, 미리받기
      청크 0 B, `PRELOAD_END` 없음, 제어 채널 `PRELOAD_ABORT` 하나), 초기 JS 478,186 B(랩 뒤 프로덕션 빌드 두 번
      같음, main 478,015 B 대비 +171 B, 유지 상한까지 13,382 B) PASS. 오너 결정대로 자동 게이트(로컬 검사,
      리뷰, PR CI, Codex, exact-main CI, 릴리스 smoke)가 통과해 따로 묻지 않고 target `app`, Developer API D1
      `false`로 배포했다. PR head `1f0620c9`의 Codex 리뷰는 지적이 없었다(§1 검증 범위). 4D가 아래 4A 기기
      라운드보다 먼저 나갔으므로 이 기록에서 그 항목의 기준선 문장을 4D로 고쳤다. 로컬 결과는 exact-main-SHA
      후보를 대신하지 않는다. exact-main CI, Release 실행, 배포 SHA는 §1에 있다.
      [4D 보고서](../design/phase4-4d-side-route-owner-2026-10-25.md).
- [ ] 4D 배포 뒤 실기기 확인(게이트는 아니지만 되돌리기 판정, 오너 결정 2026-10-25 약 16:30 KST): 4D
      코드로 실제 기기를 아직 돌리지 않았다. Windows Chrome 방장과 같은 와이파이의 iPhone Safari 게스트(`?mxqrLog=info`, 할 수 있으면 Android Chrome도)로,
      게스트가 대기열 항목을 직접 받은 뒤(격리 제어 경로가 생김) (1) 와이파이→LTE: 창 없이 재생과 조작이
      이어지고 합친 콘솔에 재시작 줄 다음 회복 줄, did-not-recover 경고와 `side-failed:*` 원인 줄 없음(9.0.10
      기준선은 재시작 뒤 3.2초에 회복), (2) 비행기 모드 약 40초: 그 게스트의 원인 줄이 하나이고 원래 경로
      토큰(`original-grace-expired` 기대), `side-failed:expired`와 경고 없음, (3) 할 수 있으면 직접 받기
      시작 직후 끊어 READY 전 경우를 기록만 한다. (1)이나 (2)가 실패하면 forward revert를 낸다. 기준은 결과
      전에 보고서에 고정했다.
      [실기기로 확인하지 않은 것](../design/phase4-4d-side-route-owner-2026-10-25.md#실기기로-확인하지-않은-것).

### 구조 개선 Phase 4 4C(9.0.10/v783) 배포 뒤 확인: Cloudflare 데이터 연결마다 연결 생존 주인 하나

- [ ] 4C 범위(오너 결정 2026-10-25 약 01:50 KST): 4A 때 기기 근거를 기다리며 보류한 C5-6·C5-7·C5-8(P4-D6 A, P4-D13 A)은 오너
      결정(2026-10-25 약 01:50 KST)으로 기기 근거가 코드의 게이트가 아니게 되어 4B 다음 자기 열차(4C)로
      갔다. 4C는 C5-10의 연결 부분을 함께 싣고 C5-9는 싣지 않았다. C5-9는 그때 Phase 4 밖이었고(RO-35), #18
      은퇴 뒤 오너 결정(2026-10-25 약 16:30 KST)으로 4D로 갔다(9.0.11 / v784로 2026-10-25 21:30 KST 배포됨, 위
      4D 항목). `9.0.10` / `v783`(마지막
      런타임 커밋 `d52427e2`)으로 2026-10-25 14:41 KST [Release 40166305040](https://github.com/hiefny/MUSIXQUARE/actions/runs/40166305040)(target `app`)에 배포됐다(§1). 브랜치
      `agent/phase4-4c`(4B 브랜치 끝 `b1962ed5`에서 시작, origin/main `9fca1cad`를 `c23f3057`로 합침,
      리뷰 낮음 반영 `ab4ba114`)는 PR #489 squash `2038b51f`로 main에 들어갔다. 9.0.9는 배포됐으므로 SemVer와 SW 캐시
      epoch를 마지막 런타임 커밋 `d52427e2`에서 `9.0.10` / `v783`으로 함께 올렸다(올리기 직전 origin/main은
      여전히 `9fca1cad`. bump는 C5-6~C5-10의 런타임 변경 전체를 덮는다). 오너 결정대로
      자동 게이트(로컬 검사, 리뷰, PR CI, Codex, exact-main CI, 릴리스 smoke)가 통과해 따로 묻지 않고
      target `app`, Developer API D1 `false`로 배포했다. PR head `9d9a801f`의 Codex 리뷰는 지적이 없었다(§1
      검증 범위). 바뀌는 것: 원래 경로의 15초 유예, 공개하는 복구
      마감, 끊김당 ICE 재시작 하나의 문(C5-6), 게스트 백그라운드 복귀 확인(C5-7), 링크의 모든 닫힘과 첫
      원인(C5-10)을 `LinkLiveness` 하나가 갖고(중립, 타이머 키·마감·효과 순서·원인 낱말 그대로), 전송 상태
      읽기가 그 주인의 보기를 읽는다(C5-8, 동작 위험). C5-8 뒤로는 주인이 원래 경로의 끊김을 쥔 채 경로가
      `connecting`·`new`로 읽히는 재시작 창에서 그 peer가 bulk-writable이 아니어서 새 본 레인·미리받기
      스트림이 그 peer를 빼고(게스트는 disconnected 때처럼 자기 복구 요청에 기댐), 미리받기 레인은 주인의
      `connected`(`ice-recovered`)까지 멈춘 채 있다가 청크 0부터 다시 시작한다(그 전의 선택 쌍 보고로는
      재개하지 않음). 보조 경로만의 끊김은 전처럼 bulk를 막지 않고, 원시 `iceConnectionState` 행은 그대로이며,
      원시와 주인 보기의 불일치 로그는 넣지 않았다(Phase 4 계획 v3 기본값 2). 모든 `CloudflareDataConnection`
      (PRO 포함)이 주인을 갖지만 PRO 방의 영구 재생목록 미디어는 레인을 쓰지 않는다. 통신 형식, 메시지
      종류, 영구 데이터 모양, 타이밍 값, 타이머 키, 기존 로그 문자열은 그대로이고, #18과 미리받기 재개
      판정이 읽는 다섯 줄과 `[Transport] Logical connection closed (<cause>) for <peerId>` 줄은 바이트가
      같다. 동결 fixture `control-isolation-c9.ts`는 바뀌지 않았다. 혼합 버전(known-accepted #13): 변화는
      방장 기기 안의 재시작 창 판단이고, 옛 게스트는 같은 프레임과 복구 요청 경로를 쓴다. 되돌리기는 더
      높은 SemVer의 코드 되돌리기가 기본이고, 급할 때 Cloudflare App을 9.0.9·9.0.8·9.0.7·9.0.6·9.0.5로
      되돌려도 PRO 입장 정책 표지는 유지된다. 로컬 검증(`ab4ba114`): 테스트 먼저(테스트 커밋 넷이
      바꾸기 전 소스에서 통과, C5-8의 새 21행이 `76ecc766` 소스에서 실패), 단위 664 files / 15,531,
      typecheck(테스트 포함)·lint·format, 가드(dead-exports 20/20·76/76 그대로, transport-health 은퇴 이름
      16, resource-ownership 48 records / 437 files), 핵심 커버리지 77 files / 3,025(`link-liveness.ts`·
      `transport-health.ts` 100), 빌드 두 번과 초기 전송 예산(초기 JS 478,019 B, 같은 기계의 main 477,600 B
      대비 +419 B, 유지 상한까지 13,549 B), critical E2E 61/61, C5-0 랩 8/8(F4는 본 레인 23,040,044 B 한
      번, 미리받기 청크 0 B, `PRELOAD_END` 없음, 제어 채널 `PRELOAD_ABORT` 하나) PASS. 두 번째 리뷰
      반영(`8582e71c`, C5-12 물러남·철회 행을 실제 주인 보기로도 돌리는 테스트 11행과 문서, 런타임 그대로) 뒤
      단위 664 files / 15,542 PASS. bump 뒤 최종 로컬 검증(`d52427e2`): release-identity(9.0.10, v783)·
      sw-cache-version, 단위 664 files / 15,542(기기 근거 다섯 줄 고정 포함), Worker 60 files / 2,914,
      typecheck(테스트 포함)·`check:workers`·lint·format, `build:checked` 전체, 가드(dead-exports 20/20·76/76
      그대로, transport-health, resource-ownership 48 records / 437 files), 핵심 커버리지 77 files / 3,025,
      critical E2E 61/61, C5-0 랩 8/8(F4는 본 레인 23,040,044 B 한 번, 미리받기 청크 0 B, `PRELOAD_END` 없음,
      제어 채널 `PRELOAD_ABORT` 하나), 초기 JS 478,015 B(프로덕션 빌드 두 번 같음, main 477,600 B 대비 +415 B,
      유지 상한까지 13,553 B) PASS. 로컬 결과는 exact-main-SHA 후보를 대신하지 않는다. exact-main CI, Release
      실행, 배포 SHA는 §1에 있다.
      [4C 보고서](../design/phase4-4c-link-liveness-2026-10-25.md).
- [ ] 4C 배포 뒤 실기기 확인(게이트 아님, 2026-10-25 결정): 4C 코드로 실제 기기를 아직 돌리지 않았다. 원래
      경로의 짧은 끊김과 15초 넘는 끊김(원인 줄), 와이파이→LTE의 원래 경로 재시작(2026-10-25 #18 확인에서
      Safari 게스트 콘솔에 재시작 줄이 한 번 보였고 원래 경로는 relay 쌍으로 다시 이어졌다. 방장 콘솔과
      Android는 아직이다. 아래 최근 해결 근거), iPhone Safari 게스트의 15초 넘는 백그라운드 복귀(방장이 있을
      때와 없을 때), 미리받기 재개 단계에서 `Resuming preload`가 방장 원래 PC의 connected 뒤에 나오는지와 재시작 창의 새 트랙 받기, WebKit 레인, 운영 Cloudflare 전송 경로, 브라우저의 PRO
      방이 남았다. 4A·4B 기기 라운드도 아직 없어 전후 비교 기준이 없다. 기기 절차는 보고서에 고정했다.
      [실기기로 확인하지 않은 것](../design/phase4-4c-link-liveness-2026-10-25.md#실기기로-확인하지-않은-것).

### 구조 개선 Phase 4 4B(9.0.9/v782) 배포 뒤 확인: 오너가 고른 연결·재합류 동작 변경

- [ ] 4B 범위(오너 결정 2026-10-25 약 01:35 KST, 배포 시점은 약 01:50 KST 결정): 4B는 Phase 4의 두
      번째 앱 배포이고 오너가 고른 동작 변경만 싣는다. `9.0.9` / `v782`(마지막 런타임 커밋 `f207d094`)로
      2026-10-25 10:43 KST [Release 40151618508](https://github.com/hiefny/MUSIXQUARE/actions/runs/40151618508)(target `app`)에 배포됐다(§1). 통합 브랜치
      `agent/phase4-4b`(세 갈래 합침 `65391edb`, 9.0.8 / v780 main `47b9a273` 위)는 PR #487 squash
      `aa23172a`로 main에 들어갔다. bump 커밋
      `aba30ccb`에서 `9.0.9` / `v781`로 올렸고, 그 뒤 PR #487의 Codex P2 반영(`4a319b62` 테스트,
      `bfd84f6a` 게스트 받기 규칙)이 런타임을 바꿨으므로 SemVer 9.0.9는 두고 SW 캐시 epoch만
      `f207d094`에서 v782로 다시 올렸다(올리기 직전 origin/main은 여전히 `47b9a273`). 자동 게이트(로컬 검사, 리뷰, PR CI, Codex, exact-main CI,
      릴리스 smoke)가 통과해 따로 묻지 않고 target `app`, Developer API D1 `false`로 배포했다. 마지막
      PR head의 Codex 리뷰는 20분 안에 오지 않아 그 상한 뒤 머지했다(§1 검증 범위). 바뀌는 동작: ICE 복구 뒤 방장이 그 게스트를
      local로 다시 판정해 알린 다음 본 레인이 같은 (연결, 대기열 항목, 세션)을 가져가면 재개한
      미리받기가 물러나 `PRELOAD_ABORT` 하나와 `[Preload] Yielding preload for <peer> ...` info 줄을
      남긴다(C5-12, P4-D10 A. 그 밖의 경우는 9.0.8처럼 두 레인이 보낸다). 미리받기를 기다리는 9.0.9
      게스트는 경로가 아직 `unknown`이어도 자기 `REQUEST_DATA_RECOVERY`의 정확한 (연결, 대기열 항목,
      세션)인 본 레인 머리를 받는다(Codex P2: 방장의 `local` 알림은 제어 채널, 머리는 대용량 채널이라
      머리가 먼저 닿을 수 있음). 그래도 남은 경우에는 게스트가 본 레인 머리를 버려 미리받기 대기에 머물
      수 있다(9.0.9 게스트는 자기 판정이 `remote`로 끝난 경로 2만, 9.0.4~9.0.8 게스트는 두 경로 모두.
      기존 진행 감시가 남아 있고 그 다시 요청의 머리가 닿을 때 받을 수 있으면 그 요청까지), RO-18의
      알려진 한계). 오류로 시작한 닫힘·입장
      실패·PRO epoch 일괄 닫힘의 원인 줄이 `intentional` 대신
      `transport-error`·`join-bootstrap-failed`·`pro-epoch-advanced`가 된다(`pro-epoch-advanced`는
      클라이언트와 Worker의 epoch 닫힘 이름이 달라 아직 기기에서 닿지 않는다). 일반방 게스트는 끊김
      창의 다시 읽기를 건너 마지막 닫힘 원인과 시각을 sessionStorage `mxqr-prev-close`에 두고, info를
      찍는 다음 페이지가 `[Transport] Previous page closed (<cause>) at <HH:MM:SS> UTC`를 한 번 보인다
      (P4-D5 B). PRO 청취자의 보이는 iframe 일시정지가 남은 재합류 재시도를 끝낸다(P4-D7 B). 데모
      재생은 대기열 정준 시간선을 켜지 않아 데모 방장이 자기 오디오 시계 위치를 보고한다(P4-D9).
      P4-D9의 대가: 대기열 항목이 선택된 데모 방장도 숨김 멈춤 뒤 자기 위치에서 다시 재생하고 그
      위치를 보고하므로, 방장과 2초 넘게 차이 나는 게스트가 방장 쪽으로 강제 다시 맞춘다(선택 항목이
      없을 때 이미 그랬던 동작. 게스트 쪽은 코드 읽기). 이 대가는 보고서로 오너에게 알린다. 통신 형식,
      메시지 종류, 영구 데이터 모양(탭 sessionStorage 진단 키 `mxqr-prev-close` 하나가 새로 생김),
      타이밍 값, 타이머 키, 기존 로그 문자열(원인 줄의 원인 낱말만 바뀜)은 그대로이고, #18과 미리받기
      재개 판정이 읽는 다섯 줄은 바이트가 같다. `cloudflare/` 변경은 없다(bump의 App Worker
      `ADMIN_ASSET_VERSION`만). 혼합 버전(known-accepted #13): 9.0.4~9.0.8 게스트는 경로가 `local`일
      때만 본 레인 머리를 받으므로(9.0.0의 받기 코드) Codex P2의 경로 1이 옛 게스트에는 열려 있다.
      게스트가 이미 보내는 어떤 값(복구 요청 포함)도 방장에게 게스트 버전을 알려 주지 않아, 방장은 통신
      형식 변경 없이 둘을 가를 수 없고 P4-D10 A의 물러남을 유지한다. 그 옛 게스트 몫은 혼합 버전 기간의
      남은 위험으로 둔다. 9.0.8 이하 방장은 계속 두 스트림을 보내고, 9.0.9 게스트가 `unknown`일 때 자기
      요청에 답한 머리를 받으면 9.0.8의 `local` 게스트처럼 본 레인을 재생한다. 나머지
      변경은 기기 안의 로그·탭 저장·재시도 판단이다. 되돌리기는 더 높은 SemVer의 코드 되돌리기가
      기본이고, 급할 때 Cloudflare App을 9.0.8·9.0.7·9.0.6·9.0.5로 되돌려도 PRO 입장 정책 표지는
      유지된다(9.0.4 아래는 불가). 로컬 검증(`65391edb`): 단위 663 files / 15,382, typecheck·
      `typecheck:tests`·lint·format·`check:workers`, 가드(dead-exports 20/20·76/76 그대로, bus-pairing
      204/204, resource-ownership 48 records / 436 files), 핵심 커버리지 75 files / 2,862, 빌드와 초기
      전송 예산(초기 JS 477,501 B, main 대비 +567 B), critical E2E 61/61, C5-0 랩 8/8(F4는 본 레인
      23,040,044 B 한 번, 미리받기 청크 0 B, `PRELOAD_END` 없음, 제어 채널 `PRELOAD_ABORT` 하나) PASS.
      bump 뒤 최종 로컬 검증(`93fb3d66`, 런타임은 bump `aba30ccb`): release-identity(9.0.9, v781)·
      sw-cache-version, 단위 663 files / 15,382, Worker 60 files / 2,914, `build:checked` 전체, 같은
      가드 값, 핵심 커버리지 75 files / 2,862, critical E2E 61/61, C5-0 랩 8/8(F4 같은 전선 결과), 초기
      JS 477,516 B(프로덕션 빌드 두 번 같음) PASS. Codex P2 반영 로컬 검증(`bfd84f6a`, v782 bump 전):
      테스트 먼저(`4a319b62`가 `b1962ed5` 소스에서 23행 중 5행 실패), 단위 663 files / 15,388, `tsc`·
      `typecheck:tests`·lint·format, 같은 가드 값(dead-exports 20/20·76/76, bus-pairing 204/204,
      resource-ownership 48 records / 436 files), 초기 JS 477,607 B(빌드 한 번, main 대비 +673 B) PASS.
      v782 bump 뒤 최종 로컬 검증(`40210903`, 런타임은 v782 bump `f207d094`): release-identity(9.0.9,
      v782)·sw-cache-version, 단위 663 files / 15,388(기기 근거 다섯 줄 고정 포함), Worker 60 files /
      2,914, typecheck·`typecheck:tests`·`check:workers`·lint·format, `build:checked` 전체, 같은 가드
      값, 핵심 커버리지 75 files / 2,862, critical E2E 61/61, C5-0 랩 8/8(F4 같은 전선 결과), 초기 JS
      477,600 B(프로덕션 빌드 두 번 같음, main 대비 +666 B) PASS. 로컬 결과는 exact-main-SHA 후보를
      대신하지 않는다.
      갈래 라운드는 보고서에 있다. exact-main CI, Release 실행, 배포 SHA는 §1에 있다.
      [4B 보고서](../design/phase4-4b-behaviour-2026-10-25.md).
- [ ] 4B 배포 뒤 실기기 확인(게이트 아님, 2026-10-25 결정): 4B 코드로 실제 기기를 아직 돌리지 않았다.
      ICE 복구 뒤 같은 트랙 받기(재생까지 초, 받는 표시, 방장의 `Paused`·`Resuming`·`Yielding` 줄),
      운영 Cloudflare 전송 경로의 새 원인 토큰, iPhone Safari·Android Chrome 게스트의 이전 페이지 닫힘
      줄(운영 기본 레벨은 WARN이고 끊김 창의 다시 읽기는 `?mxqrLog=info`를 잃으므로, 끊기기 전에
      localStorage `mxqr:logLevel`을 `info`로 두거나 다시 읽힌 뒤 같은 탭에서 `/<코드>?mxqrLog=info`로
      다시 열고, 게스트가 방에 들어오자마자 `/debug console`을 연다), iPhone·Android PRO 청취자의 보이는
      일시정지와 잠금 화면 PLAY, 데모 방장의 숨김 멈춤과 게스트 다시 맞춤, WebKit 레인, 브라우저의 PRO
      방이 남았다. 4A 기기 라운드도 아직 없어 전후 비교 기준이 없다. 4B 뒤 라운드의 원인 허용표에
      더한 줄(`transport-error`는 망을 잃어 끝나는 단계에서 허용, `join-bootstrap-failed`는 창을 띄운
      연결에서 허용 밖, `pro-epoch-advanced`는 일반방 단계에서 허용 밖)은 결과 전에 고정했다.
      [실기기로 확인하지 않은 것](../design/phase4-4b-behaviour-2026-10-25.md#실기기로-확인하지-않은-것).

### 구조 개선 Phase 4 4A(9.0.7/v778) 배포 뒤 확인: 연결 생존·출력 재합류 중립 재구성

- [ ] 4A 범위(오너 결정 2026-10-24 약 15:20 KST, 추천안 전부, 배포 위임): 4A는 Phase 4의 첫 앱
      배포이고 동작을 바꾸지 않는다. `9.0.7` / `v778`(마지막 런타임 커밋 `8a9e1772`)로 2026-10-24 23:26 KST
      [Release 40102311205](https://github.com/hiefny/MUSIXQUARE/actions/runs/40102311205)(target `app`)에 배포됐다(§1). RTC 끊김 유예 15초(`RTC_INTERRUPTION_GRACE_MS`), 신호
      재접속 간격, 전송 레인과 게스트 수신 마감, 공유 시작·재정렬 시간 값을 각각 한 곳에
      두었다(C5-1·C5-2·C5-3·C3-I1). 일반방 논리 연결이 끝날 때마다 원인 한 줄을 info로 남기고
      (C5-5, `[Transport] Logical connection closed (<cause>) for <peerId>`), 전송 상태 읽기를 한
      경로와 `guard:transport-health`로 모으고(C5-4), 재합류 라우터의 죽은 상태를 지웠다. 타이밍,
      순서, 상태 전이, 통신 형식, 영구 데이터 모양, 타이머 키, 기존 로그 문자열은 그대로이고,
      아래 #18·미리받기 재개 판정이 읽는 다섯 줄(보조 연결 셋, 미리받기 Paused·Resuming)은 바이트가
      같다. 오류로 시작한 방장·게스트 닫힘과 PRO epoch의 일괄 닫힘은 합의한 토큰이 없어
      `intentional`로 읽힌다(4B에서 `transport-error`·`join-bootstrap-failed`·`pro-epoch-advanced`로
      바뀐다, 위 4B 항목). 데모 시작 기준,
      PRO API 오류, 활성 업로드 대기열 포트, Opus 스테레오 SDP 도우미를 시작 잎 모듈로 옮겨, 두
      갈래를 합친 491,726 B(유지 상한 491,568 B를 158 B 넘음)였던 초기 JS가 477,138 B(여유
      14,430 B, 초기 전체 555,760 B)가 됐다. 대신 게으른 PRO 런타임 청크가 +10,182 B,
      `system-audio-service`가 +3,684 B, `system-audio-sfu`가 +448 B 커져 PRO 방 입장의 JS 합은
      거의 같다(−255 B). C5-6·C5-7·C5-8은 아래 #18과 미리받기 재개가 근거로 닫히거나 면제될
      때까지 보류했다(P4-D6 A, P4-D13 A). 오너 결정(2026-10-25 약 01:50 KST) 뒤로는 기기 근거가
      코드의 게이트가 아니어서 셋은 4B 다음 자기 열차로 진행한다(4C, C5-10의 연결 부분과 함께
      9.0.10 / v783으로 2026-10-25 14:41 KST 배포됨. 위 4C 항목,
      [4C 보고서](../design/phase4-4c-link-liveness-2026-10-25.md)). 배포 대상은 target `app`, Developer API D1 `false`다.
      App 런타임 입력만 바뀌고, `cloudflare/`에서는 bump가 App Worker의 `ADMIN_ASSET_VERSION`
      문자열 하나만 바꾼다. 운영 배포 기록을 기준으로 부분 게이트 판정을 로컬에서 돌리면 다른
      다섯 Worker의 런타임 경로 변경과 App 운영 의존성 변화가 0이다(실제 게이트는 Production
      Release가 다시 판정). 업데이트 창이 뜨는 배포이고 오너가 배포를 맡겼다. 새 D1
      스키마·비밀·바인딩·통신 형식은 없다. 혼합 버전(known-accepted #13): 9.0.6과 9.0.7은 같은
      프레임을 주고받고 원인 줄은 각 기기의 로컬 로그에만 생긴다. 보조 연결의
      `RESTART_WINDOW_MS`·`RESTART_CAP_MS`는 두 끝이 서로 강제하는 값이라 리터럴로 남겼다.
      되돌리기는 더 높은 SemVer의 코드 되돌리기가 기본이고, 급할 때 Cloudflare App을 9.0.6이나
      9.0.5로 되돌려도 PRO 입장 정책 표지는 유지된다(9.0.4 아래는 불가). 로컬 검증(`b8bc42c4`):
      단위 658 files / 15,206, 4A·#478 묶음 42 files / 1,631, 가드(dead-exports 20/20·76/76 그대로,
      resource-ownership 46 records, transport-health 원시 읽기 1), 빌드와 초기 전송 예산 PASS.
      문서 리뷰 정리(`1320eea6`, 런타임 소스 같음)가 오너 결정 P4-D8 A·P4-D9 A를 registry 허용 예외
      RO-48·RO-49로 적어 resource-ownership이 48 records가 됐고, 그 SHA에서 단위 658 files /
      15,206과 그 가드가 다시 PASS했다. 갈래 라운드의 critical E2E 61/61(네트워크 갈래
      `9a0fea2a`)과 커버리지는 보고서에 있다. bump SHA `8a9e1772`에서 critical E2E 61/61과 4A 코드의 C5-0 랩 16/16(두 번 반복)이 통과했다.
      exact-main CI, Release 실행, 배포 SHA는 §1에 있다.
      [4A 보고서](../design/phase4-4a-transport-rejoin-2026-10-24.md),
      [4B 보고서의 오너 결정](../design/phase4-4b-behaviour-2026-10-25.md#오너-결정-2026-10-25).
- [ ] Phase 4 게이트 편차(오너 결정 2026-10-24): 로드맵의 Phase 4 게이트는 아래 #18 보조 연결 ICE
      재시작과 미리받기 재개를 근거로 닫거나 면제하고, C5-0을 green으로 하고, QA007·QA036·QA040
      기준선을 먼저 재는 것이다. C5-0 랩은 2026-10-24 main(`fa256db2` 런타임, #478 `b4293768`)에서
      24/24로 통과했다. 기기 부분은 면제가 아니라 미뤘다. 오너는 기기 기준선 없이, R2 배포 7일
      안에 4A를 배포해도 된다고 했고, 배포와 기기 평가를 맡기고 자리를 비웠다(P4-D11 예외). Phase
      3 실기기 확인 전에 배포하는 것은 그 위임 아래의 판단이다(P4-D11 A는 Phase 3 기기 확인 통과를
      조건으로 둔다). 그래서 4A의 중립성은 기기 전후 비교가 아니라 자동 근거(단위,
      특성화 테스트, C5-0 랩)에 기대고, 기준선은 4A 위에서 처음 잰다. #18은 2026-10-25 운영
      9.0.10에서 오너 실기기 확인으로 닫혔다(아래 최근 해결 근거). 미리받기 재개는 아래 실기기
      확인에 열린 채로 둔다. Phase 3 시계는 다시 시작하지 않고, 4A 뒤 업데이트 경로
      제보는 Phase 3 몫으로 본다(P4-D11 A). Phase 4의 앱 업데이트는 4A와 4B 두 번이다(P4-D3 A).
      오너 결정(2026-10-25 약 01:50 KST)이 시점 부분을 대신해, 4B는 4A 배포 7일 뒤나 4A 기기
      라운드를 기다리지 않고 자동 게이트가 통과하면 바로 나가며 기기 근거는 코드의 게이트가
      아니다. 4B는 축소 C5-11, C5-12, 새 종료 원인 토큰, P4-D5 B, P4-D7 B, P4-D9 좁은 수정을 싣고
      C5-6·C5-7·C5-8은 4B 다음 자기 열차로 간다(4C로 2026-10-25 14:41 KST 배포됨. C5-10은 연결 부분만
      실었다, [4C 보고서](../design/phase4-4c-link-liveness-2026-10-25.md)). #18이 은퇴한 뒤 오너 결정(2026-10-25
      약 16:30 KST)으로 C5-9와 C5-10의 제어 격리 부분이 네 번째 앱 열차 4D로 갔다(9.0.11 / v784로 2026-10-25
      21:30 KST 배포됨. 기기 확인이 실패하면 9.0.10의 보조 경로 동작으로 forward revert, 위 4D 항목,
      [4D 보고서](../design/phase4-4d-side-route-owner-2026-10-25.md#오너-결정)). 그래서 Phase 4의 앱 업데이트는
      P4-D3 A의 두 번이 아니라 4D까지 네 번이 됐다. ICE 복구 뒤 같은 파일을 두 레인으로 보내는
      경우(F4)는 단위 테스트와 랩 17초 끊김에서 재현했고(10초 끊김은 한 번 실행에서 미재현),
      오너는 본 레인이 이기게 했다(P4-D10 A, 2026-10-25, 4B의 C5-12).
      [4A 보고서의 오너 결정](../design/phase4-4a-transport-rejoin-2026-10-24.md#오너-결정-2026-10-24),
      [4B 보고서의 오너 결정](../design/phase4-4b-behaviour-2026-10-25.md#오너-결정-2026-10-25).
- [ ] 4A 배포 뒤 실기기 확인: 결과 전에 고정한 블라인드 절차로 #18(와이파이→LTE와 회귀), 미리받기
      재개, QA036 원격 게스트, QA040 연결 생존, QA007 YouTube·로컬 복귀, 홈 화면 앱을 iPhone
      Safari·Android Chrome 게스트와 Windows Chrome 방장으로 잰다. 기준선을 4A 위에서 처음 재므로 4A
      전후 비교는 없다. #18은 2026-10-25 Safari 게스트의 와이파이→LTE 한 번으로 닫혔다(아래 최근 해결
      근거). 이 라운드의 그 단계는 닫는 조건이 아니라 기준선과 회귀로 남고, Android Chrome 게스트, 같은
      공유기의 다른 SSID로 옮기는 IP 변경, 원격(LTE) 게스트가 와이파이로 오는 방향, 방장 콘솔은 아직
      보지 않았다. 2026-10-25 결정대로 4B(2026-10-25 10:43 KST), 4C(14:41 KST), 4D(21:30 KST)가 이 라운드
      전에 나갔으므로 이 라운드는 4D 위에서 처음 재는 기준선이 되고 4B·4C·4D 전후 비교도 없다. 창으로 끝나는 단계마다 방장
      콘솔(`?mxqrLog=info`)에 그 게스트 PeerID의 원인 줄이 하나 있고 그 토큰이 미리 고정한 단계별
      허용표 안인지 본다. 운영 Cloudflare 전송 경로, iOS, 브라우저의 PRO 방(입장, 업로드 대기열,
      시스템 오디오)은 4A 코드로 아직 실행하지 않았다. CI는 exact-main 후보와 push 뒤 WebKit
      레인을 본다. [남은 확인](../design/phase4-4a-transport-rejoin-2026-10-24.md),
      [4B 보고서의 오너 결정](../design/phase4-4b-behaviour-2026-10-25.md#오너-결정-2026-10-25).

### Phase 3 R1(9.0.5/v776)·R2(9.0.6/v777) 배포 뒤 확인

- [ ] R1 범위(오너 결정 2026-10-24, 빠른 경로): Phase 3는 R1과 R2 두 번 배포한다. R1은 `9.0.5` /
      `v776`이다. 9.0.5는 미배포라 SemVer는 그대로 두고 SW 캐시 epoch만 올렸다. `6ea4fab4`에서 v775로
      올린 뒤, 같은 날 공개된 개발 도구 의존성 보안 공지(undici, fast-uri, body-parser) 때문에 CI의
      `npm audit --audit-level=high`가 실패해 `overrides`를 패치 버전으로 올렸고(`f7f55e4c`, 개발 의존성만,
      앱 번들 변화 없음), package.json이 PWA 런타임 입력이라 `26c807d6`에서 v776으로 한 번 더 올렸다
      (마지막 런타임 커밋). R1은 네 증분을 함께 싣는다. (1) 일반방 명시적 만료 복구와 내부
      진단(#471, main `b19eca9f`). 오너 결정(2026-10-24): 현재 일반방 게스트 연결에서 정확한
      `1012 / ROOM_EXPIRED`를 받으면 그 입장의 자동 신호 재접속을 멈춘다. 기존 RTC·재생은 유지하고,
      일반 연결 끊김과 PRO 복구는 유지한다. 사용자의 새 입장만 만료 상태를 해제한다. 오너
      결정(2026-10-24, 리뷰 반영): 새 입장은 재접속으로 표시해 방장이 없으면 "방장이 세션을 종료한
      것 같아요"를 보이고, 활동 통계는 이어지는 세션으로 센다. 만료 초대 버튼은 중립 회색을
      유지한다. 내부 클라이언트 진단은 인식한 종료 이유·입장/복구 구간·RTC 생존을, 서버 집계는
      호스트 유예·인증 대기·그 외 부재를 구분한다. 의도적 종료나 장애 원인으로 단정하지 않는다.
      (2) 각진 선택 체크·마이너스(`selection-mark.ts` 하나)와 머리글 시각에 맞춘 고정 공지 X.
      (3) 신호 복구 대화상자의 높이 상한(짧은 가로 화면에서 화면 밖으로 나가던 문제)과 공지 X
      키보드 링. (4) C6-9: 업데이트 기계의 활성화 상태 하나와 `SKIP_WAITING` 출구 하나로, 동작은
      9.0.4와 같다.
      배포 대상은 target `all`만 가능하다. #471이 App 런타임과 signaling Worker를 함께 바꿔 부분
      게이트가 app 단독과 signaling 단독을 첫 배포 단계 전에 거부하고, `release.yml`에
      app+signaling 조합은 없다. 순서는 PRO room → remote-share → signaling → Developer API → App,
      Developer API D1은 `false`다. 업데이트 창이 뜨는 배포라 직전에 오너 확인이 필요하고,
      exact-main 후보는 배포 직전에 확인한다. #471은 이미 main에 있으므로 R1 전에 다른 배포가
      필요하면 이 증분을 함께 `all`로 보낼지 먼저 되돌릴지 오너가 정한다. 새 D1
      스키마·비밀·바인딩·통신 형식은 없다.
      혼합 버전: 서버는 새 카운터를 내고 앱은 만료 처리를 적용하므로, 이전 앱은 갱신 전까지 기존
      재시도를 계속할 수 있다. 업데이트 적용 주체(리뷰 정정): 새 워커는 설치 뒤 대기하고 페이지
      이동은 네트워크 우선이라, 배포 뒤 새로 연 페이지는 v772 controller 아래에서 9.0.5 코드로 돌고
      그 페이지의 C6-9 기계가 대화상자와 Apply를 처리한다. 그래서 C6-9 기계의 첫 운영 적용은 R1
      때다. 9.0.4 기계로 적용하는 것은 배포 전부터 열려 있던 탭과 네트워크가 3초 안에 답하지 않아
      캐시된 화면으로 연 페이지뿐이다. 다음 문서 표지의 키와 값은 그대로다.
      로컬 최종 검증(`6ea4fab4`): 단위 645 files / 14,794, Worker 60 files / 2,889, `build:checked`
      전체, critical E2E 61/61, 두 빌드의 실제 Chromium 업데이트 네 장면 PASS. 리뷰 반영 라운드
      8에서 배포 뒤 새로 연 페이지(B 문서가 A controller 아래에서 Apply)도 PASS. 첫 로딩 JS는
      491,284 B로 유지 상한 491,568 B까지 284 B, 초기 전체는 상한 570,570 B까지 661 B 남는다.
      R1은 2026-10-24 10:33 KST [Release 40049951071](https://github.com/hiefny/MUSIXQUARE/actions/runs/40049951071)로 배포됐다(같은 SHA의 앞선 두 실행은 smoke
      WebSocket 503으로 실패해 자동 복구, §1). 운영 데스크톱 Chromium에서 배포 전 탭(9.0.4 기계)의 대화상자와
      "나중에", 배포 뒤 새 탭(C6-9)의 "적용하기"(새로고침 한 번, v776), 방 밖 옛 탭의 자동 새로고침을 확인했다.
      실기기 확인(대기): 만료(정상 재생 중 만료, 일반 단절, foreground 복귀, WSS·HTTPS 종료 이유,
      방장이 없을 때 새 입장 문구, `/api/admin/metrics` 새 카운터 4개), 업데이트(배포 뒤 새로 연
      페이지의 대화상자와 Apply는 C6-9 기계라 iPhone Safari 포함, 배포 전부터 열린 탭의 Apply는
      9.0.4 기계, 방 게스트의 `/CODE` 복귀 한 번, 실제 방에서 다른 탭이 적용할 때 한 번만 묻는지,
      Later, 대기 업데이트가 있을 때 로고), 화면(각진 표시·공지 X 정렬, 짧은 가로
      화면의 만료 대화상자, 공지 X 키보드 링, 실제 Windows 고대비), CI(새 잉크 정렬 테스트의 Linux
      첫 결과, push 뒤 WebKit 레인). 실제 WSS·HTTPS 연결과 백그라운드 복귀에서 재생 유지·새 입장은
      미검증이다. [변경·QA·배포 범위](../design/phase3-update-and-expiry-recovery-2026-10-24.md).

- [ ] R2 범위와 밤사이 배포 승인(오너 결정 2026-10-24): R2는 C6-10(로고 재설정이 업데이트 기계에
      묻기)으로 `9.0.6` / `v777`이다(마지막 런타임 커밋 `7d14ff10`). 2026-10-24 12:24 KST
      [Release 40058005507](https://github.com/hiefny/MUSIXQUARE/actions/runs/40058005507)(target `app`)로 배포됐다. 운영 데스크톱 Chromium에서 배포 뒤 새 탭의
      대화상자와 "적용하기"(새로고침 한 번, v777), "나중에", 방 밖 옛 탭 둘의 자동 새로고침을 확인했고,
      로고 재설정은 방 안에서만 동작해 운영에서 확인하지 못했다(§1).
      로고는 대기 업데이트를 기계의 출구 하나로 묻지 않고 적용하고(Later는 그 페이지에만), 진행 중인
      Apply에는 두 번째 `SKIP_WAITING`을 보내지 않는다. 이동이 페이지를 잡은 동안의 controller 변경은
      그 이동이 페이지를 놓을 때만 결정하고, 조용한 승격은 페이지 로드가 잠잠할 때만 보내며, 이 탭이
      요청한 세대를 이미 돌리는 새 문서는 늦은 활성화를 흡수한다(오너 결정 P3-8 A~P3-12 A). 기계 시간
      초과 뒤의 임시 대체 승격은 9.0.829부터 9.0.889까지의 배포가 정상 업데이트로 열린 탭에 닿은 뒤 지웠다.
      배포 대상은 target `app`, Developer API D1 `false`다. R2는 App 런타임 입력만 바꾸고, 배포된 R1
      `572880a2`를 기준으로 부분 게이트 판정을 로컬에서 돌리면 다른 다섯 Worker의 런타임 경로 변경과
      App 운영 의존성 변화가 0이다(실제 게이트는 Production Release가 다시 판정). 초기 JS는 C6-10을
      그대로 얹으면 491,541 B로 유지 상한 491,568 B까지 27 B였다. 오너가 5% 예비를 지키고 C6-15를
      쓰지 않기로 해 동작을 바꾸지 않는 줄이기 넷(`fed41e70`)으로 bump 뒤 491,481 B(여유 87 B, 초기
      전체 570,109 B로 461 B)가 됐다. 다음 앱 증분에는 여유가 넉넉하지 않다. R2는 자동 게이트
      (exact-main CI 후보와 Production Release의 배포 검사)가 통과하면 실기기 확인 없이 밤사이에
      배포해도 된다. Phase 3 종료 조건은 R1·R2의 실기기 확인과 R2 배포 뒤 14일 무제보다. C6-15는
      기각했다([RO-43](../design/resource-ownership-registry.md#ro-43-update-prompt-stays-eager)). 토스
      인앱은 범위 밖이다. 혼합 버전: R2 배포 뒤 새로 연 페이지는 v776 controller 아래에서 9.0.6 코드로
      돌아 C6-10 코드가 v777을 적용하고 로고 경로를 돈다. 배포 전부터 열린 9.0.5 탭은 C6-9 기계로
      적용한다. 다음 문서 표지의 키는 그대로다. 로컬 최종 검증(`7d14ff10`): 단위 645 files /
      14,829, Worker 60 files / 2,889, `build:checked` 전체, critical E2E 61/61, 두 빌드의 실제
      Chromium 업데이트 확인 아홉 장면 PASS(배포 뒤 새로 연 페이지의 Apply·로고, 멈춘 Apply 뒤
      로고의 흡수 포함). 실기기 확인(대기): 배포 뒤 새로 연 페이지의 대화상자·Apply·Later·로고
      (iPhone Safari 포함), 방 게스트의 `/CODE` 복귀, 바쁜 방에서의 로고, 실제 방에서 다른 탭이
      적용할 때 한 번만 묻는지. 리뷰가 남긴 작은 항목(기계 없는
      승격의 요청 표지, 오래 남는 흡수 표지, 멱등인 중복 `SKIP_WAITING` 두 길)은 동작 변경이라 R2에서
      고치지 않았다. [R2 보고서](../design/phase3-r2-logo-reset-2026-10-24.md).

### Phase 2 앱 묶음 9.0.4 배포 뒤 확인(페이지 이동·화면 셸·이전 시 입장 암호 끄기)

- [ ] 구조 개선 Phase 2를 앱 업데이트 한 번으로 묶었다(오너 결정 1~13, 2026-10-23). 페이지 이동은
      `session-reset.ts` 주인 하나로 모였고 재로딩 바쁨 규칙이 바뀌어 예전에 버려지던 재로딩이 이제
      실행된다. 뒤로 가기 캐시 복귀가 어차피 재로딩할 때만 대기 중인 재로딩을 버린다. 로고 재설정은
      SW 승격을 최대 2.5초 기다리고, 재설정 화면은 전체 화면 안에 뜬다. 전체 화면 나가기는 화면 보호기와
      YouTube가 진행 중인 나가기 하나를 함께 쓰고, 그동안 YouTube 전체 화면 버튼이 흐려진다. 재생목록은
      제자리로 돌아가는 중 삭제와 시스템 오디오 전환이 동작을 즉시 끝낸다. 계정 신호의 바이트는 그대로다.
      오너 승인으로 2026-10-24 01:56 KST
      [Release 39990279349](https://github.com/hiefny/MUSIXQUARE/actions/runs/39990279349)(target `all`,
      PRO 먼저)로 배포했다. 2026-10-24 오너가 운영에서 iPhone Safari·Windows Chrome으로 업데이트 적용,
      iPhone 뒤로 가기 캐시 복귀(재로딩 한 번), 설치한 앱의 뒤로 가기·구글 로그인 뒤 돌아오기, 화면 보호기
      중 YouTube 전체 화면 버튼 흐림, 재생목록 끌어 놓은 직후 삭제를 확인했다
      ([실기 QA](../design/phase2-navigation-ui-shells-2026-10-23.md#운영-실기-qa-2026-10-24-오너)). 남은 것은
      TV 빌드 전체 화면과 보고서의 작은 미확인 항목(SW 업데이트가 걸린 로고 재설정, YouTube 전체 화면의
      뒤로 가기·다음 트랙, 일반방 게스트 관리자의 삭제, 끌기 중 시스템 오디오)이다.
      첫 로딩 JS는 478.0 → 478.8 KiB(gzip)로 예산 안이다(오너가 수용한 478.7보다 0.1 KiB 큼).
      [묶음 보고서](../design/phase2-navigation-ui-shells-2026-10-23.md),
      [페이지 이동 계약](../design/page-navigation-ownership.md).
- [ ] PRO 소유권 이전 시 입장 암호 끄기(같은 묶음): 오너 결정(2026-10-23)대로 이전이 커밋되면 방
      설정의 "암호 끄기"와 같은 상태로 입장 암호가 꺼지고, 이전 링크는 암호를 묻지 않는다.
      `OWNER_TRANSFER_PIN_REUSE`(이전 소유자 PIN 확인 수단, 소비되지 않은 링크에 "새 링크 요청"
      안내)와 재생 PIN 비교를 없앴다. 소유권 이전 입장 암호 끄기는 9.0.4와 함께 target `all`(PRO room 먼저)로
      배포됐고, PRO 입장 정책 계약 표지
      `pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1`이 운영에 올라가 이제 자동
      복구가 PRO·App을 표지 아래로 되돌리지 않고 앞으로 고친다(§4). 결정 전 앱(9.0.4 전)의 `newPin`은
      구버전 호환 코드 제거 열차 2의 릴리스 W(2026-10-27 03:34 KST 배포)부터 App facade가 이전 의도를
      기록하기 전에 400으로 거절하고(PRO도 400, 그런 앱은 최소 앱 빌드 787 아래), PIN이 든 옛 대기
      레코드는 계속 받되 그 PIN을 읽지 않고 지운다(만료된 대기 레코드는 새 PREPARE나 commit 전까지 남아
      이전 소유자 연결을 들고 있다). 남은 것은 테스트 방에서 이전
      링크가 암호를 묻지 않는지, 새 소유자 설정에 암호 꺼짐이 보이고 켤 수 있는지, 이전 때 있던
      참여자가 코드만으로 들어오는지 확인하는 것이다. 오너 결정(2026-10-24): 운영자가 직접 하는 드문
      작업이라 이 확인은 다음 실제 이전 때 한다.
      [변경·호환·한계](../design/phase2-navigation-ui-shells-2026-10-23.md#pro-소유권-이전-시-입장-암호-끄기),
      [구버전 제거 열차 2 릴리스 W 보고서](../design/old-version-removal-2w-workers-2026-10-26.md).

### Phase 1 서버 주인 합치기 배포 뒤 확인

- [ ] Phase 1 네 단계가 2026-10-23에 모두 배포됐다(C7-3 10:19, C7-8·C7-11 12:50, C7-9 14:33, C7-4·C7-6
      14:49 KST). 동작이 바뀐 것은 C7-9(소유권 이전 사가의 D3 순서와 감사 중복 제거)뿐이다.
      오너가 승인한 테스트 방의 운영 소유권 왕복 이전은 같은 날 15:14·15:26 KST에 완료했다.
      App `10a5f32e` / PRO `19dfae1a`에서 두 사가 `complete`, 이전별 성공 감사 각 1행,
      펜스 `cleared`, 양쪽 권리 이동·복원과 새 소유자의 재생·설정 및 이전 소유자의 UI 권한 상실을
      확인했다. 기존 PIN을 재사용한 첫 시도는 거절됐으며 그 `intent`는 `superseded`로 정리됐고
      권리 이동은 없었다. 원래 소유자로 복원했으며 키가 없던 방이라 기존 키 폐기의 실효는 미검증이다.
      로드맵의 계정 삭제·삭제된 소유자 방 이전 확인은 수행하지 않아 열린 항목으로 유지한다.
      운영 장애 주입·요청/크론 충돌 검증은 이번 왕복 범위 밖이며 기존 Worker 테스트가 근거다.
      배포 창에 옛 App Worker가 마지막에 쓴 행은 성공 감사 줄이 둘일 수 있다.
      [사가 실행기](../design/app-worker-saga-executor-2026-10-23.md),
      [아웃박스·길이 읽기](../design/pro-room-outbox-duration-owners-2026-10-23.md).

### 9.0.3 PRO SFU 재시도의 수신 대기 유지·느린 제스처 재개 확인

- [ ] App 9.0.3/v771은 2026-10-23 03:07 KST [Release 39828174957](https://github.com/hiefny/MUSIXQUARE/actions/runs/39828174957)로 배포했다(target `app`). 아래 9.0.2를 함께 실었다(오너 결정 2026-10-23). PRO SFU 재시도가 같은 발행이면 수신 대기를
      유지해 재생 정지 처리와 수신 시작 알림을 다시 돌지 않는다. 750ms보다 늦게 끝난
      제스처 재개는 오디오 컨텍스트 주인이 시계를 확인해 회복한다. 실기기(PRO SFU 구독
      실패 지속, iOS 블루투스·경로 전환의 느린 재개)는 미검증이다. Phase 7 7B(9.0.39 / v812 열차, 위 9.0.39 절, 2026-11-05 21:22 KST 배포)의 7B-5가 두 주인(재생 범위와
      재생 요청)의 재개를 회복 재개 하나로 합치고 창의 기다림을 0.05초 폴 대신 주인의 답으로 바꿔, 750ms보다 늦게 끝난 제스처 재개의 길이 바뀐다(늦은
      깨움도 바로 확인, 5초 그만둠 그대로). Phase 7 7C(9.0.41 / v814 열차, 위 9.0.41 절, 2026-11-11 01:14 KST 배포)의 머지 뒤 Full E2E 첫 시도에서 같은
      자리의 물려받은 결함이 CI 복구 명세의 실패로 드러났다고 적었으나, 9.0.42 열차의 다시 가르기가 그 원인을 바로잡았다: 늦은 재개가 아니라 복원 창이
      떠 있는 사이 방 재생의 실패가 창을 바꾼 경합이었고 탭의 재개는 50 ~ 339 ms였다('최근 해결 근거'의 그 항목, 9.0.42가 닫음). 9.0.42는 복구 창의 일반 갈래가 1초
      뒤에 닿는 자기 재개를 5초까지 기다려 한 번 맞추게 한다(기기와 브라우저에서 관찰된 적 없는 경우의 대비, 위 9.0.42 절). 기기 근거가 없어 이 항목은
      열어 둔다.
      [변경·검증·한계](../design/pro-sfu-retry-and-slow-gesture-resume-2026-10-23.md),
      [7B 보고서의 열린 항목](../design/phase7-7b-audio-recovery-behaviour-2026-11-05.md#열린-항목),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md),
      [7C 보고서의 릴리스 라운드](../design/phase7-7c-audio-recovery-owner-2026-11-10.md#1512-머지-뒤-릴리스-라운드-2026-11-11).

### 9.0.2 PRO 같은 네트워크 직접 수신의 마감 주인

- [ ] App 9.0.2/v770은 따로 배포하지 않고 9.0.3에 실어 2026-10-23 03:07 KST에 배포했다.
      PRO LAN-direct 수신도 게스트 30초 감시
      없이 수신 대기에 들어가고, 늦게 온 트랙이 붙는다. 마감은 코디네이터가 가져
      트랙이 붙지 않으면 "연결이 불안정"을 발행 세대마다 한 번 알린다. 실기기(늦게
      들어온 청취자, 잠들었던 배포자 페이지)는 미검증이다.
      [변경·검증·한계](../design/pro-direct-receive-deadline-2026-10-22.md).

### 9.0.1 경쟁하는 복구 흐름 사이의 틈 4건

- [ ] App 9.0.1/v769는 2026-10-22 18:25 KST [Release 39755032853](https://github.com/hiefny/MUSIXQUARE/actions/runs/39755032853)로 배포했다(target `app`). 9.0.0 회귀인 PRO 시스템 오디오 구독
      백오프와 게스트 30초 수신 감시의 충돌, 화면 복귀 재정렬이 게스트의 YouTube
      일시정지를 다시 푸는 문제, PRO 일시정지 게이트를 무시하던 YouTube 권한 준비
      경로, 세션 리셋이 화면 잠금(`inert`)을 직접 쓰던 문제를 고쳤다. 실기기(PRO
      시스템 오디오 구독 실패 지속, iPhone Safari 화면 복귀 직후 일시정지와 복귀 뒤
      일시정지 상태로 남지 않는지, PRO 일시정지 대기 중 다른 전환, 리셋 중 열린
      대화상자)는 미검증이다. [변경·검증·한계](../design/ownership-gap-fixes-2026-10-22.md).

### 9.0.0 유휴 계산 정리·PRO 하트비트 계약

- [ ] App 9.0.0/v768은 2026-10-22 07:34 KST [Release 39686757595](https://github.com/hiefny/MUSIXQUARE/actions/runs/39686757595)로 배포했다(target `all`). 꺼진 리버브·가상 저음·익사이터의 입력을
      끊고, 반사 지연을 DelayNode로 옮기고, 공유자의 분석 노드는 캡처에서 받는다.
      모노 파일을 양쪽으로, 5.1을 표준 다운믹스로 내보낸다. 큰 파일은 0.25–0.5초
      버퍼로 예약하고, 가려진 화면과 화면 보호기의 낭비를 없앴다. YouTube·PRO
      타이머를 정리했고, [PRO 재생목록 대상 유지](../design/pro-playlist-targets-2026-10-22.md)
      4건과 8.11.40·8.11.41 후보를 함께 실었다. PRO 하트비트 응답이 시스템 오디오
      상태를 싣는 호환 변경이라 9.0.0 이전 앱은 PRO 방에서 빠졌다가 새로고침하면
      복구된다(오너 수용). 시스템 오디오 계약 표지는
      `single-stereo-v3+heartbeat-state-v1`이며 `all` 릴리스가 필수이고, 표지
      이전으로 부분 롤백하지 않는다. 실기기(S25 Chrome·블루투스·Android 백그라운드,
      iPhone Safari의 화면 보호기·효과 게이트)와 실제 PRO 서버의 하트비트 교체는
      미검증이다. [변경·측정·한계](../design/idle-compute-optimization-2026-10-22.md).
      S25 Chrome·블루투스·Android 백그라운드 행: Phase 7 7B(9.0.39 / v812 열차, 위 9.0.39 절, 2026-11-05 21:22 KST 배포)가 앱으로 돌아올 때의 복구(정지 lease와 두 번째
      정지, 회복 재개, UI 사운드의 쉼)를 바꾼다. 기기 근거가 없어 링크만 더한다.
      [7B 보고서의 열린 항목](../design/phase7-7b-audio-recovery-behaviour-2026-11-05.md#열린-항목),
      [9.0.39 열차 보고서](../design/app-9-0-39-train-2026-11-05.md).

### 비주얼라이저·화면 보호기·프리로드 표시 후보

- [ ] App 8.11.40/v766은 [PR #442](https://github.com/hiefny/MUSIXQUARE/pull/442)로
      main `264fd5db`에 병합했으며 9.0.0으로 함께 배포했다(2026-10-22, Release 39686757595). 저음 반응 확대, 독립 시간 기반 smoothing,
      가림/동작 줄이기 처리, 스펙트럼 peak 집계와 조건부 로딩을 수정한다.
      미완료 프리로드 선택 시 완료 대기 문구와 진행 막대가 같은 세션의
      퍼센트를 이어서 표시한다. 정상 선택의 받은 바이트 재사용을 유지한다.
      신규 의존성·서버 계약·스키마·비밀·바인딩 변경 없음. 최초 미캐시
      스펙트럼 선택에는 추가 로딩이 가능하며 설치 완료 후 offline 자산을 보존한다.
      병합 SHA의 [main CI 39646353420](https://github.com/hiefny/MUSIXQUARE/actions/runs/39646353420)
      11 jobs가 통과했으며 배포하지 않았다. 물리 기기의 음악별
      시각 체감·전력/GPU 및 Safari 오디오 확인은 남는다.
      8.11.40 초기 JS는 유지 상한보다 30 B 작고 별도 5% reserve는 유지한다. 후속 변경은
      용량을 다시 측정해야 한다.
      [비주얼라이저 변경·검증 한계](../design/visualizer-response-optimization-2026-10-22.md),
      [프리로드 표시 수정·검증](../design/preload-finishing-progress-2026-10-22.md).

### 수신 파일 조립 메모리

- [ ] App 8.11.41/v767 후보: 수신 청크를 작은 Blob으로 보관하고 완료 시 Blob
      조각을 합쳐 파일 크기의 BufferSource 재복사를 줄인다. 전체 encoded 원본
      보관·디코더·이어받기·프리로드 소유권과 기존 메모리 장부 예산은 유지한다.
      신규 의존성·서버 계약·스키마·비밀·바인딩·최소 브라우저 요구사항 변경 없음.
      실제 iPhone Safari/PWA의 대용량 수신·재생과 물리 메모리 한계는 미검증이며
      데스크톱 결과로 닫지 않는다. 700 MiB 비교의 전체 메모리 최대는 감소했지만
      관측 Proxy 없는 비교에서도 Chromium 쓰기 구간은 약 1.68초 늘었다.
      완료 호출은 두 엔진 모두 단축됐다. 최초 Proxy 포함 시간은 제품 자체
      비용에서 제외한다. 각 1회인 모듈 측정이며 실제 망/기기 성능 확인은 남는다.
      초기 JS gzip은 491,523 B로 유지 상한보다
      45 B 작으며 별도 5% reserve는 유지한다. 9.0.0으로 함께 배포했다(2026-10-22, Release 39686757595).
      [변경·검증·측정 한계](../design/ramstore-blob-assembly-2026-10-22.md).

### YouTube 목록·관리자 iframe 조작

- [ ] 실제 공급자·실기 확인: 원래 사용자 제보의 자연 반복/정지 경로는 캡처가
      없어 원인 전체를 확정하지 못했다. 합성 provider 회귀로 검증한 수정이 실제
      사건의 경로였다고 단정하지 않는다. 실제 YouTube 키보드·미디어 키, 광고,
      모바일 WebView, 가청 싱크와 제보 목록의 모든 영상 재생 가능 여부는 미검증이다.
      재발 시 새 원인 근거를 수집하며, 이번 배포 성공으로 이 한계를 닫지 않는다.
      [수정·검증 한계](../design/youtube-playlist-native-control-repair-2026-10-14.md),
      [원인 조사](../design/youtube-playlist-native-control-audit-2026-10-14.md).

### 일반방 직접 파일 전송·프리로드의 남은 실기 한계

App 8.11.20/v723에서 일반 직접 전송·프리로드의 local threshold를 64 KiB로
통일하고, 지원하는 양쪽 연결에 128 KiB 누적 수신확인 창을 적용했다.
최종 runtime `fd1ce373`의 실제 제품 RTC 8조건·26파일 SHA가 통과했으며 혼합 버전
입장·취소/재등록·승격을 확인했다. 구현·재현된 입장 호환 결함은 해결됐고,
아래 확인 항목은 유지한다.
[설계·검증·배포 근거](../design/receiver-credit-file-transfer-2026-10-18.md).

- [ ] 실제 Android/무선망 제보의 인과관계와 가청 동기화: Windows 제어·해시
      검증으로 원래 사건 전체를 확정하지 않는다. Pixel 에뮬레이터는 무전송 때부터
      버퍼링이 있어 품질 비교에 부적격이었고, 한 실행의 YouTube onError(5) →
      guest stop 원인은 미확정이다. 실제 기기/live 공급자에서 재확인한다.
      [Pixel 한계](../design/preload-local-pixel-retest-2026-10-18.md),
      [실제 공급자 비교](../design/youtube-preload-live-ab-2026-10-18.md),
      [두 재생 오염 경로 수정](../design/youtube-heartbeat-delay-reproduction-2026-10-17.md).
- [ ] 실제 망의 지연·처리량·기기 부하: 고RTT 8 Mbps 실험에서 23 MB 완료가
      24.495→64.540초로 늘었다. 이는 제어 대기열을 줄이는 고정 창의 대가이며
      첫 파일 대기나 다음 곡 준비가 늦어질 수 있다. 원격 이력의 한 달 전·어제·현재
      각 배포 SHA의 원본 소스를 로컬 빌드한 최소 6회에서도 고RTT 완료가 어제25.352초→
      현재71.817초로 늘었고, 2 Mbps에서는 어제101.683초→현재97.275초였다.
      한 달 전에는 제어 최대20.077초와 약19.6초 재생 오차가 관측돼 지연 자체를
      최근 구조만의 문제로 단정할 수 없다. 단일 수신자·각1회·제어된 공급자이며
      최초 커밋은 원본 입장 예외로 정식2조건 미실행이다. 전송 무결성6회 통과는
      재생 품질 전체 통과가 아니며 운영값·기존 실기 한계를 유지한다.
      [역사 비교 근거](../design/historical-transfer-comparison-2026-10-18.md).
      별도 같은-main A192 선별은 71.791→49.516초로 단축했지만 raw 최대1초와
      전체구간 p95 증가 예산에 실패해 채택하지 않았다. 결정 표본은192 확대 전
      시작 구간이며, 전송 길이에 따른 p95 표본 비중 차이를 별도로 기록했다.
      후속6조건은 미실행이고 운영값을 바꾸지 않았다.
      [A192 실패·원시 경계 근거](../design/adaptive-credit-192-screen-2026-10-18.md).
      이어진 AF19216(협상된 native16 KiB+적응형 최대192 KiB) 8실행은 고RTT
      preload71.583→48.450초·일반64.217→36.760초, 느린 망101.610→101.614초를
      기록했다. 동적망149.978→122.697초 단축에도 초기 상대 제어 지연 예산을
      넘어서 채택하지 않았다. 결정 표본은192 확대 전128 단계였고 native 전달
      내부 원인은 미확정이다. 작은 tail 분석 오탐은 별도 수정·재판독했지만
      실제 성능 실패를 없애지 않으며, 역순4회·다중/수명6회는 미실행이다.
      [AF19216 실패·독립 감사](../design/adaptive-credit-fragment16-screen-2026-10-18.md).
      후속 동일 B128 진단에서 첫 청크 809/1,885ms 상태를 재현했고, 느린 실행은
      이미 도착한 제어 메시지의 지연 ACK가 재전송 타이머와 경합해 전송량이
      줄어든 뒤 bulk를 시작하는 패킷·소스 근거를 확보했다. 지연만 100→80ms로
      바꾼 비교의 계획 관측 구간에서는 같은 경합이 없었다. 이는 새 재현의
      시작 지연 설명이며 과거 모든 실패·72초 전체 비용·실제 현장 원인의
      확정이 아니다. 전체 파일은 미완료인 8초 진단이고, 비교 실행의 관측 종료
      후 재전송 원인은 미확정으로 보존한다. 후보 실패·운영값·배포 보류를
      유지하며 [시작 전송 원인 조사](../design/startup-transport-cause-2026-10-19.md)를
      다음 검증에 사용한다.
      후속 제어 연결 분리 실험에서 고정 256 KiB 창은 느린 망 상대 p95 예산에
      실패해 제외했다. 별도 실제 RTC 제어 연결+기존 적응형 128→192 KiB 후보는
      고RTT preload 73.103→40.193초, 연결 전부터 고RTT를 적용한 별도 비교에서
      72.375→40.108초로 단축했다. 후자의 sync-pong 최대는 1,254.3→152.7ms다.
      느린 망은 128 KiB를 유지하며 101.608→97.476초, 동적 8→2→8Mbps는
      151.276→115.623초였고 각 적용 가능한 제어·무결성·재생 관측 게이트를
      독립 판독했다. 서로 다른 느린 망·고RTT 수신자 2대에 동시 전송한 비교도
      일반 파일 65.667→39.912초, preload 66.214→40.084초로 고RTT 쪽이 단축됐고,
      느린 쪽 시간 증가는 각각 0.291%/0.224%였다. 각 수신자의 전체 방 전송구간
      제어 지연까지 적용 가능한 예산을 통과했다. 호스트 업링크는 제한하지 않았다.
      후보의 취소/재등록·다음 곡 승격·의도적 보조 연결 종료도 각각 단일 실행으로
      독립 감사했다. 종료된 쪽의 미확인 debt·미도착 제어는 보존하며 다른 수신자는
      기존 연결로 파일을 완료했다. 살아 있는 전송 중 경로 전환·재접속 검증은 아니다.
      이는 미배포 Qlease가 같은 두 로컬 빌드의 실험이며
      운영 버전 직접 A/B나 실제 Android·음향 검증이 아니다. 제품의 인증된
      보조 연결 협상·재접속·모바일 비용은 아직 구현·검증하지 않았으며
      운영 128 KiB와 배포 보류를 유지한다.
      [제어 연결 분리 실험·검증 범위](../design/control-association-isolation-2026-10-19.md).
      2026-10-19 오너가 실제 앱 통합·협상/재접속·일반/프리로드 검증 뒤 조건부
      배포를 승인했으나, 안전 중단 후 같은 날 검증만 재개하며 배포는 명시적으로
      보류했다. 별도 delay-based credit 브랜치는 읽기 전용 검토 대상으로 두며
      현재 검증 후보에 섞지 않는다. App 8.11.22/v731 후보는 제품 내부 협상과 전환 순서 보호,
      최대 8개 별도 제어 PC, 분리 성공 시에만 128→192 KiB 적응을 구현했다.
      신규 의존성·스키마·비밀·바인딩·입장 정책 변경 없이 App만 배포할 계획이며,
      이전 Qlease 미배포 변경도 범위에 포함된다. v728의 첫 실제 제품 고RTT 일반
      전송 비교는 73.879→66.498초(9.99%)로 사전 20% 개선 기준에 실패했다.
      파일·경로·제어 지연 예산은 통과했지만, 단일 2초 확대 표본의 19.44% 이득이
      거절되어 30초 cooldown이 발생했다. 산술·이식 결함은 확인되지 않았다.
      첫 확대 관측만 균일하게 4초로 늘리고 안전·합격 기준을 유지하는 별도 후보를
      검증하며 원래 실패를 보존한다. v729의 일반 전송은 73.634→52.706초로
      기준을 통과했지만 프리로드 쌍 비교는 기존 버전 준비 실패로 중단했다.
      후속 진단에서 READY 전 같은 곡 replay가 시작 예약을 잃는 별도 경계를
      재현해 v730에서 보완했지만, 실제 재검증에서 READY 재생 뒤 지연 cue가
      덮는 잔여 경계가 나왔다. v731은 같은 곡 재요청 시 기존 로드를 유지하고
      시작 의도만 갱신한다. 최초 오류의 원시 유실과 재현된 실패를 구분하며,
      C9(`6a5afaae`)의 남은 로컬 검증은 완료했다. 실제 제품 RTC 고RTT preload는
      72.041→51.454초, 느린 망은 102.444→103.770초, 동적 망은 156.439→126.724초로
      각 사전 기준을 통과했다. 구·신 버전·취소/재등록·승격 6조건 10파일과 실제
      Reconnect→Start 3파일도 독립 기능 검증을 통과했다. 호스트 단일 4Mbps 업로드를
      공유한 두 수신자는 완료시간 증가가 +0.962%/+1.502%였고, 방 전체 관측의 최대
      제어 지연은 2,184.0→375.2ms로 줄었다. 두 창은 128KiB를 유지했다.
      시험 조작 순서와 판독기 오류의 최초 실패, 구버전 초기 재생이 겹친 baseline,
      희소 통계 N/A·export 구간 무효 표본은 보존한다. 실제 기기·가청 싱크·live 공급자
      한계는 그대로이며, 재개 중 제품 코드를 추가 수정하거나 다른 후보를 섞지 않았다.
      실제 제품 검증·exact-main CI·배포가 끝나기
      전에는 실험 통과를 운영 완료로 바꾸지 않는다.
      [제품화·검증 기록](../design/control-isolation-product-integration-2026-10-19.md).
      같은 날 오너는 #410·지연 기반 창(128–256 KiB, 근거 상한)·전송 중 시계 보호를
      한 릴리스로 묶고, 사전에 고정한 native 라운드가 괜찮으면 배포하도록 요청했다.
      App 8.11.23/v732 후보 `72c58898`의 r1은 고RTT 프리로드·일반 전송 71.6→47.7초
      (−33%), 느린 망 +1.3%, 급락 8→2→8 −21%, 로컬 파일 재생 중 프리로드 65.3→33.3초로
      기준을 통과했다. 모든 응용 제어 최대는 1초 미만(급락 557ms)이고 재생 조작·로컬
      보정은 0이었다. 보조 연결 ICE restart는 다음 릴리스로 미뤘고, 망 전환 시 연결 종료는
      허용 위험 #18에 두었다(2026-10-25 [은퇴](../known-accepted.md#retired-risks), 아래 최근 해결
      근거). 2026-10-19 18:14 KST Release 39228199282로 배포했다. 실기 Android/iOS·
      가청 싱크·live 공급자는 여전히 미검증이다.
      [통합 릴리스 검증](../design/transport-release-bundle-2026-10-19.md).
      오너는 같은 날 운영 8.11.23에서 직접 파일을 받은 폰을 와이파이→LTE로 바꿔 연결 끊김을
      재현했다. 8.11.24/v733 후보(`ee8dcd28` + 식별자)는 보조 연결 ICE restart를 더한다.
      8.11.24는 배포하지 않고 아래 미리받기 재개, 공유 중지 버튼 정렬 수정과 묶어 8.11.25/v734
      (`e371df6b`)로 2026-10-20 04:04 KST Release 39307533720에서 배포했다.
      구현 세션 랩과 기대값 없이 수행한 독립 검증 모두, 짧은 끊김은 두 버전 다 유지하고
      보조 연결이 failed에 닿으면 8.11.23만 세션을 잃으며, 원래 연결의 15초 유예를 넘는
      끊김은 두 버전 모두 끝난다는 같은 결과였다. IP 변경은 랩에서 흉내 낼 수 없어 배포 뒤
      실기 확인으로 남긴다. 두 랩 모두 미리받기가 원래 연결 disconnected 감지 즉시 중단되고
      복구 뒤 다시 시작하지 않는 기존 동작을 확인했다. 8.11.25는 끊긴 레인을 ABORT 없이 멈춰
      두었다가 같은 연결이 복구되면 처음부터 다시 보내고(`restart` 표시), 게스트는 남은 부분 세션을
      놓고 재시작한다. 같은 (c) 조건의 2차 5회와 최종 런타임 3회가 모두 정확한 파일로 완료했다. 방장만
      고친 1차 후보는 4회 중 1회 실패했고, 그 원인을 게스트 재시작으로 고쳤다. 최종 3회 중 1회는 끊김 전에
      들어온 운영체제 미디어 일시정지로 재생 기준(C3)을 계산하지 못했다. PeerJS 연결은 복구를 알리지
      않으므로 기존처럼 바로 취소한다.
      [미리받기 재개 근거](../design/preload-resume-after-ice-recovery-2026-10-20.md)
      [독립 검증](../design/side-ice-restart-independent-verification-2026-10-20.md),
      [구현 랩](../design/side-ice-restart-native-lab-2026-10-19.md).
      이전에 수행한 128/256/384/512 KiB
      비교에서 일반 전송과 프리로드의 고RTT 경로를 모두 반복 측정했다. 256 이상은
      이 조건에서 빨랐지만, 2 Mbps 프리로드에서는 파일 완료시간 이득 없이
      재생 중 자동 재정렬을 일으켜 고정 기본값 확대 후보에서 제외했다.
      후속 적응형 128→192→256 KiB 후보도 고RTT 완료시간은 약55% 줄였지만,
      느린 망 일반 전송의 동일 sync-pong 추가 최대 지연이 274ms 늘어 사전
      비교 예산 250ms를 넘었다. 채택·배포하지 않았으며 운영 128 KiB를 유지한다.
      로컬 기준 64/128/256 × 수신확인 창 128/256 KiB 후속 교차 36회와
      선택 조합 역순 12회도 완료했다. 파일 224개는 모두 무결성·receipt 검사를
      통과했지만, 창256의 느린 망 프리로드 3회는 재생 유지에 실패했다.
      로컬256/창128의 고RTT 전송은 역순에서도 약65초로 같았고, 느린 망
      프리로드의 동일 sync-pong 추가 최대 지연은 기준보다 +279/+289ms로
      두 순서 모두 예산을 넘었다. 무제한 망 일반 전송의 첫 속도 이득도 역순에는
      재현되지 않았다. 대체 기본값을 채택하지 않고 운영64/128을 유지한다.
      후속 합동 검토에서 보수적 적응형A2, native16 KiB 분할F16, 둘의 조합AF16을
      격리 구현했다. native12회·36파일은 기능/무결성을 통과했으나, A2·AF16은
      갑작스러운8→2 Mbps 하락 구간의 동일 sync-pong excess max가 기준보다
      +348/+391ms 늘어250ms 예산을 넘었다. F16은 고RTT 이득10.47%로
      사전20% 기준에 미달했다. 종합 통과 후보가 없어 확대 확인은 생략했고,
      후보 runtime은 미배포다. 이 결과로 모든 망에서 개선이 불가능하다고
      단정하지 않으며 운영64/128과 기존 실기 한계를 유지한다.
      구버전 송신자는 기존 지연이 남고(혼합 검사 최대 2.483초), 실기 CPU/메모리·
      8대 초과 실기·TURN은 미검증이다. PRO/R2는 변경 대상이 아니다.
      128 KiB는 payload 미확인량 상한이며 전체 네트워크 대기/지연 상한이 아니다.
      [네 창의 비교·선택 근거](../design/receiver-credit-window-comparison-2026-10-18.md),
      [적응형 후보의 지연 예산 실패](../design/receiver-credit-adaptive-design-2026-10-18.md),
      [로컬·수신확인 교차 48회와 역순 재검증](../design/receiver-credit-cross-matrix-2026-10-18.md),
      [후속 합동 후보·동적 망 선별](../design/transport-candidate-roundtable-2026-10-18.md),
      [범위·tradeoff](../design/receiver-credit-file-transfer-2026-10-18.md),
      [이전 64 KiB 완화](../design/preload-capacity-validation-2026-10-18.md),
      [독립 native 조사](../design/preload-control-queue-root-cause-2026-10-18.md).
- [ ] 창 확대 전 시계·자동 보정의 혼잡 내성: 256/384/512 KiB 실험 후보의
      2 Mbps 프리로드에서는 정상 파일 수신과 별개로 불필요한 pause→seek→play가
      각 두 번씩 재현됐다. 첫 사례는 좋은 시계 표본의 개수 제한 퇴출 이후
      비대칭 대기열이 섞인 표본 선택→드리프트 오판→자동 재정렬 경로로 분석했다.
      128 KiB는 같은 두 반복에서 재생을 유지했다. 이는 확대 후보의 통제 실험
      결과이며 운영 128 KiB나 원래 Android 사건의 발생 증거로 바꾸지 않는다.
      후속 약178초 실제 RTC 혼잡에서도 현재 128 KiB는 재생을 유지했다.
      고정256 대조군은 추가 재생 조작 5개(완료한 보정 1회와 미완료 1회)가
      발생했고, 시계 품질로 자동 정밀 보정을 제한한 별도 후보는 0개였다.
      메시지 지연은 986→989ms로 거의 같아 전송 개선으로 해석하지 않는다.
      당시 보호는 격리 실험 소스에만 있었다. 후속 Qlease 후보는 자동 재정렬 한 작업의
      시각을 고정하고, 시계 무효화/지각 릴리스 후 같은 소유권이 유지되면 보정 전
      로컬 타임라인으로 복귀한다. 새 handler29개를 포함한 결정적648개가 통과했고,
      같은29개를 이전 Q-only에 적용하면18 pass/11 expected fail이었다.
      이는 실험 후보 간 대조이며 운영 결함11건을 뜻하지 않는다. 실제300ms
      오차도 고RTT 품질 부족 때 보류하는 한계가 남고, 복귀는 재생 지속 보호이지
      정확도 회복이 아니다. 미배포이며 수동 조작·3초 초과 별도 보정·실기/가청
      정확도·실제 슬립·관측하지 못한 원격 시계 변화까지 해결한 것으로 보지 않는다.
      더 큰 창이나 적응형 창을 검토한다면 시계 추정·자동 보정까지 함께 검증한다.
      후속 교차 시험도 창256의 세 로컬 기준에서 첫 불필요한 자동 재정렬을
      재현했다. 5개 호출인 사례는 완료 보정1회와 관측 종료 전 미완료 시도1회이며,
      두 번째 시도까지 모두 불필요했다고 분류하지 않는다.
      제품 후보 후속은 운영64/64/128을 유지하고 `m>=150ms && m>2U`의
      시계 불확실성 gate, 관측부터 실행까지 같은 lease, 새 명령 우선과
      제한된 로컬 진단을 추가했다. App8.11.21/v725 후보이며 아직 미배포다.
      로컬 전체 단위13,231 pass와 PR CI11 jobs, 관련 브라우저34개를 통과했다.
      native10회·24파일 및 독립 검산에서 운영128의 전송·재생 보존과 실제
      ±300/±1200ms 복구를 확인했다. 별도256 진단은 잘못된 첫 보정을 차단했지만
      빠른 수신자 두 대의 완료시간이+13.88/+14.71%로 사전10% 예산을 넘었고
      원인은 미확정이다. 전체 사전 계약 통과가 아닌 운영128 한정 빌드 후보다.
      고RTT 처리량·실기 한계는 유지하며 배포하지 않았다. 환경·skip·exact-main
      후보의 완료 여부는
      [후속 제품 후보 검증](../design/automatic-realignment-clock-safety-2026-10-18.md)에
      따르며, 실제 오차의 장기 보류·실기/가청 한계를 이 변경만으로 닫지 않는다.
      통합 후보 8.11.23/v732는 같은 gate를 로컬 파일 soft resync에도 적용하고, 용량을
      넘으면 RTT가 큰 표본부터 지워 조용한 표본을 120초 나이 제한까지 유지하며, 강제
      재고정 때 기존 표본을 바로 버리지 않는다. r1 느린 망 로컬 파일 시나리오의 98초
      전송 동안 baseline 시계 오차는 −38ms까지 벌어졌고 후보는 −3ms 안에 머물렀다.
      고RTT 경로에서는 2U보다 작은 로컬 드리프트 보정을 보류하는 대가가 있다.
      [전송 중 시계 보호](../design/transfer-clock-sync-guard-2026-10-19.md).
      [재현·원시 시각 재구성·한계](../design/receiver-credit-window-comparison-2026-10-18.md#candidate-interruption-queue-biased-clock-and-automatic-realignment),
      [추가 설계·장시간 비교·미배포 범위](../design/receiver-credit-adaptive-design-2026-10-18.md),
      [교차 시험의 실패 보존·독립 검산](../design/receiver-credit-cross-matrix-2026-10-18.md),
      [작업 시계 고정 후보·대조와 한계](../design/transport-candidate-roundtable-2026-10-18.md#qlease-대조).
