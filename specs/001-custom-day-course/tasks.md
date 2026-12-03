# Tasks: AI 맞춤 하루코스 추천 시스템

**Input**: `specs/001-custom-day-course/`의 plan.md, spec.md, data-model.md, contracts/openapi.yaml, research.md, quickstart.md
**Prerequisites**: plan.md, spec.md (필수), research.md, data-model.md, contracts/ (사용)

**Tests**: spec은 TDD를 요구하지 않는다. 다만 plan.md(Vitest, Supertest, Playwright, axe)와 quickstart.md가 자동 검증과 시나리오 1~16을 **완료 기준**으로 정했다. 그래서 스토리마다 해당 시나리오를 검증하는 통합 테스트를 넣었다. 테스트는 구현 전에 작성하고, 실패하는 것을 확인한 뒤 구현한다. 단위 테스트는 게이트와 계산 로직에만 둔다.

**Clarifications 2차 반영 (spec Session 2026-11-20 후반)**: FR-006 회원 탈퇴(T122a~T122d), FR-001a 로그인 제한(T027a), FR-036 확정 후 수정(T068·T071·T073·T075), FR-050 감시 시점(T076·T077·T080a·T085), FR-010 동행자 5종(T010·T063). 기존 번호가 plan.md와 다른 문서에 인용되므로 번호를 다시 매기지 않고 `T027a`처럼 접미사로 끼워 넣었다. 실행 순서는 파일 위에서 아래이다.

**Clarifications 반영 (spec Session 2026-11-20)**: FR-084 기관 계정 발급(US8), G3 판정 규칙 3개(US4), 비회원 데이터 방문일 다음 날 삭제(T026, US1), 출시 전 합격 기준 SC-002·003·005·009·012(Polish), 중복 장소 50m(US7)

**Organization**: 사용자 스토리별 단계로 나눴다. 각 스토리는 따로 구현하고 시험할 수 있다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일이고 미완료 작업에 의존하지 않음)
- **[Story]**: 소속 사용자 스토리 (US1~US8)
- 경로는 저장소 루트 기준이다

## 공통 규칙 (모든 작업에 적용)

- 비밀번호와 API 키는 환경 변수로만 읽는다. 저장소에 넣지 않는다.
- DB CLI는 Docker 컨테이너로 접속한다. Homebrew mysql 바이너리는 쓰지 않는다.
- 통합 테스트는 `docker-compose.test.yml`의 MariaDB에서만 실행한다. 팀 DB(`ABC9pioneer13`)에서는 테스트하지 않는다.
- SQL은 파라미터 바인딩으로 직접 작성한다. ORM은 쓰지 않는다.
- 스키마를 바꾸면 `data-model.md`와 마이그레이션 파일을 같이 고친다.
- 게이트 차단은 `GateError`(409)로 응답하고 `gate_event`에 기록한다. 화면은 `GateBlock`으로 버튼 비활성, 사유, 해제 주체, 다음 행동을 표시한다.
- UI 색, 간격, 글꼴은 `frontend/src/styles/tokens.css`(SD_04 출처)의 토큰만 쓴다.
- 요청과 응답 형식은 `contracts/openapi.yaml`을 따른다. 엔드포인트의 `x-fr`이 해당 요구사항이다.

---

## Phase 1: Setup (공유 인프라)

**Purpose**: 저장소 구조, 도구, 테스트 DB

- [x] T001 루트 `.gitignore` 작성: `node_modules/`, `dist/`, `.env`, `backend/.env`, `Intent-Plan.md`(평문 비밀번호 포함, plan.md 위험 항목) 제외. 커밋 전에 `git status`로 `Intent-Plan.md`가 추적되지 않는지 확인
- [x] T002 `backend/` 초기화: `package.json`(Node 20 `engines`, R1에 따라 22로 한 줄 변경 가능), `tsconfig.json`(strict, ES2022, NodeNext), express 4, mysql2 3, zod, argon2, jsonwebtoken, cookie-parser, helmet, express-rate-limit, node-cron, web-push, @anthropic-ai/sdk 의존성과 vitest, supertest, tsx 개발 의존성. 스크립트 `dev`, `build`, `start`, `migrate`, `seed`, `test`
- [x] T003 [P] `frontend/` 초기화: Vite 5 + Vue 3.4 + TypeScript 5, Pinia 2, Vue Router 4, vitest, @vue/test-utils, @playwright/test, @axe-core/playwright. 스크립트 `dev`, `build`, `test`, `test:e2e`. 개발 서버의 `/api` 프록시를 `http://localhost:3000`으로 설정
- [ ] T004 [P] ESLint와 Prettier 설정을 `backend/.eslintrc.cjs`, `frontend/.eslintrc.cjs`, 루트 `.prettierrc`에 작성
- [x] T005 [P] `docker-compose.test.yml` 작성: `mariadb:12.1` 이미지, 포트 `3307:3306`, utf8mb4_unicode_ci, `--default-time-zone=+09:00`, `sql_mode=STRICT_TRANS_TABLES`, 테스트 DB `harucourse_test`. 비밀번호는 `${TEST_DB_PASSWORD}` 환경 변수
- [x] T006 [P] `backend/.env.example` 작성: quickstart.md의 변수 목록을 값 없이 넣는다(DB_*, JWT_SECRET, AI_PROVIDER=rule, ANTHROPIC_API_KEY, ANTHROPIC_MODEL=claude-opus-5-5, ROUTING_PROVIDER=estimate, WEATHER_PROVIDER=simulator, BOOKING_PROVIDER=simulator, VAPID_*). `backend/.env.test.example`에는 T005 테스트 DB 접속값

**Checkpoint**: `npm install`이 두 프로젝트에서 통과하고, `docker compose -f docker-compose.test.yml up -d`로 테스트 DB가 뜬다

---

## Phase 2: Foundational (모든 스토리의 전제)

**Purpose**: 스키마, DB 접근, 인증과 역할, 게이트 프레임워크, 어댑터 인터페이스, 디자인 토큰과 공통 컴포넌트, 알림 저장소

**⚠️ CRITICAL**: 이 단계가 끝나야 사용자 스토리를 시작할 수 있다

### 백엔드 기반

- [x] T007 `backend/src/config/env.ts`: zod로 환경 변수를 검증하고 타입이 있는 `config` 객체를 내보낸다. 필수 값이 없으면 시작 시 실패. `AI_PROVIDER`, `ROUTING_PROVIDER`, `WEATHER_PROVIDER`, `BOOKING_PROVIDER` 열거형 검증
- [x] T008 `backend/src/db/pool.ts`(mysql2 Promise 풀, `timezone: '+09:00'`, `namedPlaceholders`)와 `backend/src/db/tx.ts`(`withTransaction(fn)` 헬퍼, 오류 시 롤백)
- [x] T009 `backend/src/db/migrate.ts`: `backend/migrations/NNN_*.sql`을 번호 순으로 실행하고 `schema_migrations` 테이블에 적용 기록을 남긴다. `npm run migrate`에 연결
- [x] T010 `backend/migrations/001_schema.sql`: `design/맞춤하루코스_ddl.sql`의 16개 테이블을 기준으로 data-model.md §1 변경을 모두 적용한다(모든 PK `BIGINT AUTO_INCREMENT`, member의 `admin`·`password_hash`·`status`·`organization_id`, course UNIQUE `(course_code, version_no)`와 `failed`·`proposed`·`failure_reason`·`engine`, course_spot `spot_type`, reservation `waiting`·`settlement_target`·`is_simulated`, disruption `user_report`·`expired`·`source_log_id`·`reported_by`·`expires_at`, gate_event `member_id`·`resolution_note`, place_change_log 검수 컬럼, UNIQUE 3종, CHECK 제약, `course_request.companion_type` CHECK `IN ('alone','couple','friends','family','kids')`(FR-010)). `chk_place_hours`는 유지
- [x] T011 `backend/migrations/002_new_tables.sql`: data-model.md §2의 9개 테이블(organization, place_manager, region, region_adjacent, consent, refresh_token, notification, push_subscription, app_setting)과 FK. 001보다 먼저 참조되는 FK(region, organization)는 001에서 테이블을 먼저 만들거나 ALTER로 나중에 건다
- [x] T012 `backend/migrations/003_views.sql`: data-model.md §3의 뷰 `v_region_place_count`(region_code 기준, 종료 행사 제외), `v_course_summary`(1인당 예산 CASE), `v_place_rating`, `v_valid_spot_review`, `v_valid_course_review`, `v_current_course`
- [x] T013 `backend/migrations/004_settings.sql`: `app_setting` 초기값 `g0.min_places=30`, `price.flag_up=0.30`, `price.flag_down=-0.50`, `review.window_days=30`, `place.stale_days=30`, `commission.rate`(NULL)
- [x] T014 `backend/src/db/settings.ts`: `getSetting(key)`를 60초 캐시와 함께 제공. 임계값은 코드에 직접 쓰지 않고 여기서만 읽는다
- [x] T015 [P] `backend/seeds/dev.sql`와 `backend/src/db/seed.ts`: 지역 2개(충분 지역 장소 35곳, 부족 지역 10곳, 서로 인접), 업종·실내외·예약 가능·주차 여부가 섞인 장소, 정기 휴무, 조직 2개(매장, 지자체), 역할별 픽스처 계정(user, store_admin, gov_admin, admin. 비밀번호는 `SEED_PASSWORD` 환경 변수). `npm run seed`. 팀 DB에서 실행하려면 `--allow-team-db` 플래그를 요구
- [x] T016 `backend/src/app.ts`와 `backend/src/server.ts`: helmet, JSON 본문 제한, cookie-parser, `/api/v1` 라우터 마운트, 404 처리. server.ts는 포트 리슨과 스케줄러 시작(`jobs/index.ts`, 이후 단계에서 등록)
- [x] T017 [P] `backend/src/middleware/error.ts`: zod 오류 → 400 `Error{code:'VALIDATION', fields}`, `GateError` → 409, `NotFoundError` → 404, `ForbiddenError` → 403, `ConflictError` → 409 `Error`. 예기치 않은 오류는 500이며 내부 내용을 노출하지 않는다
- [x] T018 [P] `backend/src/middleware/origin.ts`: GET 이외 요청의 `Origin`을 허용 목록과 비교해 아니면 403 (R3)
- [x] T019 [P] `backend/src/middleware/validate.ts`: `validate({body, params, query})` zod 미들웨어
- [x] T020 `backend/src/gates/GateError.ts`와 `backend/src/gates/record.ts`: openapi `GateError` 형식(`gate`, `message`, `releaseActor`, `nextActions`, `contactPhone`)의 오류 클래스와, 발생·해제를 `gate_event`에 기록하는 `recordGate({gate, courseId?, memberId?, reason})`, `resolveGate(id, {resolvedBy, note})` (FR-091, FR-095)
- [x] T021 [P] `backend/src/adapters/recommendation/types.ts`, `routing/types.ts`, `weather/types.ts`, `booking/types.ts`, `push/types.ts`: 각 어댑터 인터페이스와 `backend/src/adapters/index.ts` 팩토리(환경 변수로 구현 선택, 테스트에서 교체 가능한 `setAdapter`)
- [x] T022 [P] `backend/src/adapters/routing/estimate.ts`: 좌표 하버사인 거리 × 우회 계수, 수단별 평균 속도(도보, 자동차, 대중교통)로 시간 추정. 결과에 `estimated: true` (R6)
- [x] T023 [P] `backend/src/adapters/weather/simulator.ts`: 날짜·지역별 시나리오(`clear`, `rain`, `no_forecast`, `fail`)를 설정할 수 있는 시뮬레이터. 기본 `clear` (R7)

### 인증과 권한 (FR-001~005, 모든 스토리가 사용)

- [x] T024 `backend/src/modules/auth/password.ts`(argon2id 해시·검증)와 `backend/src/modules/auth/tokens.ts`(15분 액세스 JWT 발급·검증, 리프레시 토큰 생성·해시 저장·회전·폐기. `refresh_token` 테이블) (R3)
- [x] T025 `backend/src/middleware/auth.ts`: 쿠키의 액세스 토큰을 읽어 `req.member`(id, role, organizationId)를 설정하는 `optionalAuth`, 없으면 401인 `requireAuth`, `requireRole(...roles)` (역할 불일치 403)
- [x] T026 `backend/src/middleware/guest.ts`: 비회원 토큰 쿠키(httpOnly)를 읽어 `req.guestTokenHash` 설정, `ensureGuestToken`은 없으면 발급. 쿠키 만료는 해당 비회원이 가진 코스 중 가장 늦은 방문일의 다음 날 23:59(+09:00)로 하고, 코스를 만들 때마다 늦은 쪽으로 갱신한다(spec Assumptions 비회원). 소유 판정 헬퍼 `isOwner(req, row)`는 member_id 또는 guest_token_hash 일치 (R4, FR-002)
- [x] T027 `backend/src/modules/auth/auth.repo.ts`, `auth.service.ts`, `auth.routes.ts`: `POST /auth/signup`(동의 저장 포함, FR-003, 비밀번호 길이는 `getSetting('auth.password_min')` 이상), `POST /auth/login`(속도 제한, 로그인 시 비회원 진행 코스를 회원에게 이관), `POST /auth/refresh`, `POST /auth/logout`, `GET /me`, `PUT /me/consents`. 비활성(`status=disabled`) 계정 로그인 거부. 가입은 항상 `role='user'`로 만들고 요청 본문의 역할 값은 무시한다(기관 계정 자가 가입 금지, FR-084)
- [x] T027a `backend/migrations/007_auth_limits.sql`과 `backend/src/modules/auth/lockout.ts`: `login_attempt`(account_key, ip, attempted_at, success) 테이블과 `app_setting` 초기값 `auth.password_min=10`, `auth.lock_fail_count=5`, `auth.lock_minutes=15`, `watch.daily_hour=7`(T080a)을 추가하고 data-model.md §2에 같이 적는다. `assertNotLocked(email, ip)`는 같은 계정 또는 같은 접속지의 최근 `lock_minutes` 안 실패가 `lock_fail_count` 이상이면 429 `Error{code:'LOCKED', retryAfterSeconds}`를 던지고, 로그인 성공 시 해당 계정의 실패 기록을 지운다. T027의 login과 가입(비밀번호 길이)에 연결. 오래된 기록은 매일 삭제한다. `backend/tests/integration/auth-lockout.test.ts`: 9자 비밀번호 가입 400, 5회 실패 후 올바른 비밀번호도 429, 15분 경과 후 성공, 다른 계정은 영향 없음 (FR-001a)
- [x] T028 `backend/src/modules/auth/consent.ts`: `hasConsent(memberId, type)`. 동의 없는 위치·취향·동행자 정보는 저장하지 않도록 코스 요청과 취향 진단에서 호출한다 (FR-003)

### 알림 저장소 (US3, US6, US8이 공유)

- [x] T029 `backend/src/modules/notifications/notifications.repo.ts`, `notifications.service.ts`(`notify({memberId|guestTokenHash, type, courseId, disruptionId?, title, body})`), `notifications.routes.ts`(`GET /notifications`, `POST /notifications/{id}/read`, 본인 것만)

### 코스 버전 서비스 (US2, US3가 공유)

- [x] T030 `backend/src/modules/courses/version.service.ts`: data-model.md §5 규칙을 한 트랜잭션으로 구현한 `createNextVersion(courseId, {spots, legs, reason, status})`. 유지 장소의 활성 예약은 새 spot으로 이동, 사라지는 장소의 활성 예약은 `confirmCancelReservationIds`에 없으면 `ConflictError('RESERVATION_CANCEL_REQUIRED', {reservationIds})`, 이전 버전 `archived`. `status='proposed'`면 예약 이동과 보관을 승인 시점까지 미루는 `promoteProposed(courseId)` 제공
- [x] T031 `backend/tests/unit/version.service.test.ts`: 예약 이동, 취소 미확인 409, 현재 버전이 하나만 남는지 검증 (테스트 DB 사용)

### 테스트 기반

- [x] T032 `backend/tests/setup.ts`와 `backend/vitest.config.ts`: `.env.test`를 읽고 DB 이름이 `harucourse_test`가 아니면 즉시 중단(팀 DB 보호). 테스트 시작 전 마이그레이션과 시드, 각 테스트 파일 전에 데이터 초기화. `backend/tests/helpers.ts`에 역할별 로그인 에이전트(supertest)와 어댑터 시나리오 설정 헬퍼

### 프런트엔드 기반

- [x] T033 [P] `frontend/src/styles/tokens.css`: `design/SD_04_스타일가이드_맞춤하루코스.html`의 CSS 사용자 정의 속성(색, 간격, 반경, 글꼴, 그림자, 상태색)을 그대로 옮긴다. `frontend/src/styles/base.css`에 리셋, 포커스 링, 본문 기본값. Pretendard 글꼴 파일을 `frontend/public/fonts/`에 두고 `@font-face`로 자체 호스팅 (R11)
- [x] T034 [P] `frontend/src/components/AppButton.vue`, `AppInput.vue`, `AppSelect.vue`, `StatusBadge.vue`(색과 기호 함께, FR-094): SD_04 버튼·입력·배지 사양. 비활성 상태는 `aria-disabled`와 사유 연결(`aria-describedby`)
- [x] T035 [P] `frontend/src/components/GateBlock.vue`(C2): `GateError`를 받아 사유, 해제 주체, 다음 행동 버튼을 표시하고 `role="alert"`로 읽힌다. 해제 주체가 현재 사용자가 아니면 해제 버튼을 렌더링하지 않는다 (FR-091, FR-092)
- [x] T036 [P] `frontend/src/components/ProgressRail.vue`(C1)와 `BudgetBar.vue`: 현재 단계와 잔여 예산 상시 표시, 0 이하 경고, 완료 단계만 이동 가능, 미진입 단계 비활성 (FR-090)
- [ ] T037 `frontend/src/api/schema.d.ts`(openapi-typescript로 `contracts/openapi.yaml`에서 생성, `npm run gen:api`)와 `frontend/src/api/client.ts`: `fetch` 래퍼(`credentials: 'include'`, 401이면 `/auth/refresh` 후 1회 재시도, 409 `GATE_BLOCKED`는 `GateError` 타입으로 던짐)
- [x] T038 `frontend/src/stores/auth.ts`(Pinia: me, login, logout, signup)와 `frontend/src/router/index.ts`(역할 가드 `meta.roles`, 미인증 시 로그인으로). 가드는 편의 기능이며 권한 판정은 서버가 한다
- [x] T039 [P] `frontend/src/layouts/UserLayout.vue`, `PartnerLayout.vue`, `AdminLayout.vue`: 모바일 우선 레이아웃, 헤더의 알림 배지 자리
- [x] T040 `frontend/src/views/auth/LoginView.vue`, `SignupView.vue`: 프로토타입 문구, 동의 항목 체크(필수·선택 구분), 오류 필드 표시
- [x] T041 [P] `frontend/src/composables/useDraft.ts`: 입력 중인 폼을 sessionStorage에 보존하고 세션 만료·네트워크 장애 후 복구 (Edge Case)
- [ ] T042 [P] `frontend/tests/e2e/fixtures.ts`와 `frontend/playwright.config.ts`: 백엔드를 테스트 DB로 띄우고 역할별 로그인 픽스처, 모든 페이지에 axe 검사 헬퍼

**Checkpoint**: 마이그레이션이 테스트 DB에 적용되고, 역할별 픽스처 계정으로 로그인과 `/me`가 동작하며, 공통 컴포넌트가 렌더링된다

---

## Phase 3: User Story 1 - 조건을 입력해 맞춤 하루 코스 받기 (Priority: P1) 🎯 MVP

**Goal**: 회원과 비회원이 S1에서 조건을 입력하고 S2에서 예산·시간대·영업시간을 지킨 코스를 받는다. G0, G1 차단을 표시한다. 코스 확정과 이용 완료로 수명 주기를 닫는다.

**Independent Test**: quickstart 시나리오 1~3. 충분 지역에서 코스를 생성해 예산, 시간대, 영업시간, 휴무 준수를 확인하고, 부족 지역 G0과 엔진 실패 G1을 확인한다.

### Tests for User Story 1 ⚠️

- [x] T043 [P] [US1] `backend/tests/integration/course-create.test.ts`: 시나리오 1(비회원 생성 → 202 `generating` → 조회 시 `active`, 총비용 ≤ 예산 총액, 모든 spot이 영업시간·브레이크타임·휴무·행사 기간 안, 1인당 예산은 인원 곱), 시나리오 2(부족 지역 `GET /regions/{code}/availability`와 `POST /courses` 모두 G0, 인근 지역 포함 시 통과), 시나리오 3(엔진 실패 시 `failed`와 G1, `POST /retry`로 같은 행 재생성, 요청 조건 유지), 비 시나리오에서 실내 비중 증가, 예산 내 구성 불가 시 사유 반환
- [ ] T044 [P] [US1] `backend/tests/unit/candidate-filter.test.ts`와 `backend/tests/unit/course-validator.test.ts`: 후보 필터(영업시간, 브레이크타임, 정기·임시 휴무, 행사 기간, 비활성 장소)와 결과 재검증(예산, 시간대, 순서별 도착 시각) 경계값

### Implementation for User Story 1

- [x] T045 [P] [US1] `backend/src/modules/regions/regions.repo.ts`, `regions.routes.ts`: `GET /regions`, `GET /regions/{regionCode}/availability`(`v_region_place_count`와 `g0.min_places` 비교, 인근 지역 목록과 인근 포함 합계)
- [x] T046 [US1] `backend/src/gates/g0.ts`: `assertRegionAvailable(regionCode, includeNearby)`. 미달이면 G0 `GateError`(releaseActor `user`, nextActions: 인근 지역 포함, 다른 지역 선택)와 기록 (FR-012)
- [x] T047 [P] [US1] `backend/src/modules/auth/taste.routes.ts`와 `taste.service.ts`: `POST /me/taste-diagnosis`. 응답을 `user_pref_weight`에 저장(동의 확인). 비회원은 요청 본문의 취향으로만 쓰고 저장하지 않는다 (FR-013)
- [x] T048 [US1] `backend/src/modules/courses/candidates.ts`: 지역(인근 포함), 방문일, 시간대로 후보 장소를 SQL로 거른다. 영업시간, 브레이크타임, `place_weekly_closure`, `place_temp_closure`, 행사 기간, `is_active`. 비 예보면 실내 가중치를 올린다 (FR-017, FR-018)
- [x] T049 [US1] `backend/src/modules/courses/preferences.ts`: 요청 취향과 회원의 학습 가중치(`user_pref_weight`)를 병합한 점수 벡터 (FR-013)
- [x] T050 [US1] `backend/src/adapters/recommendation/rule.ts`: 후보 점수화(취향, 평점, 실내외, 가격) → 예산 안에서 시간대를 채우는 탐욕 선택 → 최근접 이웃 순서 정렬로 이동 최소화. 같은 회원의 최근 코스 장소와 인기 편중에 감점을 줘 다양성 확보 (FR-014, FR-021). 결과는 장소 ID, 순서, 체류시간, 근거 문구
- [x] T051 [US1] `backend/src/modules/courses/legs.ts`: 순서대로 `RoutingProvider`를 호출해 `course_leg`(수단, 시간, 거리, `estimated`)를 만들고, 자동차는 주차 가능 여부, 대중교통은 버스·지하철 시간 반영 (FR-015). 이 함수는 US2·US3 재계산에도 쓴다
- [x] T052 [US1] `backend/src/modules/courses/validator.ts`: 엔진 결과를 서버에서 재검증(후보 ID 포함 여부, 총비용 ≤ `v_course_summary` 기준 예산 총액, 도착·출발 시각이 영업시간과 시간대 안). 실패는 G1 (R5, SC-003)
- [x] T053 [US1] `backend/src/gates/g1.ts`: 엔진·지도·날씨 실패와 검증 실패를 G1 `GateError`(releaseActor `user`, nextActions: 재시도, 조건 변경)로 만들고 기록. 예산 내 구성 불가는 별도 사유 문구로 예산·조건 변경 안내 (FR-019, Edge Cases)
- [x] T054 [US1] `backend/src/modules/courses/courses.repo.ts`: course_request, request_preference, course, course_spot, course_leg 삽입·조회, `v_current_course`와 `v_course_summary` 조회, 소유자 조건 포함 조회
- [x] T055 [US1] `backend/src/modules/courses/generate.service.ts`: `POST /courses` 처리. 검증(FR-011, 방문일 오늘 이후, 시간대, 양수) → G0 → 요청 저장(동의 없는 항목 제외) → `generating` 코스 행 생성 후 202 → 프로세스 내 비동기로 날씨 조회(`no_forecast`면 날씨 미반영 표시) → 후보 → 엔진 → legs → 검증 → `active` 또는 `failed`+`failure_reason`. `retry`는 같은 행을 `generating`으로 되돌려 재실행 (R9)
- [x] T056 [US1] `backend/src/modules/courses/courses.routes.ts`: `GET /courses`(본인 목록), `POST /courses`(비회원 토큰 발급), `GET /courses/{courseCode}`(현재 버전, spot·leg·예산 요약·장소 상세·신뢰도 경고 플래그, 소유자만), `POST /courses/{courseCode}/retry`, `POST /courses/{courseCode}/confirm`(`active` → `in_use`, 수정·예약 건너뛰기, FR-045), `POST /courses/{courseCode}/complete`(`in_use` → `completed`, FR-057)
- [x] T057 [US1] `backend/src/jobs/index.ts`와 `backend/src/jobs/startup-cleanup.ts`: 서버 시작 시 일정 시간이 지난 `generating`을 `failed`로 정리 (R9). 스케줄러 등록 지점과 `GET_LOCK` 헬퍼 `withJobLock(name, fn)` (R10)
- [x] T058 [P] [US1] `backend/src/jobs/auto-complete.ts`: 방문일 다음 날이 지난 `in_use` 코스를 `completed`로 전환 (Assumptions 이용 완료)
- [ ] T059 [P] [US1] `backend/src/jobs/guest-purge.ts`: 매일 1회 `withJobLock`으로, 방문일 다음 날이 지난 비회원(`member_id IS NULL`) 코스 요청과 그에 딸린 request_preference, course 전 버전, course_spot, course_leg, disruption, notification, gate_event의 비회원 연결을 한 트랜잭션으로 삭제한다. 삭제 건수를 로그로 남긴다(개인정보 값은 남기지 않음). `backend/tests/integration/guest-purge.test.ts`에서 방문일 전 유지·다음 날 경과 후 삭제·회원 코스 불변을 검증 (spec Assumptions 비회원)
- [x] T060 [P] [US1] `frontend/src/components/CourseCard.vue`(C3): 장소명, 업종, 실내외 태그, 평점, 체류시간, 비용, 예약 상태, 날씨 경고, 휴무 상태, 신뢰도 경고 배지 (FR-020, FR-093, FR-079)
- [x] T061 [P] [US1] `frontend/src/components/LegRow.vue`: 구간 이동수단, 시간, 거리, 추정값이면 "예상" 표시
- [x] T062 [US1] `frontend/src/stores/course.ts`: 현재 코스, 생성 요청, 2초 간격 상태 조회(`generating` 동안), 오류(`GateError`) 상태
- [x] T063 [US1] `frontend/src/views/user/S1ConditionView.vue`: `UC_01_맞춤코스추천요청_화면설계.html`의 단계 흐름(지역 → 일시 → 예산 → 동행(혼자·연인·친구·가족·아이 동반 5종과 인원) → 취향 → 이동수단). 지역 선택 즉시 availability 조회 후 G0이면 `GateBlock`과 생성 버튼 비활성. 이력 없는 사용자는 취향 진단 단계를 거친다. 즉시 유효성 검증. `useDraft`로 입력 보존
- [x] T064 [US1] `frontend/src/views/user/S2ResultView.vue`: 생성 중 진행 표시, 완료 시 CourseCard·LegRow 목록과 BudgetBar, 장소 상세 시트(주소, 리뷰 요약, 주차 여부), 날씨 미반영 안내, G1이면 `GateBlock`(재시도, 조건으로 돌아가기, 입력 보존). "이대로 확정" 버튼
- [x] T065 [US1] `frontend/src/views/user/MyCoursesView.vue`: 내 코스 목록과 상태, 이용 중 코스의 "이용 완료" 버튼
- [x] T066 [US1] `frontend/src/router/index.ts`에 S1, S2, 내 코스 라우트 추가
- [ ] T067 [US1] `frontend/tests/e2e/us1-course.spec.ts`: 시나리오 1~3을 화면으로 확인하고 S1·S2에 axe 위반이 없는지 검사

**Checkpoint**: 비회원으로 코스를 만들고 확정할 수 있다. MVP로 시연 가능

---

## Phase 4: User Story 2 - 코스의 장소를 바꾸거나 조건을 다시 정하기 (Priority: P2)

**Goal**: S3에서 장소 하나를 대안으로 바꾸거나 조건을 다시 정해 새 버전을 만든다. 전후 비교와 예산 초과 승인, 이력 보존.

**Independent Test**: quickstart 시나리오 4, 6. 장소를 바꾸고 전후 비교와 새 버전, 이전 버전 이력을 확인한다. 예산 초과 대안은 승인 없이는 확정되지 않는다.

### Tests for User Story 2 ⚠️

- [x] T068 [P] [US2] `backend/tests/integration/course-modify.test.ts`: 대안 목록(업종, 가격, 평점, 거리)과 검색, change-preview의 전후 비교, 초과 시 `overBudgetAmount`와 `acceptOverBudget` 없이 change 409, 승인 후 version_no+1과 이전 버전 `archived`, `GET /versions` 이력, 대안 없음 시 인근 확대·업종 변경 제안, regenerate로 전체 재생성, 시나리오 6(예약 장소 변경 시 취소 확인 요구, 다른 예약 유지), FR-036(`in_use` 코스는 방문일 전이면 변경·regenerate 허용, 방문일 당일 시작 시각이 지난 구간 변경은 409 `SPOT_ALREADY_PASSED`와 시작 전 구간은 허용, `completed` 코스 409, 수정 후에도 상태 `in_use` 유지)

### Implementation for User Story 2

- [x] T069 [US2] `backend/src/modules/courses/alternatives.service.ts`: `GET /courses/{courseCode}/spots/{spotId}/alternatives`. 같은 시간 슬롯에 들어갈 수 있는 후보(T048 재사용)를 업종·가격대·평점·거리와 함께, `q` 검색 지원. 결과가 없으면 `suggestions: ['expand_region', 'change_category']` (FR-030, FR-033)
- [x] T070 [US2] `backend/src/modules/courses/recalc.ts`: 한 spot을 바꾼 가상 코스의 legs·시각·비용 재계산(T051, T052 재사용)과 `CourseComparison`(전후 장소, 비용, 체류, 동선, 예산 초과액, 예약 영향) 생성 (FR-031, FR-032)
- [x] T071 [US2] `backend/src/modules/courses/modify.routes.ts`: `POST .../change-preview`, `POST .../change`(초과 시 `acceptOverBudget` 필수, `version.service.createNextVersion` 호출, 변경 사유 저장), `GET /courses/{courseCode}/versions`, `POST /courses/{courseCode}/regenerate`(조건 변경 후 전체 재생성, 같은 코드 새 버전) (FR-034, FR-035). FR-036: 대상 코스 상태가 `active`·`in_use`일 때만 허용하고 `completed`는 409. `in_use`이고 방문일 당일이면 시작 시각(KST)이 지난 spot은 변경 불가(409 `SPOT_ALREADY_PASSED`), regenerate는 지난 spot을 그대로 복사하고 남은 구간만 다시 구성한다. 방문일이 지난 코스는 수정 불가. 새 버전은 이전 버전의 `status`를 이어받는다(`createNextVersion`의 `status` 인자). 판정은 `modify.guard.ts`의 `assertModifiable(course, spotId?, now)` 한 곳에 둔다
- [x] T072 [P] [US2] `frontend/src/components/CompareTable.vue`: 원본과 변경안의 장소, 비용, 체류, 동선 차이를 나란히 표시하고 초과 금액과 예약 영향 경고를 강조. US3에서도 쓴다
- [x] T073 [US2] `frontend/src/views/user/S3ModifyView.vue`: `UC_02_추천코스수정_화면설계.html` 흐름. 장소 선택 → 대안 목록·검색 → 비교 → 초과 승인 확인 대화상자 → 확정. 예약 취소 확인 대화상자. 대안 없음 제안. "조건 다시 정하기"는 S1을 이전 조건으로 채워 열고 regenerate 호출. 이미 지난 구간은 선택 비활성과 사유("이미 지난 구간입니다")를 표시하고, `in_use` 코스에서도 진입할 수 있다 (FR-036)
- [x] T074 [US2] `frontend/src/views/user/CourseHistoryView.vue`: 버전 이력과 변경 사유를 하나의 코스로 이어서 표시 (FR-035)
- [ ] T075 [US2] `frontend/tests/e2e/us2-modify.spec.ts`: 시나리오 4와 시나리오 18(확정 후 수정, 지난 구간 비활성) 화면 확인과 axe 검사

**Checkpoint**: US1 코스를 수정하고 이력을 볼 수 있다

---

## Phase 5: User Story 3 - 이용 중 변동에 맞춰 일정 재구성하기 (Priority: P2)

**Goal**: 이용 중 코스의 변동(날씨, 휴무, 교통, 예약, 직접 신고)을 감지해 알림과 배지를 보내고, 대체안을 비교해 승인·거부한다.

**Independent Test**: quickstart 시나리오 7, 8. 확정 코스에 비 시나리오를 넣어 알림, 배지, 실내 대체 비교, 승인과 거부를 확인한다. 직접 신고에서 대체가 없으면 건너뛰기와 자유시간이 제시된다.

### Tests for User Story 3 ⚠️

- [x] T076 [P] [US3] `backend/tests/integration/disruption.test.ts`: 감시 작업 1회 실행 → 실외 장소에 `weather` 변동과 `proposed` 코스, 알림 생성 → 승인 시 `promoteProposed`로 `in_use` 새 버전과 예약 이동, 거부 시 원본 유지와 제안 `archived`, 결정 이력. 기준 버전이 바뀐 제안 승인은 409 후 재계산. `expires_at` 경과 시 `expired`. 시나리오 8(신고 → 대체 없음 → `skip`, `freetime` 결정으로 free_time spot). 예약 시각 불일치 경고. FR-050: 방문일 전 `daily` 점검은 영업 상태·예보 변동만 감지해 알림과 제안을 만들고 교통·예약은 보지 않는다. 시나리오 19(방문 3일 전 확정 코스에 임시휴무 등록 → 점검 1회로 변동 생성)

### Implementation for User Story 3

- [x] T077 [US3] `backend/src/modules/disruptions/detect.ts`: 이용 중 코스의 남은 spot마다 날씨(실외+비), 영업 상태(임시휴무·폐업·`is_active`), 교통(routing 시간 급증), 예약 상태(예약 어댑터 취소) 변동을 판정. 같은 코스·장소·유형의 미결정 변동은 중복 생성하지 않는다. `detectDisruptions(scope: 'daily' | 'live')`: `daily`는 방문일 전 확정 코스의 영업 상태와 방문일 예보만, `live`는 방문일 당일 코스의 날씨·영업·교통·예약 전부를 본다 (FR-050)
- [x] T078 [US3] `backend/src/modules/disruptions/propose.service.ts`: 영향 spot의 대체 후보(원래 조건, 날씨 악화면 실내만, BR-RT-01)로 `proposed` 버전 생성(`version.service`), 비교 데이터 저장. 대체가 없으면 `skip`·`freetime` 선택지만 제공. `expires_at`은 해당 구간 시작 시각 (FR-052, FR-055)
- [x] T079 [US3] `backend/src/modules/disruptions/disruptions.repo.ts`와 `disruptions.routes.ts`: `GET /courses/{courseCode}/disruptions`, `POST /courses/{courseCode}/disruptions`(직접 신고, `user_report`, 신고자 기록, FR-056), `POST /disruptions/{id}/decision`(`approve`·`reject`·`skip`·`freetime`, 기준 버전 확인, 결정 이력. 승인 없이는 코스를 바꾸지 않는다, FR-054)
- [x] T080 [US3] `backend/src/jobs/disruption-watch.ts`: node-cron 5분 주기, `withJobLock`, 방문일 당일 `in_use` 코스만 `detectDisruptions('live')` → 제안 → `notify`(변동 유형, 영향 장소, 사유) (R10, FR-051). 감지 시각과 알림 시각을 기록해 SC-005 측정
- [x] T080a [US3] `backend/src/jobs/disruption-daily.ts`: 매일 07:00(KST) `withJobLock`으로 방문일이 오늘 이후인 `in_use` 코스에 `detectDisruptions('daily')` → 제안 → `notify`. T080과 같은 제안·알림 서비스를 쓰고, 실행 시각은 `app_setting`의 `watch.daily_hour=7`에서 읽는다(마이그레이션 `backend/migrations/007_auth_limits.sql`에 함께 넣고 data-model.md에 적는다) (FR-050)
- [x] T081 [P] [US3] `backend/src/jobs/expire-proposals.ts`: `expires_at`이 지난 `pending` 변동을 `expired`, 제안 버전을 `archived`로
- [x] T082 [P] [US3] `backend/src/adapters/push/webpush.ts`와 `backend/src/modules/notifications/push.routes.ts`: `POST /push-subscriptions`(회원만), `notify` 시 회원 구독으로 Web Push 발송, 만료 구독(410) 삭제. VAPID 키가 없으면 푸시를 건너뛴다 (FR-002, FR-051)
- [x] T083 [P] [US3] `frontend/src/stores/notification.ts`와 `frontend/src/components/NotificationBell.vue`: 30초 간격 조회, 미읽음 배지, 목록, 읽음 처리. 레이아웃 헤더에 연결
- [ ] T084 [P] [US3] `frontend/public/sw.js`와 `frontend/src/composables/usePush.ts`: 서비스 워커 등록, 회원의 푸시 권한 요청과 구독 전송
- [x] T085 [US3] `frontend/src/views/user/S5LiveView.vue`: `UC_04_실시간일정재구성_화면설계.html` 흐름. 확정한 코스(방문일 전 포함), 변동 배지, 제안 비교(CompareTable, 예약 시각 경고), 승인·거부, 대체 없음 시 건너뛰기·자유시간, "문제 알리기"(휴무, 대기 과다, 기타), "이용 완료" 버튼
- [ ] T086 [US3] `frontend/tests/e2e/us3-live.spec.ts`: 시나리오 7, 8, 19 화면 확인과 axe 검사

**Checkpoint**: 확정된 코스에서 변동 알림부터 승인·거부까지 동작한다

---

## Phase 6: User Story 4 - 이용 후 평가하고 다음 추천에 반영하기 (Priority: P2)

**Goal**: 완료 코스를 S6에서 평가한다. 정상 평가는 장소 평점과 취향 프로필에 반영되고, 비정상 패턴은 G3로 보류된다.

**Independent Test**: quickstart 시나리오 9, 10. 일부 장소를 제외해 평가하고 평점과 가중치 변화, 다음 코스 반영을 확인한다. 극단 별점을 반복하면 "검수 중"이 되고 반영되지 않는다.

### Tests for User Story 4 ⚠️

- [x] T087 [P] [US4] `backend/tests/integration/review.test.ts`: 완료 전·기한 경과·비회원·비소유자 제출 거부, 방문 순서 폼, 일부 제외 제출, 중복 제출 409, `v_place_rating`과 `user_pref_weight` 갱신, 시나리오 10(극단 별점 반복 → `held`, G3 기록, 응답 "검수 중", 평점·가중치 불변), 선호와 평가 차이 반복 시 가중치 보정
- [x] T088 [P] [US4] `backend/tests/unit/g3.test.ts`: FR-063 규칙 3개의 경계값. ① 같은 회원이 24시간 안에 극단 별점(1 또는 5)을 2회(통과)·3회(보류), 24시간 1분 전 제출분은 집계 제외 ② 다른 회원·다른 평가와 정규화(공백·대소문자) 후 동일한 후기 문구는 보류, 빈 후기는 대상 아님 ③ 코스의 평가 장소가 모두 1점이면 보류, 하나라도 2점 이상이면 통과. 여러 규칙에 걸리면 사유를 모두 기록

### Implementation for User Story 4

- [x] T089 [US4] `backend/src/gates/g3.ts`: FR-063 규칙 3개(① 24시간 내 극단 별점 3회 이상 ② 동일 후기 문구 ③ 코스 전 장소 1점) 중 하나라도 해당하면 보류하는 `judgeReview(memberId, submission)`. 걸린 규칙을 `gate_event.reason`에 남기고(운영자 화면 표시용) G3 기록(releaseActor `admin`). 기준값은 `app_setting`의 새 키 `review.burst_count=3`, `review.burst_hours=24`에서 읽고, 마이그레이션 `backend/migrations/005_review_settings.sql`과 data-model.md §2 초기값 목록에 함께 추가 (FR-063)
- [x] T090 [US4] `backend/src/modules/reviews/learning.ts`: 정상 평가를 `user_pref_weight`에 반영하는 갱신 규칙과, 명시 선호와 실제 평가의 차이가 반복될 때 실제 평가 쪽으로 보정 (FR-064, FR-065). US8 반영 판정에서도 호출
- [x] T091 [US4] `backend/src/modules/reviews/reviews.repo.ts`, `reviews.service.ts`, `reviews.routes.ts`: `GET /courses/{courseCode}/review`(방문 순서 장소 목록, 기한), `POST /courses/{courseCode}/review`(회원·소유자·`completed`·`review.window_days` 이내 검증, 제외 장소 처리, G3 판정 후 `normal`이면 learning 호출, `held`면 `ReviewResult{status:'held'}`) (FR-060~064)
- [x] T092 [US4] `frontend/src/views/user/S6ReviewView.vue`: `UC_05_이용후평가등록_화면설계.html` 흐름. 장소별 별점(키보드 조작 가능한 라디오 그룹)과 후기, "방문 안 함" 제외, 코스 만족도·동선·예산 적합도·재방문 의사. 보류 결과는 "검수 중"만 표시하고 해제 수단을 두지 않는다 (FR-092). 완료 코스에서 진입
- [ ] T093 [US4] `frontend/tests/e2e/us4-review.spec.ts`: 시나리오 9, 10 화면 확인과 axe 검사

**Checkpoint**: 평가가 다음 코스 생성의 취향 점수에 반영된다

---

## Phase 7: User Story 5 - 코스 내 장소 예약하기 (Priority: P3)

**Goal**: S4에서 예약 가능 장소의 시간대와 대기 현황을 보고 예약·대기·취소한다. 연동 실패는 G2로 차단하고 전화 예약을 안내한다. 시뮬레이션임을 화면에 표시한다.

**Independent Test**: quickstart 시나리오 5. 예약 확정, 만석 대기, 연동 실패 G2와 연락처, 취소를 확인한다.

### Tests for User Story 5 ⚠️

- [x] T094 [P] [US5] `backend/tests/integration/reservation.test.ts`: booking-options(시간대, 대기 현황, `simulated`), 확정 시 예약번호와 spot 예약 상태, `settlement_target=true`, 응답에 수수료 없음, 만석 시 `waiting`, 연동 실패 시 조회·예약 모두 G2와 `contactPhone`·코스 유효, 취소 후 "예약 없음", 비회원 예약 401, 타인 예약 취소 404

### Implementation for User Story 5

- [x] T095 [P] [US5] `backend/src/adapters/booking/simulator.ts`: 장소별 시나리오(`available`, `full`, `fail`, `cancel_later`)와 예약번호 생성. 모든 결과에 `simulated: true` (R8)
- [x] T096 [US5] `backend/src/gates/g2.ts`: 연동 실패를 G2 `GateError`(releaseActor `user`, nextActions: 전화 예약, 예약 없이 계속, `contactPhone`=장소 전화번호)로 만들고 기록 (FR-043)
- [x] T097 [US5] `backend/src/modules/reservations/reservations.repo.ts`, `reservations.service.ts`, `reservations.routes.ts`: `GET .../booking-options`, `POST .../reservations`(회원만, 시간·인원 검증, 어댑터 호출, `confirmed`·`waiting`, `is_simulated`, 확정 시 `settlement_target`. 수수료율은 응답에 넣지 않는다), `DELETE /reservations/{id}`(본인, 확인 후 취소) (FR-040~046)
- [x] T098 [US5] `frontend/src/views/user/S4ReservationView.vue`: `UC_03_코스내장소예약_화면설계.html` 흐름. 장소별 시간대·대기 현황, 인원, 확정, 예약번호 확인 내역, 만석 시 대기 등록, G2 `GateBlock`과 전화 걸기 링크, 취소 확인 대화상자, "시뮬레이션 예약" 표시. 비회원에게는 로그인 안내
- [ ] T099 [US5] `frontend/tests/e2e/us5-reservation.spec.ts`: 시나리오 5 화면 확인과 axe 검사

**Checkpoint**: 예약 없이도, 예약이 실패해도 코스가 유효하다

---

## Phase 8: User Story 6 - 제휴 매장 정보 직접 관리하기 (Priority: P3)

**Goal**: 제휴매장관리자가 S7에서 자기 매장만 수정한다. G4 차단, 변경 이력, 가격 급변 검수, 활성 코스 알림.

**Independent Test**: quickstart 시나리오 11~13. 잘못된 시간은 저장 비활성, 40% 인상은 검수 중이며 기존 가격 유지, 다른 매장 접근은 403.

### Tests for User Story 6 ⚠️

- [x] T100 [P] [US6] `backend/tests/integration/partner-place.test.ts`: 사유 없는 저장 400, 시나리오 11(종료 < 시작, 음수 가격 → G4와 오류 필드), 정상 수정의 항목별 전후 값·사유·변경자 이력, 시나리오 12(+40% → `pending` 로그, `place.avg_price` 불변), 임시휴무 등록 후 그날 코스 후보 제외, 활성 코스 소유자에게 전후 값 알림·해당 코스 없으면 알림 없음, 시나리오 13(다른 매장 GET·PATCH 403)

### Implementation for User Story 6

- [x] T101 [US6] `backend/src/gates/g4.ts`: 영업시간·브레이크타임 시작 < 종료(자정 넘김은 사유 안내), 가격 0 이상 검증. 실패 시 G4 `GateError`와 `fields`(releaseActor `store_admin`) (FR-071)
- [x] T102 [US6] `backend/src/modules/places/access.ts`: `assertCanManagePlace(member, placeId)` (`place_manager` 또는 같은 `organization_id`, 아니면 403) (FR-005)
- [x] T103 [US6] `backend/src/modules/places/place-change.service.ts`: 항목별 `place_change_log` 기록, 가격 변동률이 `price.flag_up` 초과 또는 `price.flag_down` 미만이면 `pending`으로 기록하고 가격 미적용, 나머지는 `applied`로 즉시 적용. 적용된 변경마다 `notifyAffectedCourses(placeId, changes)` 호출 (FR-072, FR-073)
- [x] T104 [US6] `backend/src/modules/places/notify-affected.ts`: 해당 장소를 포함한 `active`·`in_use` 현재 버전 코스의 소유자에게 전후 값 알림. 이용 중이고 방문 전이면 `disruption`(`source_log_id` 연결)도 생성. 폐업은 즉시 후보 제외 (FR-074, Edge Case). US8에서도 호출
- [x] T105 [US6] `backend/src/modules/places/partner.routes.ts`: `GET /partner/places`, `GET /partner/places/{placeId}`(신뢰도 경고 포함, `place.stale_days`), `PATCH /partner/places/{placeId}`(G4 → 변경 서비스), `GET /partner/places/{placeId}/change-logs`(검수 결과 포함). 모두 `requireRole('store_admin')` (FR-070, FR-079, FR-082)
- [x] T106 [US6] `frontend/src/views/partner/S7StoreView.vue`: `UC_06_제휴매장정보관리_화면설계.html` 흐름. 매장 선택, 영업시간·브레이크타임·정기휴무·임시휴무·평균 가격 편집, 즉시 G4 검증과 저장 버튼 비활성·오류 항목 표시, 변경 사유 필수, 검수 중 표시와 기존 가격 유지 안내, 변경 이력 표, 신뢰도 경고
- [ ] T107 [US6] `frontend/src/router/index.ts`에 파트너 라우트(`meta.roles: ['store_admin']`) 추가와 `frontend/tests/e2e/us6-store.spec.ts`(시나리오 11, 12 화면 확인과 axe 검사)

**Checkpoint**: 매장 정보 변경이 이력, 검수, 알림으로 이어진다

---

## Phase 9: User Story 8 - 보류 항목 검수하기 (Priority: P3)

**Goal**: 운영자가 보류 평가와 검수 대상 가격 변경을 반영·반려하고 판정 이력을 남긴다. 제휴매장관리자·지자체담당자 계정을 생성·연결·비활성화한다(FR-084).

**Independent Test**: quickstart 시나리오 15~17. 보류 평가를 반영·반려해 평점과 취향 변화를 확인하고, 가격 변경을 판정한다. 운영자가 아니면 403.

**Note**: 보류 평가는 US4, 가격 변경은 US6가 만든다. 테스트는 픽스처로 보류 데이터를 직접 넣어 독립적으로 시험한다.

### Tests for User Story 8 ⚠️

- [x] T108 [P] [US8] `backend/tests/integration/moderation.test.ts`: 보류 평가 목록, 반영 시 `normal`과 평점·가중치 반영, 반려 시 `rejected`와 불변, 가격 변경 반영 시 새 가격·알림 대상 확인·`approved`, 반려 시 기존 가격·`rejected`와 파트너 이력에 결과, 모든 판정에 판정자·시각·메모와 `gate_event` 해제 기록, 시나리오 16(user·store_admin·gov_admin 토큰으로 호출 시 403)
- [ ] T109 [P] [US8] `backend/tests/integration/admin-accounts.test.ts`: 시나리오 17. 운영자가 store_admin 계정을 만들고 매장을 연결하면 그 계정은 연결된 매장만 수정 가능, gov_admin 계정은 기관 연결 필수, 이메일 중복 409, 비활성화 후 로그인 거부와 기존 리프레시 토큰 폐기, 운영자 외 역할 403, `POST /auth/signup`에 `role: 'store_admin'`을 넣어도 `user`로 생성

### Implementation for User Story 8

- [x] T110 [US8] `backend/src/modules/moderation/moderation.repo.ts`, `moderation.service.ts`: 보류 평가 판정(반영이면 `learning.ts` 호출, `resolveGate`), 가격 변경 판정(반영이면 가격 적용과 `notifyAffectedCourses`), 판정 이력 기록을 한 트랜잭션으로 (FR-081~083)
- [x] T111 [US8] `backend/src/modules/moderation/moderation.routes.ts`: `GET /admin/moderation/reviews`, `POST /admin/moderation/reviews/{gateEventId}/decision`, `GET /admin/moderation/price-changes`, `POST /admin/moderation/price-changes/{logId}/decision`. 모두 `requireRole('admin')` (FR-080, FR-083)
- [ ] T112 [US8] `contracts/openapi.yaml`에 계정 관리 경로 추가(`x-fr: [FR-084]`, `x-role: admin`, tag `moderation`): `GET /admin/accounts`(role·status 필터), `POST /admin/accounts`(email, nickname, role ∈ store_admin·gov_admin, 임시 비밀번호, store_admin은 `placeIds`, gov_admin은 `organizationId` 필수), `PATCH /admin/accounts/{memberId}`(status, placeIds, organizationId). 스키마 `AdminAccount`, `AdminAccountCreate`, `AdminAccountUpdate`. 이어서 `npm run gen:api`로 프런트엔드 타입 재생성
- [x] T113 [US8] `backend/src/modules/moderation/accounts.repo.ts`, `accounts.service.ts`, `accounts.routes.ts`: T112 계약 구현. 생성은 한 트랜잭션에서 member(argon2id 해시)와 `place_manager` 행 또는 `organization_id`를 함께 기록. 비활성화 시 `status='disabled'`와 해당 회원의 `refresh_token` 전부 폐기. 운영자 계정은 이 API로 만들 수 없다. 목록의 이메일은 마스킹 (FR-084, R14)
- [x] T114 [US8] `frontend/src/views/admin/ModerationView.vue`: 보류 평가 탭과 가격 변경 탭, 항목 상세(평가 내용과 탐지 사유 / 전후 가격과 변동률), 반영·반려와 메모, 처리 결과 표시. 회원 이메일은 마스킹 (R14)
- [x] T115 [US8] `frontend/src/views/admin/AccountsView.vue`: 기관 계정 목록(역할·상태 필터), 생성 폼(역할 선택에 따라 매장 다중 선택 또는 기관 선택, 임시 비밀번호는 생성 직후 한 번만 표시), 매장 연결 변경, 비활성화 확인 대화상자. AdminLayout 메뉴에 "계정 관리" 추가
- [ ] T116 [US8] `frontend/src/router/index.ts`에 운영자 라우트(`meta.roles: ['admin']`) 추가와 `frontend/tests/e2e/us8-moderation.spec.ts`(시나리오 15, 17 화면 확인과 axe 검사)

**Checkpoint**: G3과 가격 검수가 시스템 안에서 해제된다

---

## Phase 10: User Story 7 - 지역 관광 정보 등록하기 (Priority: P4)

**Goal**: 지자체담당자가 S8에서 관광지, 축제, 체험시설을 등록한다. 중복 병합, 기간 종료 자동 제외, 광고 표시 없음.

**Independent Test**: quickstart 시나리오 14. 등록 후 해당 지역 후보 포함, 중복 시 병합·별도 선택, 종료일 다음 날 후보 제외, 코스에서 일반 장소와 같은 표시.

### Tests for User Story 7 ⚠️

- [x] T117 [P] [US7] `backend/tests/integration/gov-place.test.ts`: 필수 항목 누락 시 400과 누락 필드, 정상 등록 시 `source='government'`·`organization_id`·후보 포함, 위치·명칭 중복 시 `DuplicatePlace` 응답 후 `merge`·`separate` 선택 처리, 행사 종료 작업 후 `is_active=false`와 활성 코스 알림, `GET /gov/places`는 소속 기관 등록분만, 코스 응답에 광고 표시 필드 없음

### Implementation for User Story 7

- [x] T118 [US7] `backend/src/modules/places/duplicate.ts`: 같은 지역에서 정규화한 명칭이 같고 좌표가 일정 거리 이내인 장소 검색. 명칭 정규화는 공백·대소문자·특수문자 제거, 거리는 하버사인. 거리 기준은 `app_setting`의 `place.duplicate_meters=50`에 두고 마이그레이션 `backend/migrations/006_place_settings.sql`과 data-model.md에 추가 (FR-076)
- [x] T119 [US7] `backend/src/modules/places/gov.routes.ts`와 `gov.service.ts`: `GET /gov/places`, `POST /gov/places`(필수 항목 검증, G4 시간 검증 재사용, 중복이면 409 `DuplicatePlace`, `resolution: merge|separate`로 재요청 시 처리, 소속 기관 기록). `requireRole('gov_admin')` (FR-075, FR-005)
- [x] T120 [P] [US7] `backend/src/jobs/event-expiry.ts`: 매일 0시에 종료일이 지난 행사 장소를 비활성화하고 `notifyAffectedCourses` 호출 (FR-077)
- [x] T121 [US7] `frontend/src/views/gov/S8TourismView.vue`: `UC_07_지역관광정보연계_화면설계.html` 흐름. 장소명, 위치(주소와 좌표 입력. 지도 위치 찾기는 좌표 변환 어댑터가 생기기 전까지 좌표 직접 입력), 업종, 실내외, 설명, 영업시간, 행사 기간, 누락 항목 표시, 중복 비교와 병합·별도 선택, 반영 상태. 내 기관 등록 목록
- [ ] T122 [US7] `frontend/src/router/index.ts`에 지자체 라우트(`meta.roles: ['gov_admin']`) 추가와 `frontend/tests/e2e/us7-tourism.spec.ts`(시나리오 14 화면 확인과 axe 검사)

**Checkpoint**: 모든 사용자 스토리가 독립적으로 동작한다

---

## Phase 11: Polish & Cross-Cutting Concerns

**Purpose**: 실제 연동, 배포, 보안, 문서 동기화

### 계정 탈퇴 (FR-006)

**전제**: US4(평가)와 US5(예약)의 테이블 사용 코드가 있어야 통합 테스트가 완전하다.

- [x] T122a `backend/migrations/008_member_withdrawal.sql`: `member.status` CHECK에 `withdrawn` 추가. 탈퇴 회원의 `email`은 `withdrawn-{id}@invalid`로 바꿔 UNIQUE를 유지하고, `nickname`은 `탈퇴한 회원`, `password_hash`는 NULL 허용으로 변경. data-model.md에 같이 적는다
- [x] T122b `backend/src/modules/auth/withdraw.service.ts`와 `DELETE /me`(요청 본문 `{password, confirmCancelReservationIds?}`, `contracts/openapi.yaml`에 `x-fr: [FR-006]` 경로와 스키마를 먼저 추가하고 `npm run gen:api`): 한 트랜잭션에서 ① 비밀번호 재확인 ② 활성 예약(`confirmed`·`waiting`)이 있으면 `confirmCancelReservationIds`에 없을 때 `ConflictError('RESERVATION_CANCEL_REQUIRED')` ③ 예약 취소(어댑터 호출은 실패해도 진행하되 로그) ④ `user_pref_weight`, `consent`, `notification`, `push_subscription`, `refresh_token` 삭제 ⑤ 본인 `course_request`의 개인 조건(동행자, 취향, 위치)과 코스 삭제 ⑥ 정상 평가의 별점은 `member_id`를 보존한 채 후기 본문을 비우고(익명 집계 유지), 보류 평가는 삭제 ⑦ `reservation`의 정산 행은 보존 ⑧ `place_change_log.changed_by`와 `gate_event` 판정자는 `withdrawn` 회원 행을 그대로 가리킨다(이름은 이미 익명) ⑨ member를 T122a 규칙으로 익명화하고 `status='withdrawn'`. 로그인 거부. 운영자 계정은 이 API로 탈퇴할 수 없다
- [x] T122c [P] `backend/tests/integration/withdraw.test.ts`: 시나리오 20. 비밀번호 불일치 403, 활성 예약이 있으면 409 후 취소 확인 시 성공, 탈퇴 후 로그인 거부와 리프레시 토큰 폐기, 개인정보 컬럼에 원본 이메일·닉네임 없음, `v_place_rating`의 평점 불변, 정산 대상 예약 행 보존, 같은 이메일로 재가입 가능
- [ ] T122d `frontend/src/views/user/AccountView.vue`와 라우트: 내 정보와 동의 항목 변경, "회원 탈퇴" 버튼 → 삭제·보존 항목 안내, 활성 예약 목록과 취소 확인, 비밀번호 재입력 대화상자. 탈퇴 후 로그아웃 화면. `frontend/tests/e2e/withdraw.spec.ts`(시나리오 20과 axe 검사)

### 연동·배포·점검

- [ ] T123 [P] `backend/src/adapters/recommendation/claude.ts`: `@anthropic-ai/sdk`, 모델 `ANTHROPIC_MODEL`, `maxRetries: 0`, 구조화 출력(후보 ID, 순서, 체류시간, 근거), `effort: "medium"`. 장소 설명은 데이터 블록으로 분리하고 사용자 후기는 넣지 않는다. 실패 시 규칙 엔진으로 자동 전환하지 않고 G1. `course.engine` 기록 (R5). 구현 전에 `claude-api` 스킬로 SDK 사용법을 확인
- [ ] T124 [P] `backend/tests/unit/claude-adapter.test.ts`: SDK를 모의해 후보 밖 ID, 형식 오류, 시간 초과가 G1이 되는지 검증
- [ ] T125 [P] `backend/src/adapters/routing/kakao.ts`: 키가 있을 때 자동차 구간만 카카오모빌리티 사용, 실패 시 G1 (R6)
- [ ] T126 [P] `backend/Dockerfile`(다단계, `node:20-alpine` 기본, 비루트 사용자)와 `frontend/Dockerfile`(빌드 후 정적 파일 서빙)
- [ ] T127 [P] `deploy/nginx.conf`: HTTPS 종료, `/` → 프런트엔드, `/api` → 백엔드, 보안 헤더. 인증서 경로·도메인·포트는 환경 변수 (R13)
- [ ] T128 [P] `docker-compose.yml`: 프런트엔드, 백엔드, nginx. DB는 외부 팀 DB를 환경 변수로 지정(내부 주소 사용)
- [ ] T129 `.gitlab-ci.yml`: lint → backend test(서비스 컨테이너 `mariadb:12.1`) → frontend test·e2e → 이미지 빌드 → 배포(수동 승인). 비밀 값은 GitLab CI 변수
- [ ] T130 [P] 보안 점검: 로그인·가입 속도 제한, 모든 변경 라우트 Origin 검사, 소유 범위 재검사(코스, 예약, 매장, 기관), 응답에 수수료·타인 개인정보 없음, 통계 쿼리 익명화 (FR-004). 결과를 `specs/001-custom-day-course/checklists/security.md`에 기록
- [ ] T131 [P] 접근성 점검: 모든 화면 키보드 조작, 상태 색+기호, GateBlock 보조기기 낭독, WCAG 2.1 AA 대비 (FR-094). 전 화면 axe 무위반 확인
- [ ] T132 [P] 출시 전 합격 기준 측정(spec Success Criteria, 2026-11-20 확정): SC-002 코스 생성 95%가 30초 안(규칙 엔진과 Claude 엔진 각각 100회), SC-005 변동 감지→알림 95%가 2분 안(T080 기록 시각 기준). 결과를 `specs/001-custom-day-course/research.md`에 추가. 미달이면 원인과 대응을 함께 기록
- [ ] T133 [P] 설계 도면 동기화: FR-080~084 운영 검수·계정 관리 UC를 `design/`에 추가하고, SD_03에 data-model.md 변경(테이블 9개, 컬럼, 뷰)을 반영 (plan.md 위험 "도면과 구현 차이")
- [ ] T133a [P] `specs/001-custom-day-course/quickstart.md`의 시나리오 표에 18~20을 추가한다: 18 사용자 확정 후 방문일 전 장소 변경(허용)과 방문일 당일 지난 구간 변경(차단, 사유), 19 방문 며칠 전 확정 코스에 임시휴무가 생기면 일 단위 점검으로 알림, 20 회원 탈퇴(예약 취소 확인, 익명화 후 평점 유지, 로그인 거부). 변수 목록에 `auth.*`, `watch.daily_hour` 설정을 적는다
- [ ] T134 출시 전 검증: quickstart.md 전체 절차(마이그레이션, 시드, `npm test`, `npm run test:e2e`, 시나리오 1~20 수동 확인)를 실행하고, 합격 기준 SC-002·003·005·009·012의 결과를 표로 `specs/001-custom-day-course/checklists/release.md`에 기록한다. SC-003(조건 준수 100%)은 T043, SC-009(게이트 표시 100%)는 각 스토리 e2e의 GateBlock 확인, SC-012(예약 장애 중 이용 100%)는 T094 결과로 판정. 나머지 SC는 출시 후 운영 목표로 표시만 한다. 문서와 다른 부분은 문서를 고친다

---

## 구현 현황 (2026-11-20)

- **완료 표시([x])**: 구현하고 자동 테스트(백엔드 통합·단위 106개, 프런트엔드 단위 43개)로 확인한 작업이다.
- **미완료([ ])로 남긴 것**: Playwright e2e와 axe(T042, T067, T075, T086, T093, T099, T107, T116, T122, T122d의 e2e), 후보 필터 단위 테스트(T044), 비회원 삭제 테스트(T059), OpenAPI 타입 생성(T037), 서비스 워커·푸시 구독 화면(T084), 계정 API의 OpenAPI 경로(T112)와 계정 통합 테스트 파일(T109), ESLint 설정(T004), Polish 단계의 Claude·Kakao 연동 검증, 배포(Docker, nginx, GitLab CI), 보안·접근성 점검, 출시 전 측정(T123~T134).
- 번호가 문서와 다른 마이그레이션: 로그인 제한 `004`(T027a), 동행자 CHECK `005`(T010), 탈퇴 `010`(T122a), 코스 폐기 표시 `020`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 의존 없음
- **Foundational (Phase 2)**: Setup 완료 후. 모든 사용자 스토리를 막는다
- **US1 (Phase 3)**: Foundational 완료 후. 다른 스토리의 전제(코스 생성, 확정, 완료, legs·validator)
- **US2, US3, US4, US5 (Phase 4~7)**: US1 완료 후 서로 독립. 병렬 진행 가능
- **US6 (Phase 8)**: Foundational 완료 후 시작 가능. 활성 코스 알림 테스트에만 US1 코스 생성이 필요하다
- **US8 (Phase 9)**: Foundational 완료 후. 반영 판정은 US4 `learning.ts`, US6 `notify-affected.ts`를 호출하므로 둘 다 끝난 뒤가 편하다
- **US7 (Phase 10)**: Foundational 완료 후. G4(T101)와 `notifyAffectedCourses`(T104)를 재사용하므로 US6 뒤가 편하다
- **Polish (Phase 11)**: 원하는 스토리가 끝난 뒤. 계정 탈퇴(T122a~T122d)는 US4·US5 뒤에 한다

### Story Dependency Graph

```text
Setup → Foundational ─┬─ US1 (P1, MVP) ─┬─ US2 (P2)
                      │                 ├─ US3 (P2)
                      │                 ├─ US4 (P2) ─┐
                      │                 └─ US5 (P3)  │
                      └─ US6 (P3) ───────────────────┼─ US8 (P3)
                                   └─ US7 (P4)        │
                                                      └─ Polish
```

### Within Each User Story

- 테스트를 먼저 작성하고 실패를 확인한다
- 게이트·리포지토리 → 서비스 → 라우트 → 화면 → e2e 순서
- 스토리 완료 후 다음 우선순위로 넘어간다

### Parallel Opportunities

- Phase 1: T003~T006 병렬
- Phase 2: T017~T019, T021~T023, T033~T036, T039, T041, T042 병렬. 마이그레이션 T010~T013은 순서대로
- US1 완료 후: US2, US3, US4, US5를 서로 다른 개발자가 병렬로 진행
- US6는 Foundational 직후부터 US1과 병렬 가능
- 각 스토리의 테스트 작업([P])은 서로 병렬
- Phase 11: T132, T134를 제외하고 대부분 병렬

---

## Parallel Example: User Story 1

```bash
# 테스트를 동시에 작성
Task: "T043 backend/tests/integration/course-create.test.ts"
Task: "T044 backend/tests/unit/candidate-filter.test.ts, course-validator.test.ts"

# 서로 다른 파일의 구현을 동시에
Task: "T045 backend/src/modules/regions/*"
Task: "T047 backend/src/modules/auth/taste.*"
Task: "T058 backend/src/jobs/auto-complete.ts"
Task: "T060 frontend/src/components/CourseCard.vue"
Task: "T061 frontend/src/components/LegRow.vue"
```

## Parallel Example: US1 이후 스토리

```bash
Developer A: Phase 4 (US2 수정)
Developer B: Phase 5 (US3 재구성)
Developer C: Phase 6 (US4 평가)
Developer D: Phase 7 (US5 예약)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 Setup
2. Phase 2 Foundational (스토리 전체를 막는다)
3. Phase 3 US1
4. **멈추고 검증**: quickstart 시나리오 1~3, 규칙 엔진으로 동작
5. 시연 또는 배포

### Incremental Delivery

1. Setup + Foundational → 기반 완성
2. US1 → 시연 (MVP)
3. US2·US3·US4 (P2) → 수정, 재구성, 학습 고리
4. US5·US6·US8 (P3) → 예약, 매장 관리, 검수
5. US7 (P4) → 관광 정보
6. Polish → Claude 엔진, 배포, 점검

### 작업 수행 시 활용할 스킬 (Intent-Tasks.md)

`Intent-Tasks.md`가 적은 스킬 중 이 환경에서 실제로 호출되는 것은 `frontend-design:frontend-design`과 `claude-api`뿐이다. 나머지(component-architecture, responsive-layout, animation-ux, api-development, database-design, authentication)는 별도 스킬이 아니므로, 같은 관점을 해당 작업의 점검 기준으로 쓴다.

| 작업 | 활용 | 비고 |
|---|---|---|
| T033~T036, T039, T060~T061, T072, T083 (공통 컴포넌트) | `frontend-design:frontend-design` + component-architecture 관점 | 재사용 단위와 props를 SD_04 컴포넌트(C1~C3) 기준으로 나눈다 |
| T063, T064, T073, T085, T092, T098, T106, T114, T115, T121, T122d (화면) | `frontend-design:frontend-design` + responsive-layout 관점 | 모바일 우선, 해당 `UC_*_화면설계.html`과 SD_04 토큰 |
| T010~T013, T122a, T027a (스키마) | database-design 관점 | `data-model.md`와 마이그레이션 동시 수정 |
| T024~T028, T027a, T122b (인증) | authentication 관점 | R3(쿠키, 회전 토큰), FR-001a |
| T123 (Claude 엔진) | `claude-api` | SDK 호출 전에 읽는다 |

### 구현 전 사용자 결정 (research.md)

- Node 20 유지 또는 22 전환 (T002, T126의 한 줄)
- 성공 기준 수치 확정 (SC-001~012 제안값)
- `ANTHROPIC_API_KEY`, 지도·날씨 키, 예약 파트너 계약, 배포 서버·도메인·GitLab 구성. 없으면 시뮬레이터와 로컬 실행으로 진행한다

---

## Notes

- [P] = 다른 파일, 미완료 작업 의존 없음
- [Story] 라벨로 요구사항 추적. 엔드포인트별 FR은 openapi `x-fr` 참고
- 작업 또는 논리 단위마다 커밋한다
- 체크포인트에서 스토리를 독립적으로 검증한다
- 피할 것: 모호한 작업, 같은 파일 동시 수정, 스토리 독립성을 깨는 교차 의존
