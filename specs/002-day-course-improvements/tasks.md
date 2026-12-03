# Tasks: 맞춤 하루코스 2차 개선

**Input**: `specs/002-day-course-improvements/`의 plan.md, spec.md, data-model.md, contracts/openapi-v2.yaml, research.md, quickstart.md
**Prerequisites**: plan.md, spec.md (필수), research.md, data-model.md, contracts/ (사용)
**선행 상태**: 1차 구현(`specs/001-custom-day-course/tasks.md`)이 `main`에 있고 1차 자동 테스트가 통과한다.

**Tests**: spec은 TDD를 요구하지 않는다. 다만 plan.md와 quickstart.md가 자동 검증(1차 테스트 전체 + 2차 통합 테스트 + 모바일 점검)과 시나리오 18~42를 **완료 기준**으로 정했고, spec RG-27이 1차 회귀 방지를 요구한다. 그래서 스토리마다 테스트 작업을 넣었다. 테스트는 구현 전에 작성해 실패를 확인한 뒤 구현한다.

**Organization**: spec.md의 사용자 스토리(US1~US12)별 단계로 나눴다. 단계 순서는 spec 우선순위(P1 → P2 → P3)를 따른다. 각 작업 끝의 `〔R2-n · FR-xxx〕`가 근거다. 1차 회귀 방지 조건은 `RG-nn`으로 함께 적었다.

## Format: `[ID] [P?] [Story] 설명 〔근거〕`

- **[P]**: 병렬 가능 (다른 파일이고 미완료 작업에 의존하지 않음)
- **[Story]**: 소속 사용자 스토리 (US1~US12). Setup·Foundational·Polish에는 없음
- 경로는 저장소 루트(`/Users/pioneer13/Project2602mis`) 기준이다

## 공통 규칙 (모든 작업에 적용)

- 1차 규칙(1차 tasks.md "공통 규칙")을 그대로 따른다: 비밀 정보는 `.env`만, DB CLI는 Docker 컨테이너, 통합 테스트는 `docker-compose.test.yml` MariaDB만(팀 DB `ABC9pioneer13`에서 테스트 금지), SQL 직접 작성·파라미터 바인딩, `GateError`/`GateBlock` 표시 규칙, `tokens.css` 토큰만 사용.
- **1차 응답 필드는 이름·의미를 바꾸지 않고 필드만 더한다.** 계약은 `contracts/openapi-v2.yaml`(변경분)과 1차 `contracts/openapi.yaml`을 함께 따른다.
- **마이그레이션은 추가 전용·재실행 안전**(`IF NOT EXISTS`, `INSERT IGNORE`, `WHERE ... IS NULL`)으로 쓰고, 고칠 때 `data-model.md`를 같은 작업에서 고친다.
- **1차 테스트 파일은 고치지 않는다.** 예외는 T017의 `frontend/src/tests/permissions.spec.ts` 1곳뿐이다(plan.md Complexity Tracking).
- 차단·비활성 버튼은 사유와 해결 방법을 함께 표시한다(1차 FR-091, RG-23).

---

## Phase 1: Setup (공유 준비)

**Purpose**: 의존성, 환경 변수, 테스트 도구, 1차 기준선

- [X] T001 루트 `.gitignore`에 `backups/` 추가. `git check-ignore backups/x.sql`로 제외되는지 확인 〔공통: 데이터 보존 — data-model 원칙 5, quickstart 3절〕
- [X] T002 `backend/package.json`에 `csv-parse` 의존성과 스크립트 `backfill:spot-times`(`tsx scripts/backfill-spot-times.ts`), `prepare:tourapi`(`tsx scripts/prepare-tourapi.ts`) 추가, `npm install`로 `package-lock.json` 갱신 〔R2-12 · FR-328, FR-329 / R2-5 · FR-251〕
- [X] T003 [P] `backend/src/config/env.ts`의 `WEATHER_PROVIDER` enum에 `kma` 추가, `KMA_SERVICE_KEY`(선택, 문자열) 추가. `kma`인데 키가 없으면 시작 시 경고만 하고 시뮬레이터로 대체. `backend/.env.example`에 키 **이름만** 추가 〔R2-8 · FR-281, FR-285〕
- [X] T004 [P] `frontend/.env.example`(신규, 이름만 `VITE_KAKAO_MAP_KEY=`)과 `frontend/src/env.d.ts`의 `ImportMetaEnv`에 `VITE_KAKAO_MAP_KEY?: string` 추가 〔R2-5 · FR-253〕
- [X] T005 [P] `frontend/playwright.config.ts`에 프로젝트 3개 추가: `iPhone 13`, `Pixel 7` 장치 프로필, `mobile-360`(viewport 360×740). 1차 데스크톱 프로젝트는 그대로 〔R2-10 · FR-305〕
- [X] T006 [P] 1차 기준선 기록: 테스트 DB에서 `backend npm test`, `frontend npm test && npm run test:e2e`를 실행해 통과 수·실패 수를 `specs/002-day-course-improvements/baseline.md`에 적는다. 실패가 있으면 2차 작업 전에 원인을 기록한다 〔RG-27〕

---

## Phase 2: Foundational (모든 스토리의 전제)

**Purpose**: 스키마(030~038), 권한 키, 공통 테스트 픽스처. **이 단계가 끝나야 스토리 작업을 시작한다.**

- [X] T007 `backend/migrations/030_region_hierarchy.sql` 작성: region에 `level`, `is_open`, `center_lat/lng`, `sort_order` 추가, `chk_region_level`, 시·도 17행 `INSERT IGNORE`, 서울 9개 구 `parent_code='seoul'`·중심 좌표 보정(NULL만), `fk_region_parent`. 내용은 data-model.md §2.1 그대로 〔R2-2 · FR-221, FR-222 / R2-13 · FR-331〕
- [X] T008 [P] `backend/migrations/031_place_photo.sql` 작성: place에 `photo_url/photo_source/photo_license`, `chk_place_source`에 `admin`·`tourapi` 추가, `chk_place_photo` (data-model §2.2) 〔R2-6 · FR-261 / R2-12 · FR-321, FR-328〕
- [X] T009 [P] `backend/migrations/032_course_spot_times.sql` 작성: course_spot에 `arrive_time/start_time/end_time` (data-model §2.3) 〔R2-5 · FR-251〕
- [X] T010 [P] `backend/migrations/033_course_weather.sql` 작성: course에 `precip_type/precip_from/precip_part`, CHECK 2개, 기존 행 보정 UPDATE(NULL만) (data-model §2.4) 〔R2-8 · FR-281, FR-284〕
- [X] T011 [P] `backend/migrations/034_member_course_state.sql` 작성: `member_course_state` 표와 `ix_mcs_saved` (data-model §3.1) 〔R2-7 · FR-271, FR-273, FR-274〕
- [X] T012 [P] `backend/migrations/035_admin_audit_log.sql` 작성: `admin_audit_log` 표 (data-model §3.2) 〔R2-13 · FR-335〕
- [X] T013 [P] `backend/migrations/036_place_import_job.sql` 작성: `place_import_job` 표, `JSON_VALID` CHECK (data-model §3.3) 〔R2-12 · FR-328, FR-329〕
- [X] T014 [P] `backend/migrations/037_settings_v2.sql` 작성: `app_setting`에 `import.max_rows`, `import.preview_hours`, `import.max_km`, `weather.cache_minutes`, `weather.short_range_days`, `dashboard.default_days`, `dashboard.top_places`를 `INSERT IGNORE` (data-model §4) 〔R2-8 · FR-281 / R2-11 · FR-312, FR-315 / R2-12 · FR-329〕
- [X] T015 `backend/migrations/038_views_indexes_v2.sql` 작성: 뷰 `v_region_place_category`, 인덱스 `ix_course_created`, `ix_member_created`, `ix_cr_region` (data-model §5). T007 이후 〔R2-11 · FR-313~315 / R2-13 · FR-331〕
- [X] T016 테스트 DB에서 마이그레이션 검증: 빈 DB에 `npm run migrate`를 **두 번** 실행해 두 번째가 "no pending"이고 오류가 없는지, `schema_migrations`에서 030~038을 지운 뒤 다시 실행해도 성공하는지(재실행 안전) 확인. 이어서 1차 테스트 전체를 실행해 T006 기준선과 같은지 확인. 결과를 `baseline.md`에 덧붙인다 〔RG-26, RG-27 · data-model 원칙 3〕
- [X] T017 권한 키 추가: `backend/src/modules/rbac/permissions.ts`와 `frontend/src/lib/permissions.ts`에 `place:manage_all`(전체 장소 관리·일괄 등록), `region:manage`(추천 지역 관리)를 정의·라벨링하고 `admin` 역할에 부여. `frontend/src/tests/permissions.spec.ts`의 운영자 기대 목록에 이 두 항목**만** 추가(다른 단언은 그대로). 변경 이유를 테스트 파일 주석에 plan.md 참조로 남긴다 〔R2-12 · FR-321 / R2-13 · FR-331 / RG-27 예외〕
- [X] T018 [P] 2차 공통 테스트 픽스처 `backend/tests/helpers-v2.ts`(신규): 테스트용 district `busan-haeundae`(parent `busan`, 공개, 중심 좌표)와 업종별 활성 장소 30곳, 장소가 부족한 공개 district 1곳, 비공개 district 1곳, 운영자·지자체담당자·제휴매장관리자·일반 회원 로그인 도우미. 1차 `helpers*.ts`는 수정하지 않는다 〔R2-2 · FR-223, FR-224 / R2-12, R2-13 (테스트 기반)〕

**Checkpoint**: 스키마 030~038이 테스트 DB에 적용되고 1차 테스트가 기준선과 같다. 스토리 작업을 병렬로 시작할 수 있다.

---

## Phase 3: User Story 1 — 전국 주요 지역에서 하루 코스 받기 (Priority: P1) 🎯 MVP

**Goal**: 시·도 → 시·군·구 2단계로 지역을 골라 서울 밖에서도 1차와 같은 규칙의 코스를 받는다.
**Independent Test**: 테스트 픽스처 `busan-haeundae`에서 코스를 생성해 모든 장소가 그 지역(또는 지정 인근)에 있고 예산·시간·영업 조건을 지키는지, 서울 지역 결과가 1차와 같은지 확인한다(quickstart 시나리오 19~21).

### Tests for User Story 1

- [X] T019 [P] [US1] `backend/tests/integration/region-v2.test.ts`: (1) `GET /regions`가 공개 district만, 1차 필드(`regionCode,name,parentCode,activePlaceCount`) + `parentName,shortName,level` 반환, `?parent=busan` 필터 (2) `GET /regions/provinces` 17행과 `openDistrictCount` (3) 시·도 코드·비공개 지역으로 코스 생성 시 거부 (4) 장소 부족 지역 G0 (5) `busan-haeundae` 코스의 모든 장소 region 일치·예산·영업시간 준수 (6) 교통 정보 장애 시 구간 `isEstimated=true` 〔R2-2 · FR-221~226 / RG-08, RG-10, RG-12〕
- [X] T020 [P] [US1] `frontend/src/tests/region-picker.spec.ts`: 시·도 변경 시 두 번째 선택 초기화, 공개 지역만 표시, `openDistrictCount=0` 시·도 선택 시 "준비 중" 안내와 생성 버튼 비활성 이벤트, 키보드 조작 〔R2-2 · FR-222 / RG-24〕

### Implementation for User Story 1

- [X] T021 [US1] `backend/src/modules/regions/regions.routes.ts`: 목록 쿼리에 `r.level='district' AND r.is_open=TRUE` 조건, 상위 지역 조인으로 `parentName`, `shortName`, `level` 추가, `?parent=` 필터, `GET /regions/provinces`(시·도 17행 + 공개 하위 수, `sort_order` 순) 추가. 1차 필드와 정렬은 유지 〔R2-2 · FR-222, FR-225〕
- [X] T022 [US1] `backend/src/gates/g0.ts`와 코스 생성 입력 검증(`backend/src/modules/courses/courses.routes.ts`의 생성 스키마): 지역이 district이고 공개인지 확인. 시·도·비공개·없는 코드는 1차 "존재하지 않는 지역" G0 형식으로 거부. 기존 코스 조회는 공개 여부와 무관 〔R2-2 · FR-222, FR-224 / R2-13 · FR-332 / RG-08〕
- [X] T023 [US1] 서울 밖 지역 생성 경로 점검: `backend/src/modules/courses/planner.ts`의 후보 조회(`regionScope`)와 `adapters/routing`이 지역 하드코딩 없이 동작하는지 확인하고, 서울 전용 상수가 있으면 지역 중심 좌표(`region.center_lat/lng`)를 쓰도록 고친다. 교통 정보 실패 시 1차 추정값 대체 유지 〔R2-2 · FR-223, FR-226 / RG-10〕
- [X] T024 [P] [US1] `frontend/src/api/types.ts`, `frontend/src/api/endpoints.ts`: `RegionV2`(parentName, shortName, level), `Province` 타입과 `regionApi.provinces()` 추가 〔R2-2 · FR-222〕
- [X] T025 [P] [US1] `frontend/src/components/RegionPicker.vue`(신규): `AppSelect` 두 개(시·도, 시·군·구), `v-model`은 district `regionCode` 하나. 시·도는 저장된 `regionCode`의 `parentCode`로 복원. 하위 공개 지역이 없으면 "아직 준비 중인 지역이에요" 안내와 `blocked` 이벤트 〔R2-2 · FR-222, Edge "시·도에 공개 지역 없음"〕
- [X] T026 [US1] `frontend/src/views/courses/CourseNewView.vue`: 지역 `AppSelect`를 `RegionPicker`로 교체. `form.regionCode`·임시저장(`useDraft`) 형식과 G0 확인 흐름(`checkRegion`)은 그대로. 준비 중 시·도는 생성 버튼 비활성 + 사유 + "다른 시·도를 골라 주세요" 〔R2-2 · FR-222, FR-224 / RG-07, RG-08, RG-23〕

**Checkpoint**: 시나리오 19~21 통과, 1차 시나리오 1~3 결과 동일.

---

## Phase 4: User Story 2 — 결과 화면에서 하루 일정과 예산을 한눈에 확인 (Priority: P1)

**Goal**: 장소별 방문 시각·대기·누적 비용·남은 예산·1인 금액, 지도 동선, 모바일 하단 요약.
**Independent Test**: 1인 기준 3명 코스를 열어 마지막 누적 비용 = 총비용, 앞 장소 종료 + 이동 ≤ 다음 장소 시작, 지도 번호 = 방문 순서, 지도 키 제거 시 대체 안내를 확인한다(시나리오 22, 23).

### Tests for User Story 2

- [X] T027 [P] [US2] `backend/tests/integration/course-times.test.ts`: (1) 새 코스의 모든 spot에 `arriveTime/startTime/endTime/waitMinutes`, 시각 규칙(FR-251 수용 기준) 성립 (2) 같은 코스 재조회 시 같은 값 (3) 장소 변경 후 새 버전 시각 갱신 (4) 시각이 NULL인 1차식 행은 계산값과 `timesEstimated=true` (5) `cumulativeCost/remainingBudget`, 마지막 누적 = 총비용 (6) per_person 3명·총 100,000원 → `perPersonCost=33333` (7) `mapPoints` 순서·좌표 없는 장소 제외 〔R2-3 · FR-231, FR-233, FR-235 / R2-5 · FR-251~253, FR-256〕
- [X] T028 [P] [US2] `backend/tests/unit/backfill-spot-times.test.ts`: NULL 행만 채우고 다른 컬럼 불변, 두 번 실행해도 결과 동일, 대기 없이 계산 〔R2-5 · FR-251 / data-model §2.3, RG-26〕
- [X] T029 [P] [US2] `frontend/src/tests/course-card-v2.spec.ts`: 시각 범위·대기·누적·남은 예산 표시, 초과 시작 장소부터 초과 표시(색+기호+문구), `CourseMap` 키 없음·로드 실패 시 대체 안내 〔R2-3 · FR-231, FR-232 / R2-5 · FR-252, FR-255 / RG-24〕

### Implementation for User Story 2

- [X] T030 [US2] `backend/src/modules/courses/planner.ts`: `timePlan()` 결과에서 spot별 `arrive/start/end`(분)와 대기 분을 꺼내는 함수를 export하고 HH:MM 변환은 `lib/time.ts`의 `toHHMM` 재사용 〔R2-5 · FR-251, FR-252〕
- [X] T031 [US2] `backend/src/modules/courses/generate.service.ts`: `INSERT INTO course_spot`에 `arrive_time, start_time, end_time` 값 추가 〔R2-5 · FR-251〕
- [X] T032 [US2] `backend/src/modules/courses/version.service.ts`: 새 버전(수정·재구성 승인) 저장 시 같은 세 컬럼 저장 〔R2-4 · FR-243 / R2-5 · FR-256〕
- [X] T033 [US2] `backend/src/modules/courses/courses.routes.ts`의 `detailOf`: spot에 시각·`waitMinutes`(NULL이면 `timePlan` 계산 + `timesEstimated`), `cumulativeCost`, `remainingBudget`, 코스에 `perPersonCost/perPersonRemaining`(per_person일 때만, 원 단위 반올림), `mapPoints` 추가. 1차 필드 불변 〔R2-3 · FR-231, FR-233 / R2-5 · FR-251, FR-253〕
- [X] T034 [US2] `backend/scripts/backfill-spot-times.ts`(신규): `start_time IS NULL`인 코스를 100개씩 트랜잭션으로 처리, 저장된 순서·체류·구간 이동시간과 `course_request.time_from`으로 계산(대기 없음), 세 컬럼만 UPDATE, 처리·건너뜀 수 출력. 비밀값 출력 금지 〔R2-5 · FR-251 / data-model §2.3〕
- [X] T035 [P] [US2] `frontend/src/api/types.ts`: `CourseSpot`에 `arriveTime,startTime,endTime,waitMinutes,cumulativeCost,remainingBudget`, `Course`에 `timesEstimated,perPersonCost,perPersonRemaining,mapPoints` 추가(모두 선택 필드) 〔R2-3, R2-5 · FR-231, FR-251〕
- [X] T036 [P] [US2] `frontend/src/components/CourseCard.vue`: 제목 위 "14:00 ~ 15:30", 대기 시 "대기 OO분", facts에 "누적 OO원 · 남은 예산 OO원", 남은 예산 < 0이면 1차 초과 스타일과 "✕ 예산 초과". `timesEstimated`면 시각 옆 "예상" 배지. 자유 시간도 시각 표시 〔R2-3 · FR-231, FR-232 / R2-5 · FR-251, FR-252, Edge "자유 시간"〕
- [X] T037 [P] [US2] `frontend/src/components/BudgetBar.vue`: 선택 prop `perPerson`(금액·잔여)이 있으면 "1인 OO원" 함께 표시. 1차 경고 규칙 불변 〔R2-3 · FR-233 / RG-23〕
- [X] T038 [P] [US2] `frontend/src/components/MobileSummaryBar.vue`(신규): 860px 이하에서만 화면 하단 고정, 총비용·남은 예산(·1인), `env(safe-area-inset-bottom)` 여백, 본문 하단 패딩으로 카드 버튼을 가리지 않음 〔R2-3 · FR-234 / R2-10〕
- [X] T039 [P] [US2] `frontend/src/lib/kakao-map.ts`(신규): `VITE_KAKAO_MAP_KEY`가 없으면 즉시 실패, 있으면 `//dapi.kakao.com/v2/maps/sdk.js?appkey=…&autoload=false` 스크립트를 한 번만 삽입하고 `kakao.maps.load` Promise 반환, 10초 시간 제한·오류(401 도메인, 429 쿼터)를 실패로 처리 〔R2-5 · FR-253, FR-255 / research R4〕
- [X] T040 [US2] `frontend/src/components/CourseMap.vue`(신규): `mapPoints`로 번호 `CustomOverlay`, 방문 순서 `Polyline`, 첫 화면 `setBounds`. 번호 누르면 `select(spotId)` emit. 번호마다 키보드로 누를 수 있는 목록을 지도 아래에 둔다. 실패 시 "지도를 불러오지 못했어요" 안내, 좌표 없는 장소가 있으면 "지도에 표시할 수 없는 장소가 있어요" 〔R2-5 · FR-253~255, Edge "좌표 없는 장소" / RG-24〕
- [X] T041 [US2] `frontend/src/views/courses/CourseResultView.vue`: 결과 영역에 `CourseMap` 배치(데스크톱 요약 위, 모바일 시각표 다음), 선택 시 해당 카드로 스크롤·`selected` 강조, `BudgetBar`에 1인 금액 전달, `MobileSummaryBar` 추가, 장소 변경·재구성으로 버전이 바뀌면 지도·시각 갱신 〔R2-3 · FR-233~235 / R2-5 · FR-253, FR-254, FR-256〕
- [X] T042 [US2] `frontend/src/views/LiveView.vue`: 장소별 방문 예정 시각 표시(같은 `CourseCard` 표시 규칙) 〔R2-5 · FR-256 / RG-17〕

**Checkpoint**: 시나리오 22~23 통과. US1과 함께 사용자 측 MVP.

---

## Phase 5: User Story 3 — 운영자가 장소 정보를 직접 관리 (Priority: P1)

**Goal**: 운영자의 전체 장소 등록·수정·비활성화·휴무 관리와 CSV 일괄 등록, 다음 추천 반영.
**Independent Test**: 운영자로 장소를 비활성화·휴무 지정한 뒤 새 코스·대안에서 빠지는지, 정상 8행·오류 2행 CSV가 "성공 8, 실패 2"인지 확인한다(시나리오 36~40).

### Tests for User Story 3

- [X] T043 [P] [US3] `backend/tests/integration/admin-places.test.ts`: (1) 일반 회원·제휴매장관리자 403 (2) 소속 없는 장소 등록, 중복 후보 409 → `forceSeparate`로 성공 (3) G4 값 오류 422와 항목별 사유 (4) PATCH 후 `place_change_log` 기록, 해당 제휴매장 이력 API에도 노출 (5) 비활성화 후 새 코스·대안 후보 제외, 지난 코스는 그대로 (6) 임시 휴무 날짜 코스에서 제외 (7) 확정 코스 사용자에게 변동 알림 (8) 관리자 가격 변경은 검수 없이 적용 (9) 제휴매장관리자의 1차 권한 범위 불변 〔R2-12 · FR-321~327 / RG-05, RG-17, RG-19, RG-20〕
- [X] T044 [P] [US3] `backend/tests/integration/place-import.test.ts`: (1) 템플릿 다운로드 머리글 (2) 정상 8·오류 2(필수 누락, 범위 밖 위치) 미리보기 수치 (3) 중복 경고 (4) 확정 결과 성공 8·실패 2와 `place_change_log` 8건 (5) 지자체담당자 관할 밖 행 오류 (6) 이미 확정·만료된 작업 409 (7) `import.max_rows` 초과 413 (8) 따옴표 안 쉼표·줄바꿈 파싱 〔R2-12 · FR-328, FR-329〕

### Implementation for User Story 3

- [X] T045 [US3] `backend/src/modules/places/place-change.service.ts` 정리: 입력 검증(G4·필수 항목), 변경 이력 기록, 영향 코스 알림(`notify-affected.ts`) 호출을 각각 export 함수로 분리. 제휴매장 경로(`partner.routes.ts`)의 동작·응답·가격 급변 검수는 그대로 〔R2-12 · FR-323, FR-326, FR-327 / RG-19〕
- [X] T046 [US3] `backend/src/modules/places/admin.routes.ts`(신규): `GET /admin/places`(검색·페이지, `accounts.routes.ts`의 기존 GET을 옮기되 1차 응답 필드 유지, `account:manage`도 계속 허용), `POST /admin/places`, `PATCH /admin/places/:id`(변경 사유 필수, 검수 없이 `applied`), `PUT /admin/places/:id/active`, `PUT /admin/places/:id/closures`. 권한 `place:manage_all`. `backend/src/app.ts`에 연결하고 `accounts.routes.ts`의 GET 제거 〔R2-12 · FR-321~327〕
- [X] T047 [US3] 등록 중복 판정: `backend/src/modules/places/duplicate.ts`(1차 FR-076)를 관리자 등록에서 호출, 409 응답에 1차 `DuplicatePlace` 형식, `mergeInto`/`forceSeparate` 처리. `source_type='admin'` 〔R2-12 · FR-324 / RG-20〕
- [X] T048 [US3] `backend/src/modules/places/import.service.ts`(신규)와 라우트(`admin.routes.ts`에 추가): `GET /admin/places/import/template`(UTF-8 BOM CSV), `POST /admin/places/import`(본문 `text/csv`, 2MB·`import.max_rows` 제한, `csv-parse/sync`로 파싱, 행 검증: 필수·업종·district·`import.max_km`·G4·중복, 지자체담당자는 관할 지역만), 결과를 `place_import_job`에 저장, `POST /admin/places/import/:jobId/commit`(작성자·24시간 확인, 오류 없는 행만 한 트랜잭션 INSERT + 정기 휴무 + 이력). 파일은 디스크에 쓰지 않는다 〔R2-12 · FR-328, FR-329〕
- [X] T049 [US3] `backend/src/jobs/index.ts`: `import.preview_hours`가 지난 `previewed` 작업을 `expired`로 바꾸고 `rows_json='[]'`로 비우는 작업을 1차 스케줄러에 등록 〔R2-12 · FR-329 / data-model §3.3〕
- [X] T050 [P] [US3] `frontend/src/api/types.ts`, `endpoints.ts`: `AdminPlace`, `AdminPlaceInput`, `ImportJob`과 `adminPlaceApi`(search, create, update, setActive, setClosures, template, preview, commit) 〔R2-12 · FR-321, FR-328〕
- [X] T051 [US3] `frontend/src/views/admin/PlacesView.vue`(신규): 지역·업종·이름·활성 필터와 목록, 등록·수정 폼(1차 `lib/partner-form.ts` 검증 재사용, 저장 비활성 + 항목별 사유), 변경 사유 입력, 비활성화 확인 대화상자(`ConfirmDialog`), 정기·임시 휴무 편집, 중복 후보 비교 후 병합/별도 선택 〔R2-12 · FR-321~325 / RG-23〕
- [X] T052 [US3] `frontend/src/views/admin/PlaceImportView.vue`(신규): 양식 내려받기, 파일 선택(`.csv`), 미리보기 표(행 번호·상태·사유·중복 대상), "오류 없는 N행 저장" 버튼, 결과 요약 〔R2-12 · FR-328, FR-329〕
- [X] T053 [US3] `frontend/src/router/index.ts`, `frontend/src/lib/nav.ts`: `/admin/places`(admin, `place:manage_all`), `/admin/places/import`(admin 또는 gov_admin, `place:manage_all` 또는 `place:register_gov`) 경로와 메뉴 〔R2-12 · FR-321, FR-328 / RG-01〕
- [X] T054 [P] [US3] `frontend/src/views/PartnerPlacesView.vue`의 변경 이력: 변경자 역할이 운영자인 기록에 "운영자 수정" 표시 〔R2-12 · FR-326〕

**Checkpoint**: 시나리오 36~40 통과. 1차 시나리오 11~14 결과 동일.

---

## Phase 6: User Story 4 — 장소 상세 정보를 검색 없이 확인 (Priority: P2)

**Goal**: 대표 사진(출처), 영업시간·브레이크·정기 휴무·전화, 카드 요약 정보.
**Independent Test**: 사진 있는 장소, 없는 장소, URL이 깨진 장소가 섞인 코스에서 각 표시와 "정보 없음"을 확인한다(시나리오 26).

- [X] T055 [P] [US4] `backend/tests/integration/place-detail-v2.test.ts`: 코스 상세의 `place.photo`(url·source·license 또는 null), `phone`, `breakStart/End`, `weeklyClosedDays`, `closedOnVisitDate`, `active`. 관리자 입력에서 `http://` 사진·출처 없는 사진 거부 〔R2-6 · FR-261~263〕
- [X] T056 [US4] `backend/src/modules/courses/planner.ts`의 `placeSummary`와 장소 조회 컬럼에 사진·전화·브레이크·정기 휴무·`is_active` 추가(코스 상세와 대안 목록 공통) 〔R2-6 · FR-262, FR-263 / Edge "저장 코스 장소 비활성화"〕
- [X] T057 [US4] `place-change.service.ts`의 검증(T045)에 사진 규칙 추가: `https://`만, 출처·이용 유형 필수, 유형 값 목록(`owner`, `kogl-1`, `kogl-3` 등) 〔R2-6 · FR-261〕
- [X] T058 [P] [US4] `frontend/public/images/category/`(신규)에 업종별 기본 그림 SVG(맛집, 카페, 관광지, 체험, 축제, 기타), 색은 토큰 값 사용 〔R2-6 · FR-262〕
- [X] T059 [P] [US4] `frontend/src/components/PlacePhoto.vue`(신규): `loading="lazy"`, `alt="{장소명} 사진"`, 원본 비율 유지(자르지 않음, `object-fit: contain`), 오류 시 기본 그림, 출처 캡션 〔R2-6 · FR-262, FR-264 / research R5〕
- [X] T060 [US4] `frontend/src/components/CourseCard.vue`: 작은 `PlacePhoto`, 평점(없으면 "평점 없음"), 평균 가격, 주차 가능·불가·정보 없음 요약 줄. T036 이후 〔R2-6 · FR-262〕
- [X] T061 [US4] `frontend/src/views/courses/CourseResultView.vue` 상세 창: 큰 `PlacePhoto`, 주소 복사 버튼(성공 토스트), 방문일 영업시간·브레이크, 정기 휴무 요일, 전화(`tel:` 링크), 값 없으면 "정보 없음". 1차 항목 유지. 비활성 장소면 "더 이상 운영하지 않는 장소예요" 경고 〔R2-6 · FR-263 / RG-13, RG-21〕
- [X] T062 [P] [US4] `frontend/src/views/ModifyView.vue` 대안 목록 항목에 작은 `PlacePhoto` 〔R2-6 · FR-262〕

**Checkpoint**: 시나리오 26 통과.

---

## Phase 7: User Story 5 — 마음에 안 드는 장소를 카드에서 바로 바꾸기 (Priority: P2)

**Goal**: 결과 카드의 "이 장소 바꾸기"로 대안 목록 바로 열기, 비용·이동 차이 표시, 수정 불가 시 사유.
**Independent Test**: 결과 화면에서 한 장소를 바꿔 나머지 불변·재계산·이력을 확인하고, 완료 코스에서 버튼 비활성과 사유를 확인한다(시나리오 24, 25).

- [X] T063 [P] [US5] `backend/tests/integration/course-quick-change.test.ts`: 대안 항목의 `travelDiffMinutes`, `indoorOnly=true` 필터, 코스 상세 spot의 `changeable/changeBlockedReason`(완료 코스, 당일 지난 구간), 변경 후 다른 spot 불변·이전 버전 이력 〔R2-4 · FR-241~244 / RG-15〕
- [X] T064 [US5] `backend/src/modules/courses/alternatives.service.ts`: 후보별 앞뒤 이동시간 합 변화(`travelDiffMinutes`)와 `indoorOnly` 쿼리(실내·겸용만) 추가. `modify.routes.ts`의 쿼리 스키마 갱신 〔R2-4 · FR-242 / R2-8 · FR-283〕
- [X] T065 [US5] `courses.routes.ts`의 `detailOf`: spot별 `changeable`, `changeBlockedReason`을 1차 `modify.guard.ts` 판정 재사용으로 계산 〔R2-4 · FR-244 / RG-15〕
- [X] T066 [US5] `frontend/src/components/CourseCard.vue`: "이 장소 바꾸기" 버튼 → `/courses/:code/modify?spot={spotId}`. `changeable=false`면 비활성 + `changeBlockedReason` 표시. T060 이후 〔R2-4 · FR-241, FR-244 / RG-23〕
- [X] T067 [US5] `frontend/src/views/ModifyView.vue`: `?spot=`가 있으면 해당 spot을 선택하고 대안 목록을 즉시 열기, `?indoor=1`이면 `indoorOnly` 적용, 후보마다 "+3,000원 / 이동 +5분" 형식 차이 표시. 1차 미리보기·초과 승인·예약 취소 확인 흐름 그대로 〔R2-4 · FR-241~243 / R2-8 · FR-283 / RG-15〕

**Checkpoint**: 시나리오 24~25 통과, 1차 시나리오 4·6 결과 동일.

---

## Phase 8: User Story 6 — 방문일 날씨에 맞는 코스 받기 (Priority: P2)

**Goal**: 기상청 예보 연동, 눈 반영, 날씨 요약, 실내 대체 바로가기, 장애 시 미반영 생성.
**Independent Test**: 시뮬레이터 snow·fail 시나리오와 사용자 실외 선택으로 생성해 실외 비중·요약·대체 버튼을 비교한다(시나리오 30~32).

- [X] T068 [P] [US6] `backend/tests/unit/kma-grid.test.ts`: 알려진 좌표의 격자 변환값(서울시청 부근 → nx 60, ny 127 등 기상청 공개 예시) 〔R2-8 · FR-281〕
- [X] T069 [P] [US6] `backend/tests/unit/kma-mapping.test.ts`: PTY 0~4 → none/rain/mixed/snow/rain 매핑, 중기예보 문구 매핑, 3일 경계 판단, API 오류·키 없음 → `available=false` (fetch 모의) 〔R2-8 · FR-281, FR-285〕
- [X] T070 [P] [US6] `backend/tests/integration/weather-v2.test.ts`: snow(오후) 시나리오에서 오후 실외 수 ≤ clear, 사용자 실외 선택 유지 + `weatherWarning`, fail 시 생성 성공·`weather.applied=false`, 확정 코스에 snow 주입 시 변동·실내 전환 제안, 상세의 `weather` 요약 필드 〔R2-8 · FR-282, FR-284~286 / RG-11, RG-17〕
- [X] T071 [US6] `backend/src/adapters/weather/types.ts`, `simulator.ts`: `WeatherScenario`에 `snow`, `mixed`, `Forecast`에 `precipType`, `precipFromMinute`, `part` 추가. `rain` 불리언은 `precipType ≠ none`으로 채워 1차 호출부 무변경 〔R2-8 · FR-281, FR-282〕
- [X] T072 [P] [US6] `backend/src/lib/kma-grid.ts`(신규): 기상청 LCC 격자 변환(위경도 → nx, ny) 〔R2-8 · FR-281〕
- [X] T073 [US6] `backend/src/adapters/weather/kma.ts`(신규): 방문일이 `weather.short_range_days` 안이면 단기예보 `getVilageFcst`(PTY 시간대 → 첫 강수 시각), 그 뒤 10일까지 중기예보(오전/오후). 지역 중심 좌표 사용, (격자, 발표 시각) 캐시 `weather.cache_minutes`, 오류·한도 초과는 `available=false`. 키는 `config`에서만 읽고 로그에 남기지 않음 〔R2-8 · FR-281, FR-285 / research R3〕
- [X] T074 [US6] `backend/src/adapters/index.ts`: `WEATHER_PROVIDER=kma`이고 키가 있으면 `KmaWeatherProvider`, 아니면 시뮬레이터 〔R2-8 · FR-281〕
- [X] T075 [US6] `backend/src/adapters/recommendation/rule.ts`, `claude.ts`: 눈·비와 눈을 비와 같은 실내 우선 규칙으로 처리(1차 감점·가점 값 재사용), 추천 근거에 "눈 예보로 실내 위주" 문장 〔R2-8 · FR-282 / RG-11〕
- [X] T076 [US6] `backend/src/modules/courses/generate.service.ts`: `precip_type/precip_from/precip_part`와 `rain_expected`(= 비 또는 눈) 저장. T031과 같은 파일이므로 그 뒤에 〔R2-8 · FR-284〕
- [X] T077 [US6] `backend/src/modules/disruptions/detect.ts`, `propose.service.ts`: 눈·비와 눈도 날씨 악화로 판단해 1차 실내 전환 제안 흐름 사용 〔R2-8 · FR-286 / RG-17〕
- [X] T078 [US6] `courses.routes.ts`의 `detailOf`: `weather { applied, precipType, precipFrom, precipPart, message }` 추가(메시지 예: "오후 2시부터 비 예보 · 실내 위주로 짰어요", 미반영 시 1차 문구). 1차 `weatherApplied/rainExpected` 유지 〔R2-8 · FR-284, FR-285〕
- [X] T079 [P] [US6] `frontend/src/components/WeatherSummary.vue`(신규)와 `CourseResultView.vue` 상단 배치: 강수 형태 아이콘+문구(색만으로 구분하지 않음), 미반영 안내는 1차 문구 유지 〔R2-8 · FR-284, FR-285 / RG-24〕
- [X] T080 [US6] `frontend/src/components/CourseCard.vue`: 비·눈 시간대 실외 카드의 "날씨 주의" 옆에 "실내 대체 장소 보기" → `/courses/:code/modify?spot={id}&indoor=1`. 1차 비 문구를 강수 형태에 맞게(비/눈). T066 이후 〔R2-8 · FR-283〕

**Checkpoint**: 시나리오 30~32 통과, 1차 시나리오 7 결과 동일.

---

## Phase 9: User Story 7 — 마음에 든 코스를 저장하고 다시 보기 (Priority: P2)

**Goal**: 회원의 코스 저장·저장 취소, 저장 목록, 숨김 삭제(이용 중·예약 남음 차단).
**Independent Test**: 코스 둘 저장 → 하나 저장 취소 → 다른 코스 삭제 후 목록·404·평가 유지 확인(시나리오 27~29).

- [X] T081 [P] [US7] `backend/tests/integration/library.test.ts`: 저장·저장 취소 멱등, 저장 목록 최근순·저장 코스만, 삭제 후 목록 제외·상세 404·평가 유지·대시보드 집계 포함, 이용 중·예약 남은 코스 삭제 409, 타인 코스 403, 비회원 401, 회원 탈퇴 시 행 삭제 〔R2-7 · FR-271~276 / RG-02, RG-04, RG-06, RG-16〕
- [X] T082 [US7] `backend/src/modules/courses/library.service.ts`(신규): `save`, `unsave`, `remove`(소유자 확인, `in_use` 아님, `reservation.status IN ('pending','waiting','confirmed')` 없음, `saved_at=NULL`·`deleted_at=now`), `stateFor(member, codes)` 〔R2-7 · FR-271, FR-274~276〕
- [X] T083 [US7] `backend/src/modules/courses/courses.routes.ts`: `PUT/DELETE /courses/:code/save`, `POST /courses/:code/delete`, 목록 `?saved=true`와 삭제 코스 항상 제외, 목록 항목에 `saved/savedAt/placeCount/totalCost`, 상세에 `saved/deletable/deleteBlockedReason`, 삭제 코스 상세 404(소유자 포함) 〔R2-7 · FR-271, FR-273~276〕
- [X] T084 [US7] `backend/src/modules/auth/withdraw.service.ts`: 탈퇴 트랜잭션에 `DELETE FROM member_course_state WHERE member_id=?` 추가 〔R2-7 / RG-06〕
- [X] T085 [P] [US7] `frontend/src/components/SaveCourseButton.vue`(신규): 저장 상태 토글(`aria-pressed`), 비회원이면 로그인 안내 → 1차 로그인 모달 열기 + `sessionStorage`에 대기 저장 코드를 두고 로그인·이관 후 자동 저장 〔R2-7 · FR-271, FR-272 / RG-02〕
- [X] T086 [US7] `frontend/src/views/courses/CourseResultView.vue`: 요약 패널에 `SaveCourseButton`과 "코스 삭제"(`ConfirmDialog`, `deletable=false`면 비활성 + 사유 + 해결 방법 링크) 〔R2-7 · FR-271, FR-274, FR-275 / RG-23〕
- [X] T087 [US7] `frontend/src/views/courses/MyCoursesView.vue`: "전체 / 저장한 코스" 탭(`SegmentedControl`), 저장 목록(지역·방문일·장소 수·총비용, 최근 저장순), 항목별 저장 취소·삭제. 1차 상태 필터·이용 완료 버튼 유지 〔R2-7 · FR-273, FR-274〕

**Checkpoint**: 시나리오 27~29 통과.

---

## Phase 10: User Story 8 — 메인 홈에서 서비스 가치를 바로 이해 (Priority: P2)

**Goal**: 슬로건과 설명 문구, 가장 크고 굵은 강조 표시.
**Independent Test**: 데스크톱·360px에서 홈 제목 문구·크기·굵기·색·설명 문구 위치 확인(시나리오 18).

- [X] T088 [P] [US8] `frontend/src/tests/home-v2.spec.ts`: `h1#hero-h` 텍스트가 정확히 "끝내주는 하루를 선사해줄게.", 기존 문구 없음, 다음 형제 요소가 설명 문구, "코스 만들기" 버튼 존재 〔R2-1 · FR-211, FR-213〕
- [X] T089 [US8] `frontend/src/views/HomeView.vue`: `h1` 문구 교체, 바로 아래 `p.lead`를 "당신의 취향과 지갑 사정까지 고려해, 예산 안에서 최고의 하루를 설계해 드립니다."로 교체. 버튼 영역 유지 〔R2-1 · FR-211, FR-213〕
- [X] T090 [US8] `frontend/src/styles/tokens.css`에 슬로건 토큰(`--fs-slogan: clamp(32px, 6vw, 56px)`) 추가, `HomeView.vue` 스타일에서 `font-size: var(--fs-slogan)`, `font-weight: 800`, `color: var(--primary-600)`(대비 4.5:1 미달이면 `--primary-700`), 줄바꿈 `word-break: keep-all`. 홈의 다른 텍스트(통계 숫자 포함)보다 큰지 확인 〔R2-1 · FR-212 / RG-24〕

**Checkpoint**: 시나리오 18 통과.

---

## Phase 11: User Story 9 — 스마트폰에서 불편 없이 쓰기 (Priority: P2)

**Goal**: 360~430px 가로 넘침 0, 글자·터치 크기 기준, 하단 시트.
**Independent Test**: 모바일 프로젝트 3개로 대상 화면 자동 점검(시나리오 42).

- [X] T091 [P] [US9] `frontend/tests/e2e/mobile-layout.spec.ts`(신규): 대상 화면(홈, 조건 입력, 코스 결과, 코스 수정, 내 코스, 평가, 로그인, 회원가입)마다 `scrollWidth ≤ innerWidth`, 본문 글자 ≥16px·보조 ≥13px·입력칸 ≥16px, 버튼·링크·선택칸 ≥44×44px, 모달 닫기 버튼이 화면 안. 데스크톱 프로젝트에서는 1차 스냅숏 비교가 없으면 주요 화면 배치 단언 추가 〔R2-10 · FR-301~305 / RG-24〕
- [X] T092 [US9] `frontend/src/styles/base.css`, `components.css`: 640px 이하 글자 크기 하한, `input/select/textarea` 16px, 버튼·칩·링크 최소 44px와 8px 간격, 표를 감싸는 `.table-scroll`(가로 스크롤은 표 안에서만), 이미지·지도 `max-width:100%` 〔R2-10 · FR-301~304〕
- [X] T093 [US9] `frontend/src/components/AppModal.vue`: 640px 이하에서는 `variant`와 무관하게 하단 시트, 최대 높이 90vh·내부 스크롤, 닫기 버튼 고정 〔R2-10 · FR-304〕
- [X] T094 [US9] T091 실패 화면 수정: `CompareTable.vue`, `CourseNewView.vue`, `ModifyView.vue`, `ReviewView.vue`, `AppHeader.vue` 등 넘침 원인 컴포넌트에 반응형 규칙 추가. 데스크톱 배치 불변 〔R2-10 · FR-301, FR-305〕

**Checkpoint**: 모바일 3개 프로젝트에서 T091 통과, 데스크톱 1차 e2e 통과.

---

## Phase 12: User Story 10 — 운영자가 추천 지역을 열고 닫기 (Priority: P2)

**Goal**: 지역별 장소 수·업종별 수·기준 충족 표시, 공개 전환(미달 시 확인), 인근 관계, 변경 기록, 시·군·구 생성.
**Independent Test**: 지역을 비공개로 바꿔 사용자 목록에서 사라지고 기존 코스는 열리는지 확인(시나리오 41).

- [X] T095 [P] [US10] `backend/tests/integration/admin-regions.test.ts`: 운영자 외 403, 목록의 장소 수·업종별 수·`meetsThreshold`, 미달 지역 공개 시 409 → `confirmBelowThreshold`로 성공, 비공개 후 `/regions`에서 제외·기존 코스 조회 가능, 인근 관계 양방향 저장과 인근 포함 코스 후보 반영, `admin_audit_log` 기록, 시·군·구 생성(비공개·코드 중복 409) 〔R2-13 · FR-331~335 / R2-2 · FR-221 / RG-08〕
- [X] T096 [US10] `backend/src/modules/regions/admin.routes.ts`(신규): `GET /admin/regions`(`v_region_place_count` + `v_region_place_category` + 인근 목록), `POST /admin/regions`(district, `is_open=FALSE`), `PUT /admin/regions/:code/open`, `PUT /admin/regions/:code/adjacent`(트랜잭션으로 양방향 재설정). 모든 변경을 `admin_audit_log`에 기록. 권한 `region:manage`. `app.ts` 연결 〔R2-13 · FR-331~335〕
- [X] T097 [P] [US10] `frontend/src/api/types.ts`, `endpoints.ts`: `AdminRegion`과 `adminRegionApi` 〔R2-13 · FR-331〕
- [X] T098 [US10] `frontend/src/views/admin/RegionsView.vue`(신규)와 라우터·메뉴(`/admin/regions`, `region:manage`): 시·도별 묶음 표, 장소 수·업종별 수·"기준 미달" 배지(색+기호), 공개 토글(미달이면 `ConfirmDialog`), 인근 지역 다중 선택, 시·군·구 추가 폼 〔R2-13 · FR-331~334 / RG-23〕

**Checkpoint**: 시나리오 41 통과. US1·US3과 함께 서울 밖 지역 공개 운영 가능.

---

## Phase 13: User Story 11 — 평가가 다음 추천에 반영되는 것을 확인 (Priority: P3)

**Goal**: 평가 완료 화면의 취향 변화, 미동의 안내, 추천 근거 문장.
**Independent Test**: 동의 회원이 같은 업종을 반복 고평가한 뒤 ↑ 표시와 다음 코스 근거 문장을 확인(시나리오 33, 34).

- [X] T099 [P] [US11] `backend/tests/integration/review-learning-v2.test.ts`: 동의 회원 `tasteChanges`의 업종·방향, 변화 없음이면 빈 배열, 미동의 회원은 `learningConsent=false`·가중치 불변, 보류 평가는 변화 미표시, 다음 코스 `rationale`에 학습 반영 문장 〔R2-9 · FR-291~294 / RG-03, RG-18〕
- [X] T100 [US11] `backend/src/modules/reviews/learning.ts`: 적용 전후 가중치를 비교해 바뀐 항목(`prefCategory, prefCode, direction`)을 반환. 1차 학습 규칙·값 불변 〔R2-9 · FR-291, FR-294〕
- [X] T101 [US11] `backend/src/modules/reviews/reviews.service.ts`(와 `reviews.routes.ts` 응답): `tasteChanges`, `learningConsent`를 1차 결과에 추가. 업종 라벨은 `courses/catalog.ts` 사용 〔R2-9 · FR-291, FR-292〕
- [X] T102 [US11] `backend/src/adapters/recommendation/rule.ts`, `claude.ts`: 기본값과 다른 학습 가중치의 업종이 코스에 들어가면 `rationale`에 "이전에 높게 평가한 ○○를 더 넣었어요" 형식 문장 추가 〔R2-9 · FR-293〕
- [X] T103 [US11] `frontend/src/views/ReviewView.vue`: 제출 완료 영역에 취향 변화 목록(↑/↓ 기호+문구), 변화 없음 문구, 미동의 시 동의 설정(`/account`) 링크 〔R2-9 · FR-291, FR-292 / RG-24〕

**Checkpoint**: 시나리오 33~34 통과, 1차 시나리오 9~10 결과 동일.

---

## Phase 14: User Story 12 — 운영자가 이용 현황을 대시보드로 보기 (Priority: P3)

**Goal**: 기간별 사용자 수·추천 건수·지역별 추천·인기 장소·평균 만족도 카드, 그래프+표.
**Independent Test**: 시험 데이터 기간의 지표가 직접 센 값과 같은지 확인(시나리오 35).

- [X] T104 [P] [US12] `backend/tests/integration/admin-dashboard.test.ts`: 운영자 외 403, 기간 기본 30일, `from>to`·366일 초과 400, 카드 값(탈퇴 제외 사용자 수, 신규 가입, 실패 제외 추천 건수, 정상 평가 평균)과 직접 집계 일치, 일별·지역별 배열, 인기 장소 상위 10(보류 평가 제외 평균), 응답에 이메일·닉네임 없음, 빈 기간 `empty=true` 〔R2-11 · FR-311~317 / RG-04, RG-06〕
- [X] T105 [US12] `backend/src/modules/dashboard/dashboard.routes.ts`: `GET /admin/dashboard`(권한 `dashboard:admin`) 추가, data-model/research R9의 집계 SQL(파라미터 바인딩, 038 인덱스 사용). 1차 `/dashboard/overview`, `/dashboard/me`는 그대로 〔R2-11 · FR-311~317〕
- [X] T106 [P] [US12] `frontend/src/components/charts/LineChart.vue`, `BarChart.vue`(신규): SVG, 토큰 색, 축·값 라벨, "표로 보기" 전환과 `<table>`(caption 포함), 좁은 화면에서 축 라벨 축약 〔R2-11 · FR-314 / R2-10 / RG-24〕
- [X] T107 [US12] `frontend/src/views/admin/DashboardView.vue`(신규)와 라우터·메뉴(`/admin/dashboard`, `dashboard:admin`): 기간 선택(7일·30일·직접 지정), 숫자 카드, 일별·지역별 그래프, 인기 장소 표, 빈 기간·오류(다시 불러오기) 상태 〔R2-11 · FR-311~317〕

**Checkpoint**: 시나리오 35~36 통과.

---

## Phase 15: Polish, 데이터 준비, 배포, 최종 점검

**Purpose**: 지역 데이터, 문서 동기화, 성능·접근성, 팀 DB 배포, 회귀·접속 확인

- [X] T108 [P] `backend/scripts/prepare-tourapi.ts`(신규): 지역 코드와 중심 좌표로 공공 관광정보의 관광지·문화시설·축제·체험 목록을 받아 일괄 등록 CSV(사진 URL·출처·이용 유형 포함, 유형 불명 사진은 비움)를 `backend/uploads/`에 저장. 키는 `.env`에서만 읽음. 출력 파일은 커밋하지 않음 〔R2-2 · FR-223 / R2-6 · FR-261 / R2-12 · FR-328〕
- [X] T109 [P] 문서 동기화: 1차 `specs/001-custom-day-course/data-model.md` 끝에 2차 참조 한 줄, 2차 `data-model.md`를 실제 마이그레이션과 대조, `contracts/openapi-v2.yaml`을 구현 응답과 대조, `design/2차 요구사항.md` 상단에 명세 경로 추가 〔CLAUDE.md 스키마 규칙 / R2 전체〕
- [X] T110 [P] 접근성 점검: 1차 axe 설정으로 새 화면(지도 목록, 대시보드, 관리자 3화면, 저장 목록, 평가 완료) 검사, 위반 0건 〔R2-5, R2-7, R2-9, R2-11~13 · FR-254, FR-314 / RG-24〕
- [X] T111 성능 측정(테스트 DB, 시드 + 서울 밖 픽스처): 서울 밖 지역 코스 생성 95% 30초 이내(SC-202), 대시보드 기간 변경 5초 이내(SC-207), 지도·날씨·사진 장애 각각에서 생성·조회·확정 성공(SC-208). 결과를 `baseline.md`에 기록 〔R2-2, R2-5, R2-6, R2-8, R2-11 · SC-202, SC-207, SC-208〕
- [ ] T112 서울 밖 지역 데이터 적재(팀 DB, 운영자 화면 사용): 17개 시·도마다 시·군·구 1곳 이상 생성(비공개) → T108 CSV 보완 → 일괄 등록 → 기준(30곳) 충족 확인 후 공개. 공개 지역 수를 기록 〔R2-2 · FR-221 / R2-12 · FR-328 / R2-13 · FR-332 / SC-201〕
- [X] T113 팀 DB 배포: quickstart 3절 순서대로 `./check_project.sh stop` → Docker `mariadb-dump` 백업(파일 크기 확인) → 시·도 코드 충돌 점검(0) → `npm run migrate` → `npm run backfill:spot-times` → 적용 확인 쿼리(030~038, 보정 누락 0) → `./check_project.sh start --no-migrate`. 외부 콘솔 설정(카카오 JavaScript SDK 도메인 `http://p13.sumzip.com:9513`, 기상청 키)과 `.env`·`frontend/.env.local` 값 입력 후 프런트엔드 재빌드. 비밀값은 화면에 출력하지 않는다 〔data-model §1·§8 / research R12 / R2-5 · FR-253 / R2-8 · FR-281〕
- [X] T114 **최종: 1차 기능 회귀 점검과 p13.sumzip.com 접속 확인**
  1. 테스트 DB에서 1차 자동 테스트 전체(백엔드 통합·단위, 프런트엔드 단위·e2e)를 실행해 T006 기준선과 비교, 실패 0건 확인. 수정된 1차 테스트는 T017의 `permissions.spec.ts` 1곳뿐인지 `git diff main -- backend/tests frontend/src/tests frontend/tests`로 확인 〔RG-27〕
  2. 2차 자동 테스트 전체와 모바일 프로젝트 3개 통과 확인 〔SC-206, SC-208〕
  3. 운영 서비스에서 1차 quickstart 시나리오 1~17을 다시 실행해 결과가 1차와 같은지 확인(서울 지역, 비회원·회원·매장·지자체·운영자 계정). 특히 2차 배포 전에 만든 코스를 열어 장소·비용·이력·예약·평가가 그대로인지 확인 〔RG-01~26〕
  4. 2차 quickstart 시나리오 18~42 확인 〔R2-1~R2-13〕
  5. 접속 확인: `./check_project.sh status`가 정상(백엔드 9533, 프런트엔드 9513, health OK), 외부망에서 `http://p13.sumzip.com:9513`이 홈(새 슬로건)을 보여 주고, `/api/v1/regions`가 200과 공개 지역을 반환, 결과 화면에서 지도가 도메인 오류(401) 없이 표시, 스마트폰(LTE 등 외부망)으로 접속해 홈·코스 생성·결과 화면 확인
  6. 결과(통과·실패·조치)를 `specs/002-day-course-improvements/baseline.md`의 "2차 배포 점검" 절에 기록
  〔RG-01~27 / SC-201~208 / R2-1~R2-13 전체〕

---

## Dependencies & Execution Order

### Phase 의존성

- **Setup (Phase 1)**: 바로 시작. T006(기준선)은 다른 작업 전에 끝내는 것을 권장
- **Foundational (Phase 2)**: Setup 후. **모든 스토리를 막는다.** T015는 T007 후, T016은 T007~T015 후
- **스토리 (Phase 3~14)**: Foundational 후 서로 병렬 가능. 단, 아래 파일 공유 순서를 지킨다
- **Polish (Phase 15)**: T108~T111은 관련 스토리 후 병렬. T112는 US1·US3·US10 후. T113은 모든 스토리 후. **T114는 마지막**

### 스토리 간 의존

| 스토리 | 의존 | 이유 |
|---|---|---|
| US1 (전국 지역) | Foundational | 테스트는 픽스처 지역으로 독립 검증. 운영 공개는 US3·US10 데이터 필요 |
| US2 (시각·예산·지도) | Foundational | 독립 |
| US3 (장소 관리) | Foundational | 독립 |
| US4 (장소 상세) | US3의 T045 | 사진 검증을 같은 검증 함수에 추가(T057) |
| US5 (바로 변경) | US2·US4의 `CourseCard.vue` 작업 후 | 같은 파일(T036 → T060 → T066) |
| US6 (날씨) | US5의 T064·T066 | `indoorOnly` 쿼리와 카드 버튼 위치 공유(T080), `generate.service.ts`는 T031 후 T076 |
| US7 (저장) | Foundational | `courses.routes.ts` 공유: T033 → T065 → T078 → T083 순서 |
| US8 (홈) | Foundational | 독립 |
| US9 (모바일) | 화면 스토리들 후 권장 | T094가 다른 스토리의 화면을 점검 |
| US10 (지역 관리) | Foundational | 독립 |
| US11 (평가 반영) | US6의 T075 | `rule.ts`·`claude.ts` 공유(T075 → T102) |
| US12 (대시보드) | Foundational | 독립 |

### 같은 파일을 여러 작업이 고치는 순서

- `backend/src/modules/courses/courses.routes.ts`: T022 → T033 → T065 → T078 → T083
- `backend/src/modules/courses/generate.service.ts`: T031 → T076
- `frontend/src/components/CourseCard.vue`: T036 → T060 → T066 → T080
- `frontend/src/views/courses/CourseResultView.vue`: T041 → T061 → T079 → T086
- `frontend/src/views/ModifyView.vue`: T062 → T067
- `backend/src/adapters/recommendation/rule.ts`, `claude.ts`: T075 → T102
- `frontend/src/api/types.ts`, `endpoints.ts`: T024 → T035 → T050 → T097 (각 작업은 자기 타입만 추가)
- `frontend/src/router/index.ts`, `lib/nav.ts`: T053 → T098 → T107
- `backend/src/app.ts`: T046 → T096

### 스토리 안의 순서

테스트(실패 확인) → 백엔드 서비스·라우트 → 프런트엔드 타입 → 컴포넌트 → 화면 → 체크포인트 시나리오

## Parallel Examples

```text
# Foundational: 마이그레이션 파일 작성 (서로 다른 파일)
T008, T009, T010, T011, T012, T013, T014 동시 → T015 → T016

# Foundational 이후 스토리 병렬 (팀 3명 예)
개발자 A: US1(T019~T026) → US10(T095~T098)
개발자 B: US2(T027~T042) → US4 → US5 → US6
개발자 C: US3(T043~T054) → US7 → US12

# US2 안에서
T027, T028, T029 (테스트) 동시
T035, T036, T037, T038, T039 (프런트 타입·컴포넌트) 동시 → T040 → T041

# US3 안에서
T043, T044 동시 → T045 → T046, T048 → T050(병렬) → T051, T052 → T053
```

## Implementation Strategy

### MVP (P1 먼저)

1. Phase 1~2 완료(스키마 + 기준선)
2. **US1 + US2** → 서울 지역에서 시각표·누적 비용·지도가 나오는 결과 화면, 테스트 픽스처로 서울 밖 생성 검증
3. **US3** → 운영자가 장소를 관리하고 일괄 등록 가능
4. **멈추고 검증**: 시나리오 19~23, 36~40 + 1차 시나리오 1~17. 이 시점에 배포해도 서울 사용자에게는 결과 화면 개선이 바로 보인다(서울 밖 지역은 US10 전까지 비공개)

### 점진 배포

| 단계 | 포함 | 사용자에게 보이는 변화 |
|---|---|---|
| 1 | US1, US2, US3 | 결과 화면 시각표·예산·지도, 운영자 장소 관리 |
| 2 | US10 + T112 일부 | 서울 밖 첫 공개 지역 |
| 3 | US4, US5, US6, US7, US8 | 사진·상세, 바로 변경, 날씨, 저장, 새 슬로건 |
| 4 | US9 | 모바일 전반 |
| 5 | US11, US12 | 평가 반영 표시, 관리자 대시보드 |

단계마다 T113(백업 → 마이그레이션 → `--no-migrate` 재시작)과 T114의 1·3·5항을 반복한다.

## 요약

| 구분 | 작업 수 | 작업 번호 |
|---|---:|---|
| Setup | 6 | T001~T006 |
| Foundational | 12 | T007~T018 |
| US1 전국 지역 (P1) | 8 | T019~T026 |
| US2 시각·예산·지도 (P1) | 16 | T027~T042 |
| US3 장소 관리 (P1) | 12 | T043~T054 |
| US4 장소 상세 (P2) | 8 | T055~T062 |
| US5 바로 변경 (P2) | 5 | T063~T067 |
| US6 날씨 (P2) | 13 | T068~T080 |
| US7 저장 (P2) | 7 | T081~T087 |
| US8 홈 슬로건 (P2) | 3 | T088~T090 |
| US9 모바일 (P2) | 4 | T091~T094 |
| US10 지역 관리 (P2) | 4 | T095~T098 |
| US11 평가 반영 (P3) | 5 | T099~T103 |
| US12 대시보드 (P3) | 4 | T104~T107 |
| Polish·배포·최종 점검 | 7 | T108~T114 |
| **합계** | **114** | |

---

## 구현 기록 (2026-12-03)

- **완료**: T001~T111, T113, T114 (113개). **미완료**: T112 — 서울 밖 실제 장소 데이터 적재는 TourAPI 키와 운영자 확인이 필요해 운영 작업으로 남긴다. 도구(`npm run prepare:tourapi`, `/admin/places/import`, `/admin/regions`)는 준비됨. 현재 팀 DB 공개 지역은 서울 9개 구, 시·도 17개는 "준비 중"(공개 시·군·구 0)으로 표시된다.
- **T113 배포**: `check_project.sh stop` → Docker `mariadb-dump` 백업(`backups/backup_ABC9pioneer13_20261203_2302.sql`, 333KB) → 시·도 코드 충돌 0 → 030~038 적용 → 시각 보정 코스 109개(spot 412행, 누락 0) → 날씨 보정 누락 0 → `start --no-migrate`. 1차 데이터(지역 9, 장소 267, 코스 116) 그대로.
- **T114**: 백엔드 28파일 166개(1차 106개 포함)·프런트엔드 60개·e2e 48개 통과, 타입 검사 0 오류. https://p13.sumzip.com 200, 새 번들(슬로건)과 `/regions/provinces`·`/regions` 2차 응답 확인. 팀 DB에는 검사용 데이터를 쓰지 않았다.
- **작업과 다른 점**
  - T029·T088 테스트 파일 이름: `course-v2.spec.ts`, `home-slogan.spec.ts`.
  - T034/T036 방문 시각은 1차 `timePlan`(대기 포함) 기준 — 1차 화면 시각과 어긋나지 않게 했다.
  - T106 일별 추이도 막대 그래프(`BarChart` 하나)로 그렸다. 단일 계열·일 단위라 막대가 값 읽기에 낫다.
  - T040 지도 선은 방문 순서를 이은 직선이며 화면에 그 사실을 적었다. 카카오 키가 없어 현재 운영 화면은 대체 안내를 보인다.
  - 기상청·카카오·TourAPI 키가 없어 각각 시뮬레이터·대체 안내·스크립트 준비 상태다. 키를 `.env`/`frontend/.env.local`에 넣고 `WEATHER_PROVIDER=kma`로 바꾼 뒤 재빌드하면 켜진다.
  - 점검 중 고친 1차 결함: 좁은 화면 진행 단계 버튼 이름 사라짐, 대시보드 인기 장소 테스트의 동률 의존.
