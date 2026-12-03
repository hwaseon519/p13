# Implementation Plan: 맞춤 하루코스 2차 개선

**Branch**: `002-day-course-improvements` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)
**Input**: `specs/002-day-course-improvements/spec.md`, `design/2차 요구사항.md`, 1차 구현 코드(`backend/`, `frontend/`)와 1차 계획 문서(`specs/001-custom-day-course/`)

## Summary

1차 서비스(서울 9개 구, 조건 입력 → 생성 → 수정·예약 → 재구성 → 평가)를 **고쳐 쓰는 방식**으로 2차 요구사항 R2-1 ~ R2-13을 더한다. 새 모듈을 따로 세우지 않고 기존 라우트·서비스·화면에 기능을 넣는다. 공통 규칙(G4 검증, 변경 이력, 영향 코스 알림, 중복 판정, 게이트 표시)은 1차 함수를 재사용한다.

DB는 1차 테이블에 컬럼·행을 **추가만** 하고 새 표 3개를 만든다. 모든 마이그레이션은 다시 실행해도 안전하게 쓰고, 팀 DB 적용 전 백업과 테스트 DB 선적용을 거친다. 외부 연동(기상청 예보, 카카오 지도, 관광공사 사진)은 1차 어댑터 구조를 따라 키가 없거나 장애가 나도 핵심 기능이 동작하게 한다.

## Technical Context

**Language/Version**: TypeScript 5.x, Node.js (1차와 같음. 22 LTS 전환 권장은 1차 research R1 그대로)
**Primary Dependencies**: 1차 그대로(Vue 3.4+, Vite 5, Pinia 2, Vue Router 4 / Express 4, mysql2 3, zod 등). **추가**: `csv-parse`(백엔드, 일괄 등록), 카카오맵 Web SDK(프런트엔드, 런타임에 스크립트로 로드, npm 의존성 아님)
**Storage**: MariaDB 12.1, 팀 DB `ABC9pioneer13`. SQL 직접 작성. 마이그레이션 030~038 추가([data-model.md](./data-model.md))
**Testing**: Vitest, Supertest, Playwright(+ 모바일 프로젝트), axe. 통합 테스트는 `docker-compose.test.yml` MariaDB에서만
**Target Platform**: 1차와 같음 — `check_project.sh`로 프런트엔드 9513(브라우저 단일 출처, `/api` 프록시)과 백엔드 9533 실행, 도메인 p13.sumzip.com
**Project Type**: Web application (frontend + backend)
**Performance Goals**: 1차 SC-002(생성 95% 30초) 유지, SC-207(대시보드 기간 변경 5초), SC-209(장소 변경 5분 내 반영)
**Constraints**: 1차 회귀 없음(RG-01~27), 기존 데이터 보존(추가 전용 스키마 변경), WCAG 2.1 AA, SD_04 토큰, 비밀 정보는 `.env`만, Homebrew mysql 금지, 팀 DB에서 테스트 금지
**Scale/Scope**: 요구사항 13개(R2), FR 70개, 화면 변경 8개 + 신규 관리자 화면 4개, 새 표 3개, 공개 목표 17개 시·도 각 1곳 이상(지역당 장소 30곳 이상)

미해결 항목 없음. 외부 서비스 수치(쿼터, 이미지 이용 유형)는 [research.md](./research.md)에 "확인 필요"로 남기고 구현 직전에 공식 콘솔에서 확인한다.

## Constitution Check

`.specify/memory/constitution.md`가 없어 1차와 같이 설계 문서의 원칙을 임시 게이트로 쓴다. 2차 전용 게이트 3개를 더했다.

| 임시 게이트 | 출처 | 설계 전 | 설계 후 |
|---|---|---|---|
| 게이트 차단은 버튼 비활성, 사유, 해제 방법으로 표현 | SD_02 U1, CLAUDE.md | 통과 | 통과: 새 차단(코스 삭제, 수정 불가 카드, 장소 입력 오류, 준비 중 시·도)도 1차 `GateBlock`/비활성 버튼 규칙 사용 |
| 해제 주체가 아니면 해제 수단 없음 | SD_02 U5 | 통과 | 통과: 관리자 기능은 권한 검사 후에만 노출 |
| 유도값은 저장하지 않고 한 곳에서 계산 | SD_03 §1 | 통과 | 예외 1건: 방문 시각 저장(Complexity Tracking). 누적 비용·1인 금액·대시보드는 저장하지 않음 |
| 임계값을 지어내지 않음 | SD_03 §1 | 통과 | 통과: 2차 기준값은 `app_setting`(037)으로 분리 |
| 요구사항 역추적 | SD_01 | 통과 | 통과: 계약의 `x-fr`, 아래 모듈 표 |
| 비밀 정보 비노출 | CLAUDE.md | 통과 | 통과: 새 키 2개는 `.env`/`.env.local`만, 예시 파일엔 이름만 |
| **(2차) 1차 회귀 없음** | spec RG-01~27 | 통과 | 통과: 1차 테스트 무수정 원칙, 예외 1건 기록 |
| **(2차) 기존 데이터 보존** | 사용자 요구 | 통과 | 통과: 추가 전용 마이그레이션, NULL만 보정, 백업·테스트 DB 선적용 |
| **(2차) 스키마 변경 시 문서 동시 수정** | CLAUDE.md | 통과 | 통과: data-model.md와 마이그레이션을 같은 작업 단위로 |

위반 없음.

## Project Structure

### Documentation

```text
specs/002-day-course-improvements/
├── spec.md
├── plan.md                 # 이 문서
├── research.md
├── data-model.md           # 마이그레이션 030~038, 보존·되돌리기
├── quickstart.md           # 팀 DB 마이그레이션 절차, 시나리오 18~42
├── contracts/openapi-v2.yaml   # 1차 계약에 대한 변경분
└── checklists/requirements.md
```

### Source Code (고칠 파일과 새 파일)

`(수정)`은 1차 파일, `(신규)`는 새 파일이다.

```text
backend/
├── migrations/
│   └── 030~038_*.sql                         (신규) data-model.md §1
├── scripts/
│   ├── backfill-spot-times.ts                (신규) 1차 코스 방문 시각 보정
│   └── prepare-tourapi.ts                    (신규) 관광정보 → 일괄 등록 CSV 초안
├── package.json                              (수정) csv-parse, backfill/prepare 스크립트
├── .env.example                              (수정) KMA_SERVICE_KEY, WEATHER_PROVIDER=kma 설명
└── src/
    ├── config/env.ts                         (수정) WEATHER_PROVIDER에 kma, KMA_SERVICE_KEY
    ├── lib/kma-grid.ts                       (신규) 위경도 → 기상청 격자
    ├── adapters/
    │   ├── index.ts                          (수정) kma 선택
    │   ├── weather/types.ts                  (수정) precipType, precipFromMinute, part, 시나리오 snow/mixed
    │   ├── weather/simulator.ts              (수정) snow/mixed 시나리오
    │   ├── weather/kma.ts                    (신규) 단기·중기예보 어댑터 + 캐시
    │   └── recommendation/rule.ts, claude.ts (수정) 눈 처리, 학습 취향 근거 문장
    ├── gates/g0.ts                           (수정) district·공개 지역만 허용
    ├── modules/
    │   ├── regions/regions.routes.ts         (수정) 공개 district 필터, parent 정보, /regions/provinces
    │   ├── regions/admin.routes.ts           (신규) /admin/regions*
    │   ├── courses/planner.ts                (수정) 시각 결과를 저장용으로 반환
    │   ├── courses/generate.service.ts       (수정) 시각·강수 저장
    │   ├── courses/version.service.ts        (수정) 새 버전에 시각 저장
    │   ├── courses/courses.routes.ts         (수정) detailOf 확장, saved 필터, 삭제 코스 404
    │   ├── courses/library.service.ts        (신규) 저장·저장 취소·삭제 규칙
    │   ├── courses/alternatives.service.ts   (수정) indoorOnly, travelDiffMinutes
    │   ├── disruptions/detect.ts, propose.service.ts (수정) 눈 = 날씨 악화
    │   ├── reviews/learning.ts, reviews.service.ts   (수정) 가중치 변화(tasteChanges) 반환
    │   ├── dashboard/dashboard.routes.ts     (수정) /admin/dashboard 추가(공개 overview 유지)
    │   ├── places/place-change.service.ts    (수정) 검증·이력·알림을 관리자 경로와 공유하도록 분리
    │   ├── places/admin.routes.ts            (신규) /admin/places* (GET은 accounts.routes에서 이동, 응답 호환)
    │   ├── places/import.service.ts          (신규) CSV 파싱·검증·확정
    │   ├── auth/withdraw.service.ts          (수정) member_course_state 삭제
    │   └── rbac/permissions.ts               (수정) place:manage_all, region:manage
    ├── jobs/index.ts                         (수정) 미리보기 작업 만료
    └── app.ts                                (수정) 새 라우터 연결
└── tests/integration/                        (신규) region-v2, course-times, library, weather-v2,
                                                     admin-dashboard, admin-places, place-import, admin-regions

frontend/
├── .env.example                              (신규) VITE_KAKAO_MAP_KEY 이름만
├── playwright.config.ts                      (수정) 모바일 프로젝트 3개
└── src/
    ├── styles/tokens.css, base.css, components.css (수정) 모바일 규칙, 슬로건 크기 토큰
    ├── api/types.ts, endpoints.ts            (수정) 2차 필드·경로
    ├── lib/kakao-map.ts                      (신규) SDK 동적 로드, 실패 처리
    ├── lib/permissions.ts, lib/nav.ts        (수정) 새 권한, 관리자 메뉴
    ├── router/index.ts                       (수정) /admin/dashboard, /admin/places(+import), /admin/regions
    ├── components/
    │   ├── CourseCard.vue                    (수정) 시각·대기·누적 비용·사진·"이 장소 바꾸기"·실내 대체
    │   ├── BudgetBar.vue                     (수정) 1인 금액
    │   ├── LegRow.vue                        (유지)
    │   ├── CourseMap.vue                     (신규) 번호 표시·동선·대체 안내
    │   ├── WeatherSummary.vue                (신규)
    │   ├── MobileSummaryBar.vue              (신규)
    │   ├── PlacePhoto.vue                    (신규) 지연 로드, 기본 그림, 출처
    │   ├── SaveCourseButton.vue              (신규)
    │   ├── RegionPicker.vue                  (신규) 시·도 → 시·군·구 2단계
    │   ├── charts/LineChart.vue, BarChart.vue (신규) SVG + 표 보기
    │   └── AppModal.vue                      (수정) 모바일 하단 시트 기본
    └── views/
        ├── HomeView.vue                      (수정) 슬로건·설명 문구
        ├── courses/CourseNewView.vue         (수정) RegionPicker 사용(regionCode 값·임시저장 형식 유지)
        ├── courses/CourseResultView.vue      (수정) 시각표·지도·날씨·저장·삭제·상세 창 항목
        ├── courses/MyCoursesView.vue         (수정) 전체/저장한 코스 탭, 삭제
        ├── ModifyView.vue                    (수정) ?spot=&indoor= 로 대안 바로 열기
        ├── ReviewView.vue                    (수정) 취향 변화·동의 안내
        └── admin/DashboardView.vue, PlacesView.vue, PlaceImportView.vue, RegionsView.vue (신규)
└── tests/e2e/mobile-layout.spec.ts           (신규)

.gitignore                                    (수정) backups/
```

**Structure Decision**: 1차 `frontend/`·`backend/` 분리와 도메인 모듈 구조를 그대로 쓴다. 새 기능은 가장 가까운 기존 모듈에 넣고(예: 코스 저장은 `courses/`, 관리자 장소는 `places/`), 1차의 검증·이력·알림 함수를 호출해 규칙을 한 곳에 둔다.

## 요구사항과 모듈 대응

| R2 | FR | 백엔드 | 프런트엔드 | DB |
|---|---|---|---|---|
| R2-1 | FR-211~213 | — | HomeView, tokens.css | — |
| R2-2 | FR-221~226 | regions.routes, g0, routing(1차 추정 유지) | RegionPicker, CourseNewView | 030 |
| R2-3 | FR-231~235 | courses.routes `detailOf` | CourseCard, BudgetBar, MobileSummaryBar | — (계산) |
| R2-4 | FR-241~244 | alternatives.service | CourseCard, ModifyView | — |
| R2-5 | FR-251~256 | planner, generate/version.service, detailOf | CourseCard, CourseMap, LiveView | 032 + 보정 |
| R2-6 | FR-261~264 | detailOf(placeSummary 확장) | PlacePhoto, 상세 창 | 031 |
| R2-7 | FR-271~276 | library.service, courses.routes | SaveCourseButton, MyCoursesView | 034 |
| R2-8 | FR-281~286 | weather/kma, simulator, rule, detect, propose | WeatherSummary, CourseCard | 033 |
| R2-9 | FR-291~294 | learning, reviews.service, rule(근거) | ReviewView, 결과 근거 | — |
| R2-10 | FR-301~305 | — | 공통 CSS, AppModal, playwright | — |
| R2-11 | FR-311~317 | dashboard.routes | DashboardView, charts | 038 인덱스 |
| R2-12 | FR-321~329 | places/admin.routes, place-change.service, import.service | PlacesView, PlaceImportView | 031, 036 |
| R2-13 | FR-331~335 | regions/admin.routes | RegionsView | 030, 035, 038 뷰 |

## 핵심 설계 결정

- **응답 호환**: 1차 응답 필드는 이름·의미를 바꾸지 않고 필드만 더한다. 지역 목록은 같은 경로에서 공개 district만 돌려준다(1차 데이터는 모두 공개 district라 결과가 같다).
- **방문 시각**: 새 코스는 저장 시점에 고정하고, 1차 코스는 보정 스크립트로 채운다. 보정 전에도 조회 시 계산값을 돌려 화면이 깨지지 않는다(data-model §2.3).
- **눈 처리**: 추천·변동 감시에 넘기는 `rain` 불리언을 "비 또는 눈"으로 정의해 1차 호출부를 그대로 둔다. 강수 형태는 표시와 기록에만 더한다.
- **관리자 장소 변경**: 매장 수정 서비스의 검증·이력·알림을 분리해 재사용한다. 관리자 변경은 가격 급변 검수를 거치지 않는다(관리자가 검수자). 삭제는 비활성화.
- **일괄 등록**: 업로드 → 메모리 파싱 → 미리보기 작업 저장 → 확정 시 오류 없는 행만 한 트랜잭션. 원본 파일은 저장하지 않는다.
- **코스 삭제**: `member_course_state`로 숨김만 한다. 1차 `course.discarded_at`(제안 거부용)은 쓰지 않는다.
- **지도**: 결과 화면에서만 SDK를 동적 로드한다. 실패는 컴포넌트 안에서 처리해 다른 기능에 영향을 주지 않는다.
- **사진**: URL과 출처·이용 유형만 저장하고 원본 비율 그대로 표시한다(공공누리 3유형 변경 금지 대응).
- **대시보드**: 요청마다 SQL 집계, 개인 식별 필드는 쿼리 단계에서 선택하지 않는다.

## 구현 순서

각 단계 끝에 1차 테스트 전체와 그 단계의 2차 테스트를 테스트 DB에서 돌린다.

1. **기반** — `.gitignore`에 `backups/`, 마이그레이션 030~038과 data-model 동기화, 보정 스크립트, 권한 키, 환경 변수 스키마, 시뮬레이터 snow/mixed. 테스트 DB에서 1차 테스트 통과 확인.
2. **P1 데이터 운영** (US3, US10) — 관리자 장소 관리(R2-12, 일괄 등록 포함), 추천 지역 관리(R2-13).
3. **P1 사용자** (US1, US2) — 지역 2단계 선택과 전국 생성(R2-2), 방문 시각·누적 비용·1인 금액·모바일 요약(R2-3, R2-5 시각), 지도(R2-5).
4. **P2** (US4~US9) — 장소 상세·사진(R2-6), 카드에서 바로 변경(R2-4), 날씨 실연동·눈(R2-8), 코스 저장·삭제(R2-7), 홈 슬로건(R2-1), 모바일 전반(R2-10).
5. **P3** (US11, US12) — 평가 반영 표시(R2-9), 관리자 대시보드(R2-11).
6. **데이터 준비와 공개** — TourAPI 초안 CSV, 운영자 보완·일괄 등록, 17개 시·도 공개 지역 확보(SC-201).
7. **배포** — quickstart 3절(백업 → 충돌 점검 → 테스트 DB → 팀 DB 마이그레이션·보정 → `--no-migrate` 재시작), 시나리오 1~42 확인.

## 위험

| 위험 | 영향 | 대응 |
|---|---|---|
| `check_project.sh restart`가 자동 마이그레이션 | 백업 전에 팀 DB 스키마 변경 | 배포 절차에서 `--no-migrate` 사용, quickstart에 명시. 필요하면 스크립트에 2차 마이그레이션 감지 시 확인 메시지 추가 |
| 마이그레이션 중간 실패(트랜잭션 없음) | 일부만 적용 | 모든 문장 재실행 안전, 테스트 DB 선적용, 백업 복원 |
| 시·도 코드 충돌 | INSERT IGNORE로 건너뛰어 상하 관계 오류 | 적용 전 충돌 점검 쿼리(quickstart 3절 2단계) |
| 지역별 장소 데이터 부족 | SC-201 미달, 서울 밖 G0 반복 | 공개는 기준 충족 지역만(R2-13). TourAPI 초안 + 운영자 보완. 데이터 작업량(17곳 × 30곳 이상)을 일정에 별도 반영 |
| 맛집·카페 가격·영업시간 정확도 | 예산·영업 조건 오차 | 30일 미갱신 경고(1차 FR-079) 유지, 제휴매장·운영자 갱신 |
| 기상청 트래픽 한도(개발계정 10,000) | 한도 초과 시 날씨 미반영 | (격자, 발표 시각) 캐시, 운영계정 전환, 실패 시 1차처럼 미반영 표시 |
| 카카오 지도 쿼터·도메인 불일치 | 지도 미표시 | 1차 앱 재사용(무료 쿼터), 도메인 정확 등록, 대체 안내 |
| 사진 이용 조건 | 저작권 문제 | 출처·이용 유형 필수, 유형 모르면 미사용, 원본 비율 표시 |
| 권한 추가로 1차 테스트 기대값 변경 | RG-27 | 예외 1건으로 기록(아래), 다른 1차 테스트는 무수정 |
| 1차 코스 시각 보정의 근사 | 지난 코스 시각이 실제와 다를 수 있음 | 대기 없이 계산, 보정 코스 표시는 "예상" |
| 관리자 대량 비활성화 | 다수 코스에 알림 폭주 | 1차 알림 중복 방지(FR-050) 유지, 일괄 등록은 신규만(비활성화는 단건) |

## Complexity Tracking

| 항목 | 필요한 이유 | 단순한 대안을 택하지 않은 이유 |
|---|---|---|
| 방문 시각 저장(유도값) | FR-251: 다시 열어도 같은 시각. 장소 영업시간이 바뀌면 재계산 값이 달라짐 | 조회 시 계산만 하면 지난 코스 시각이 바뀜 |
| 새 표 3개 | 저장·삭제(버전 무관 상태), 지역 변경 기록, 일괄 등록 미리보기 | 코스 행 컬럼은 버전마다 복사 필요, 파일 재업로드는 원본 저장 필요 |
| `csv-parse` 의존성 | 따옴표·줄바꿈이 있는 CSV를 안정적으로 처리 | 직접 구현은 오류 위험 |
| 카카오맵 SDK 외부 스크립트 | FR-253 지도 동선 | 지도 라이브러리 + 타일 서버는 정책·품질 검토 부담이 더 큼 |
| 1차 테스트 수정 1건 (`frontend/src/tests/permissions.spec.ts`) | 운영자 권한 목록에 `place:manage_all`, `region:manage` 추가 시 정확 비교 기대값이 바뀜 | 기존 권한(`account:manage`)을 장소·지역 관리에 재사용하면 권한의 의미가 섞여 1차 RBAC 원칙에 어긋남. 기대값에 두 항목만 더하고 나머지 단언은 그대로 둔다 |
