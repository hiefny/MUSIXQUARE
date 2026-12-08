# App 9.0.857 / v857 · PRO 방 헤더 `MXQR PRO` 단일 좌표계 통합 벡터 워드마크 (2026-12-08)

| Field              | Value |
| ------------------ | ----- |
| Status             | 배포 전(PR 검토 대기): `origin/main` `2566a57c9`(#675) 위 갈래 `agent/pro-wordmark-google-sans`(시험 먼저 `a7fd8037a`, 워드마크 통합 `20a17cf6c`, 버전 올리기 `3f1961345`). |
| Base               | `main` `2566a57c9`(#675, 시험만). 직전 운영 App은 `f0a85a00`(#673, App `9.0.856` / `v856`, Release `47690439514`), 다른 다섯 Worker는 `9.0.851` `all` 릴리스(`49e8ad8b`) 그대로, 최소 App 빌드 바닥은 `851`이다. |
| Version            | `9.0.857` / `v857`(App 빌드 857), target `app`(`raise_app_build_floor` false, Developer API D1 false). 열린 PR #676도 `main` 기준으로 `9.0.857` / `v857`을 가리키므로 먼저 머지되는 열차의 결과에 따라 같은 열차에 합치거나 두 번째 머지에서 `9.0.858` / `v858`로 올린다. |
| Scope              | PRO 방 헤더 워드마크(`index.html` `#header-pro-wordmark`, `css/style.css` `.header-pro-suffix`)의 `PRO` 접미사를 기존 각진 `R`·`Q` 파생 글자에서 Google Sans Flex(`wght` 660, `opsz` 18; SIL OFL 1.1) 기반 불리언 병합 벡터 윤곽선으로 교체하고, `MXQR`과 `PRO` 전체를 `transform` 없는 단일 좌표계(`viewBox="43 12 169 24"`, `overflow="visible"`) 두 `<path>`로 통합했다. `THIRD-PARTY-NOTICES.md` §14에 정적 윤곽선 라이선스 고지를 덧붙였다. |
| Deploy target      | `app`, Developer API D1 false, `raise_app_build_floor` false(바닥 851 유지). 직전 운영 App `f0a85a00` 대비 런타임 경로는 App 5(`index.html`, `css/style.css`, 버전 거울 셋)와 `package.json`·`package-lock.json` 버전 줄이며, 다른 다섯 Worker 런타임 변경은 0이다. |
| Resource ownership | 레코드 53, 프로덕션 파일 478 그대로(`check-resource-ownership` 통과). 타이머, 재시도, 리스너, 상태 전이 변경 없음. |

## 1. 오너 결정과 변경 내용

- **오너 결정(2026-12-08)**: PRO 방 헤더 로고(`MXQR PRO`)에서 `MXQR`은 기존 `MUSIXQUARE` 워드마크 글자 형태와 두께(`4.5` 단위, 캡 높이 `22.5` 단위)를 그대로 유지하고, `PRO` 부분만 거의 같은 획 굵기의 Google Sans(`wght` 660, `opsz` 18, 자간 `+0.35` 단위) 벡터 윤곽선으로 맞추되, 크기가 바뀌어도 비율이나 이음새가 깨지지 않게 `MXQR PRO` 전체가 하나의 단일 좌표계 SVG로 동작하도록 묶기로 결정했다.
- **벡터 통합 구조**:
  - 기존 `#header-pro-wordmark`(`<polygon>` 2개, `<path>` 5개, `<g>` 1개, 개별 `transform="translate(...)"` 6개, `viewBox="43 12 170 24"`)를 `transform` 속성이 전혀 없는 단일 좌표계(`viewBox="43 12 169 24"`, `overflow="visible"`)의 `<path>` 두 개(`data-wordmark-segment="mxqr"`와 `path.header-pro-suffix[data-wordmark-segment="pro"]`)로 통합했다.
  - 가변 폰트 원본 윤곽선에서 `P`·`R` 왼쪽 기둥 안쪽으로 파고들던 볼 하단 가로획과 `R`의 볼·대각선 다리 교차 구간을 불리언 병합해 내부 자기교차(self-overlap)를 모두 제거했다(`PRO` 전체 윤곽선 수 6개: `P`·`R`·`O` 각각 바깥 시계 방향 1 + 안쪽 반시계 방향 구멍 1).
  - `PRO` 패스 자체에 `fill-opacity="0.5"`를 두고 `css/style.css`의 `.header-pro-suffix`도 `opacity: 0.5` 대신 `fill-opacity: 0.5`를 쓰게 맞춰, 앱 안에서는 중복 곱셈(`0.25`) 없이 `0.5`로 그려지고 마크업만 따로 복사해도 `50%` 농도와 `overflow="visible"`(`Q` 꼬리 `y = 37.99`, `R` 다리 `y = 36.36`)이 그대로 유지된다.
  - 좌우 여백은 표준 워드마크(`viewBox="43 12 214 24"`, 왼쪽 여백 `2.4666` 단위)와 같은 기준선·캡 높이·왼쪽 광학 축(`x = 45.4666`)을 유지하며 오른쪽 여백도 `212 - 209.5321 = 2.4679` 단위로 대칭을 맞췄다. 외부 폰트 네트워크 요청은 없다.

## 2. 커밋과 QA 검증

Windows 로컬 환경(Node `v24.13.1`, npm `11.8.0`, Vitest `5.1.1`, Wrangler `4.168.0`)에서 2026-12-08 KST에 검증했다.

| 단계 | 커밋 SHA | 검증 범위 및 결과 |
| --- | --- | --- |
| 시험 먼저 | `a7fd8037a` | `src/pro-room/__tests__/branding.test.ts`와 `src/core/__tests__/wordmark-q-tail.test.ts` 갱신 후 기존 `index.html`·`css/style.css` 대상 실행: 2파일 13개 중 10개 통과, 새 통합 워드마크 시험 3개 실패 확인. |
| 워드마크 통합 | `20a17cf6c` | `index.html`, `css/style.css`, `THIRD-PARTY-NOTICES.md` 반영 후 단위 시험 4파일(`branding`, `wordmark-q-tail`, `brand-capitalization-guard`, `boot-splash`) 103개 모두 통과, `guard:brand-capitalization`(1,124 파일) 통과. |
| 버전·캐시 갱신 및 로컬 관문 | `3f1961345` | `9.0.857` / `v857` 반영(6파일 7줄). `guard:release-identity`, `guard:sw-cache-version`, `check-resource-ownership`(53 레코드, 478 파일), `typecheck`(19 tsc 프로젝트, 6 Worker 타입), `lint`(`lint:app` + `lint:tooling`, 경고 0), `format:check`, `node --check cloudflare/app-worker.ts`, `guard:developer-api-boundaries`, `guard:d1-migrations`, `guard:ops-drift-contract` 통과. 프로덕션 빌드(`main-C76zF4gR.js` 854.0 KiB / gzip 252.1 KiB, `main-6QwuGDDa.css`), `guard:legacy-tv-build`, `guard:service-worker-build`, `guard:ui-kit-build`, `guard:initial-transfer-budget`, `guard:prod-hooks`, `guard:prod-security`, `guard:sw-app-shell`(96 자산), `check:worker-bundles`(6 Worker dry-run) 통과. 단위 시험 8파일(`branding` 10, `wordmark-q-tail` 3, `boot-splash` 69, `classic-runtime-assets` 52, `toast` 83, `button-label-contract` 20, `claim-bootstrap` 36, `design-system-page-contract` 18) 291개 및 `brand-capitalization-guard` 21개(합계 9파일 312개) 모두 통과. |

### 건너뜀 및 한계

- 로컬 작업 폴더에 남아 있던 git-ignore 과거 홍보·스크래치 폴더(`.workshop/promo/output/archive`, `.workshop/promo/source`, `cloudflare/scratch`)의 Pretendard 사본 때문에 로컬 `guard:font-build`만 중단됐으며, 이번 변경은 폰트 파일이나 `@font-face` 규칙을 건드리지 않는다(깨끗한 체크아웃에서 돌리는 PR CI에서 전체 `build:checked`와 2-샤드 전체 단위 시험, critical 브라우저 관문을 다시 검증한다).
- 실제 모바일·데스크톱 기기의 운영 PRO 방 화면 확인은 배포 뒤 확인 항목으로 남긴다. 로컬 및 브랜치 검증은 머지된 `main` 커밋의 exact-SHA CI 후보를 대신하지 않는다([릴리스 절차](../hotfix-procedure.md)).

## 3. 호환성과 되돌리기

- 신규 npm 의존성, D1 스키마, 비밀, 바인딩, 계약 표지, 서버 메시지, 번역 키, 최소 App 빌드 바닥(`851`) 변경이 없다.
- 되돌리기가 필요하면 `9.0.858` / `v858` 이상으로 앞으로 고치거나, 배포 전 checkpoint의 직전 App 버전으로 `app` 단독 롤백할 수 있다(`851` 바닥 경계를 건너지 않음).
