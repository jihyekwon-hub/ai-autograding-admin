# CLAUDE.md

AI 자동채점 서비스의 운영자용 Admin 프론트엔드 **Reference UI 프로토타입**이다. 백엔드·API·DB·인증은 없고 모든 데이터는 `src/data/`의 mock 데이터와 클라이언트 메모리 상태로 동작한다(새로고침 시 초기화). 이 저장소는 OpenAI Codex와 Claude Code가 함께 사용한다.

## 명령어

패키지 매니저는 **pnpm**이다(`pnpm-lock.yaml`, Vercel 빌드 기준). npm/yarn으로 lock 파일을 만들지 않는다. Node는 `24.x`.

```bash
pnpm install
pnpm run dev       # http://localhost:5173
pnpm run build     # tsc -b && vite build
pnpm run lint      # eslint .
```

테스트 프레임워크는 아직 없다. 변경 후에는 최소한 `pnpm run build`와 `pnpm run lint`가 통과해야 한다.

사용자 PC는 회사 보안 규정상 Node.js를 설치할 수 없다. Claude Code는 로컬에서 Node/pnpm을 설치·실행하지 않고, 브랜치를 push한 뒤 Vercel Preview 빌드(`tsc -b && vite build`)와 Preview URL 화면으로 검증한다(lint는 로컬에서 실행되지 않음).

기준설정 화면(구 운영기준 설정, `/standards`. 표 왼쪽 영역 제목은 '배정기준설정')은 배정을 자동배정/검수배정/채점배정으로 표기하지만(`resultLabels`), 데이터 값(`RuleResult`)과 다른 화면은 자동확정/검수후확정/채점센터를 유지한다. 운영기준은 진도번호마다 배정 여러 개 + 배정별 LP 범위(`ProgressSetting = { 자동확정?: { lpMin, lpMax }, ... }`, lpMin 초과 ~ lpMax 이하, 정답/오답 구분 없음, 배정끼리 겹치면 저장 불가)이며, 진도번호 답안은 LP 분포 mock(`progressResults.ts` `assignmentShares`)으로 범위별 배정에 나뉜다. 선택한 범위 밖 답안과 배정이 없는 진도번호는 채점센터(프로토타입 규칙, 확정 필요). 샘플은 10개 단위 구간마다 자동(자동+검수+채점)·검수(검수+채점)·채점 조합을 둔다. 진도번호별 처리결과·오류율 mock은 `data/progressResults.ts`(국어만 약 1.1%로 관리 기준 1%를 조금 넘고, 국어 2A·B1 일부 진도번호가 특히 높음). 대시보드 전체 = AI 자동채점 + 채점센터 + 필터링이다. 필터링은 제출량에 `getFilteredShare`(performance.ts) 비율을 곱해 먼저 빼고, 과목별 처리 구성·상세 팝업에도 필터링 구간을 함께 표시한다(진도번호 목록은 필터링 없음). 대시보드는 단계별 제출량(진도번호 제출량 합)에서 필터링을 뺀 처리량을 진도번호 처리결과의 배정별 장 수 비중(LP 범위로 나뉨)으로 나눠 자동확정/검수후확정/채점센터를 만들고(기준설정 저장 시 바로 반영), 오류율은 검수배정 진도번호의 오류율로 계산한다(`buildSubjectStats`). 집계 함수와 타입은 `data/dashboardStats.ts`에 있다. 수정내역 mock(`data/errors.ts` `getMonthCorrections`)은 같은 집계의 단계별 수정 장수(초기 배정기준)만큼 답안을 만들고 답안마다 수정 문항 1~2개를 둬서, 수정내역 건수(문항) ≥ 대시보드 수정 장수(답안)가 되게 한다. 과목 막대(오류율·처리 구성)를 누르면 상세 팝업이 뜨고, [기준설정에서 보기]는 `StandardsLinkState`(location.state)로 과목·단계·기간·정렬(`sortKey`)을 넘긴다. 다운로드는 외부 라이브러리 없이 `utils/xlsx.ts`로 .xlsx를 만든다.

## 기술 스택

- React 19 + TypeScript 5.9 (strict, `noUnusedLocals`/`noUnusedParameters`)
- Vite 8, react-router-dom 7 (`BrowserRouter`), lucide-react 아이콘
- UI·차트 라이브러리 없음: 차트는 SVG/CSS로 직접 구현
- 스타일은 단일 전역 파일 `src/styles/global.css` (`:root`의 `--font-size-*`, `--font-weight-*`, 색상 토큰 사용)
- 배포: Vercel (`vercel.json`, SPA rewrite)

## 구조

```
src/
  App.tsx                 라우트 정의 (AdminLayout 하위)
  layouts/AdminLayout.tsx 사이드바 메뉴(navigation 배열) + 상단바
  contexts/               전역 상태 — Provider(.tsx)와 store(.ts: createContext + useXxx 훅) 분리
    AdminDataProvider / adminStore     운영기준(ruleSettings: 과목|단계 → 진도번호 → { 배정, LP 범위 }), 이력(history, addHistory)
    ReviewerProvider / reviewerStore   검수교사 목록(reviewers)
  data/                   mock 데이터와 도메인 타입
    curriculum.ts         과목·단계·진도번호(1~200), TODAY, MONTH_START
  pages/                  화면 컴포넌트 (named export: `export function XxxPage`)
  specs/                  화면설계서 데이터 (화면별 명세, 데이터 사전, 데이터 흐름, 미결 이슈)
```

| 메뉴 | 경로 | 페이지 | 명세 |
|---|---|---|---|
| 대시보드 | `/dashboard` | DashboardPage | dashboardSpec |
| 기준설정 | `/standards` | OperationRulePage | standardsSpec |
| 수정내역 | `/review-status` | ReviewStatusPage | reviewStatusSpec |
| 화면설계서 (개발 Reference) | `/screen-spec` | ScreenSpecPage | specs/index.ts |

데이터 흐름: 배정기준 저장 시 Context 상태를 갱신하고 `addHistory`로 이력을 남긴다(이력관리·검수교사 관리·실적관리 화면은 삭제되어 이력은 Context에만 쌓인다). 검수교사 목록(ReviewerContext)은 수정내역 화면의 교사명 표시에 쓴다.

## 반드시 지킬 규칙

1. **화면설계서와 DOM이 연결되어 있다.** `src/specs/*Spec.ts`의 각 항목은 `selector`(예: `.dashboard-split-panel:nth-child(1) .kpi-card:nth-child(1)`)로 실제 페이지 요소를 가리키고, ScreenSpecPage가 이를 `querySelector`로 찾아 마커를 그린다. 페이지의 className·요소 순서·구조를 바꾸면 해당 spec의 selector를 함께 갱신하고, 기능·규칙이 바뀌면 spec 내용(businessRules, validation 등)도 갱신한다.
2. 새 화면을 추가하면 `App.tsx` 라우트, `AdminLayout`의 `navigation`, `specs/common.ts`의 `screenMetadata`, `specs/index.ts`, `ScreenSpecPage`의 `previewComponents`, `specs/types.ts`의 `ScreenKey`를 모두 맞춘다.
3. 과목·단계·진도번호 목록은 `data/curriculum.ts`만 기준으로 사용한다(하드코딩 금지).
4. 기준일은 `TODAY`(현재 2026-12-04)/`MONTH_START` 상수를 사용한다. 기존 코드에 남아 있는 하드코딩 날짜(`history.ts`의 `'2026-11-16 13:20'` 등)는 손댈 때 상수로 정리한다. 대시보드는 기준월 선택(기준일이 속한 해 1월~기준일이 속한 달)으로 월 단위 집계하며, 제출량 원천은 `data/submissionProfile.ts`(실제 진도별 제출장수 분포·규모를 참고하고 진도번호 값에 ±15% 노이즈를 섞은 mock, 공개 저장소라 실데이터를 그대로 두지 않는다)이고 `progressResults.ts`가 이를 요일 비중으로 날짜에 나눈다. 진도번호 처리결과와 대시보드가 같은 장 수 규모다(월 약 809만 장). 실적관리 화면은 대시보드로 합치기 위해 삭제했다(`/performance`는 대시보드로 리다이렉트). 수정내역과 기준설정 처리결과조회도 기준월 단위로 조회한다(기준월 드롭다운은 고르면 바로 반영). 기준월 선택지·표기는 `curriculum.ts`의 `monthOptions`/`monthLabel`/`CURRENT_MONTH`를 공용으로 쓴다.
5. CSS는 단일 전역 파일이므로 페이지 접두어 클래스(`dashboard-*`, `operation-*`, `review-status-*`, `screen-spec-*`)를 사용하고, 공용 클래스 수정 시 다른 페이지 영향을 확인한다. 글자 크기·굵기는 토큰 변수를 사용한다.
6. 반응형(모바일 사이드바 포함)을 깨뜨리지 않는다.

## 코딩 스타일

- 작은따옴표, 세미콜론 없음, 2칸 들여쓰기
- UI 문구·도메인 리터럴 타입은 한국어(`'자동확정' | '검수후확정' | '채점센터'` 등)
- 숫자 표기는 `new Intl.NumberFormat('ko-KR')`
- 필터 화면은 `draft` 상태 → [조회] 버튼 → `applied` 상태 패턴을 따른다
- 표 자체를 거르는 경우 엑셀형 열 필터 공용 컴포넌트 `components/ColumnFilter.tsx`를 쓴다(수정내역·기준설정 화면)
- 일부 페이지는 여러 문장을 한 줄에 압축해 작성되어 있다. 새 코드는 읽기 쉽게 풀어 쓰되, 관련 없는 기존 코드를 일괄 재포맷하지 않는다(diff 최소화)

## Git 작업

- `main`은 GitHub `origin/main`과 동기화되어 있고 Vercel 배포와 연결될 수 있다. 기능 단위 브랜치(`feature/...`, `fix/...`)에서 작업하고 PR로 병합한다.
- Codex와 병행 작업하므로 작업 시작 전 원격 최신 상태를 확인한다.
- 사용자 요청 없이 commit/push하지 않는다.

## 알려진 이슈 / 미사용 코드

- `src/data/mockData.ts`, `src/types/dashboard.ts`, `src/pages/PlaceholderPage.tsx`는 현재 어디서도 사용하지 않는다(README의 mockData 설명은 오래된 내용).
- 배정기준설정 화면의 편집 내용(draft)은 페이지 상태라, 저장하지 않고 다른 메뉴로 이동하면 사라진다(이탈 경고 없음).
- 운영 정책 미결 사항은 `src/specs/overview.ts`의 `openIssues` 참고.
