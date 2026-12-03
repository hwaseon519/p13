# Research: 맞춤 하루코스 2차 개선

**작성일**: 2026-12-03
**확인 방법**: "코드"는 저장소의 1차 구현을 직접 읽은 결과, "웹"은 웹 검색 결과(출처 링크), "판단"은 근거를 바탕으로 한 결정이다. 웹 결과 중 수치는 도입 직전에 공식 콘솔에서 다시 확인한다.

## 기존 구현 실측 (코드)

| 항목 | 결과 | 2차에 주는 의미 |
|---|---|---|
| 마이그레이션 실행기 | `backend/src/db/migrate.ts`. `migrations/NNN_*.sql`을 이름순으로 한 번씩 실행하고 `schema_migrations`에 기록한다. 파일 하나를 `multipleStatements`로 실행하며 트랜잭션이 없다 | MariaDB DDL은 자동 커밋이라 중간 실패 시 일부만 반영된다. **모든 2차 문장은 다시 실행해도 안전하게(`IF NOT EXISTS`, `INSERT IGNORE`) 쓴다** |
| 배포 시 마이그레이션 | `check_project.sh start/restart`가 기본으로 마이그레이션을 실행한다(`--no-migrate`로 건너뜀) | 재시작만으로 팀 DB 스키마가 바뀐다. **백업 후 마이그레이션 → 재시작** 순서를 강제한다(quickstart) |
| 지역 | `region(region_code, name, short_name, parent_code)`. `parent_code`는 있지만 FK가 없고 1차 시드는 모두 NULL. 시드 코드는 `seoul-*` 9개 | 상하 관계용 컬럼이 이미 있어 재사용한다 |
| 지역 목록 API | `GET /regions`가 모든 지역을 이름순으로 반환, `regionCode/name/parentCode/activePlaceCount` | 응답 필드는 유지하고 필터와 필드만 더한다(FR-225) |
| 장소 | `place`에 주소, 좌표, 평균 가격, 영업·브레이크 시간, 주차, 예약, 전화, 설명, `source_type`(partner/government/crawl/seed) 있음. 사진 없음 | 사진 3개 컬럼만 추가. `source_type` CHECK에 값 추가 |
| 휴무 | `place_weekly_closure`, `place_temp_closure` 있음 | 관리자 화면에서 그대로 사용 |
| 변경 이력 | `place_change_log`(항목, 전후 값, 사유 필수, 변경자, 검수 상태) | 관리자 수정도 같은 표에 기록(FR-326) |
| 코스 시각 | `planner.timePlan()`이 `arriveMin/startMin/departMin`을 계산하지만 `course_spot`에 저장하지 않음. 저장 지점은 `generate.service.ts`와 `version.service.ts` 두 곳 | 컬럼 3개 추가 후 두 INSERT에 값 추가 |
| 날씨 | `WEATHER_PROVIDER`는 `simulator`만. 시나리오 `clear/rain/no_forecast/fail`. `course.rain_expected`, `course.weather_applied` 저장. 추천 엔진 `rule.ts`는 비 시간대 실외 감점, 변동 감시 `detect.ts`는 `f.rain` 사용 | 강수 형태를 더하되 `rain` 불리언은 "비 또는 눈"으로 의미를 넓혀 유지 → 기존 호출부 무변경 |
| 코스 삭제 | `course.discarded_at`은 거부·만료된 **재구성 제안**을 이력에서 빼는 용도(마이그레이션 020) | 사용자 삭제와 의미가 달라 **재사용하지 않는다** |
| 현재 버전 | 뷰 `v_current_course`(코드별 최신 버전) 있음 | 저장 목록·대시보드에서 재사용 |
| 홈 통계 | `GET /dashboard/overview`(공개), `GET /dashboard/me` | 공개 통계는 유지, 관리자 집계는 새 경로 |
| 권한 | `rbac/permissions.ts`에 `dashboard:admin`(운영 대시보드 조회)이 이미 있음. 프런트 `permissions.spec.ts`가 역할별 권한 목록을 **정확히 비교** | 대시보드는 기존 권한 재사용. 새 권한 2개 추가 시 이 테스트 기대값 수정 필요(RG-27 예외로 기록) |
| 대안 후보 | `GET /courses/:code/spots/:spotId/alternatives`, `change-preview`, `change` 있음 | 실내 필터 쿼리만 추가 |
| 시드 | `seed.ts`는 시드 지역을 지울 때 하위 지역·장소·코스가 있으면 지우지 않음. 지역 INSERT는 `INSERT IGNORE` | 2차에서 넣은 시·도 상위 행과 `parent_code`가 시드 재실행으로 지워지거나 덮이지 않는다 |
| 반응형 | `@media` 규칙이 공통 스타일 6개, 화면별 소수 | 공통 스타일 중심으로 보강 |

## R1. 지역 계층과 공개 여부

- **Decision**: 기존 `region` 표에 `level`(province/district, 기본 district), `is_open`(기본 TRUE), `center_lat/center_lng`, `sort_order`를 추가한다. 17개 시·도를 `level='province'` 행으로 넣고, 기존 `seoul-*` 9개의 `parent_code`를 `seoul`로 채운다. 코스 요청은 district만 허용한다.
- **Rationale**: `parent_code`가 이미 있어 새 표가 필요 없다. 기본값 덕분에 1차 테스트 픽스처(지역 INSERT에 새 컬럼 없음)가 그대로 district·공개로 들어가 회귀가 없다. 지역 코드 체계(`seoul-mapo`)를 유지해 기존 코스·장소·조직의 참조가 바뀌지 않는다(RG-26).
- **Alternatives**: 시·도 별도 표 — 지역 참조가 두 갈래가 되고 G0 뷰를 바꿔야 해 기각. 코드 앞부분(`seoul-`)으로 시·도 추론 — 세종처럼 하위가 없는 경우와 이름 표시를 처리하기 어려워 기각.

## R2. 코스 장소 방문 시각 보존

- **Decision**: `course_spot`에 `arrive_time`, `start_time`, `end_time`(TIME, NULL 허용)을 추가하고, 새 코스·새 버전 저장 시 `timePlan()` 결과를 함께 저장한다. 기존 행은 일회성 보정 스크립트로 채우고, 보정 전이거나 계산이 불가능한 행은 조회 시 같은 함수로 계산해 응답한다.
- **Rationale**: FR-251은 다시 열어도 같은 시각을 요구한다. 조회 때마다 계산하면 장소의 영업시간이 나중에 바뀔 때 지난 코스의 시각이 달라진다. 1차 행을 지우거나 다시 만들지 않고 NULL만 채워 데이터를 보존한다.
- **Alternatives**: 매번 계산만 — 위 이유로 기각. 분 단위 정수 저장 — 화면·API가 HH:MM을 쓰고 1차 `time_from/time_to`가 TIME이라 일관성을 위해 TIME.

## R3. 실제 날씨 예보 (기상청)

- **Decision**: 새 어댑터 `KmaWeatherProvider`를 추가하고 `WEATHER_PROVIDER=kma`일 때만 쓴다. 방문일이 3일 안이면 단기예보(시간 단위 `PTY`), 그 뒤 10일까지는 중기예보(오전/오후)를 쓴다. 지역 중심 좌표를 기상청 격자(nx, ny)로 변환하는 함수를 `lib/`에 둔다. 결과는 (격자, 발표 시각) 단위로 메모리에 캐시한다. 테스트·개발은 시뮬레이터를 계속 쓰고, 시뮬레이터 시나리오에 `snow`, `mixed`를 추가한다.
- **Rationale**: 공공데이터포털 "기상청_단기예보 조회서비스"(`getVilageFcst`, 격자 nx·ny 입력)는 무료이고 개발계정 트래픽 10,000건이다(웹). 강수형태 `PTY`는 0 없음, 1 비, 2 비/눈, 3 눈, 4 소나기로 눈을 구분할 수 있다(웹). 1차 시뮬레이터의 "10일 이후 예보 없음" 규칙과 범위가 맞는다(코드).
- **매핑**: PTY 1·4 → rain, 2 → mixed, 3 → snow, 0 → none. 중기예보의 "비/눈/비/눈" 문구도 같은 값으로 바꾼다. 추천·변동 감시에 넘기는 `rain` 불리언은 `precip ≠ none`으로 정의해 기존 코드를 그대로 둔다.
- **장애 처리**: 키 없음·한도 초과·응답 오류는 `available=false`로 돌려 1차처럼 날씨 반영 없이 생성한다(FR-285).
- **Alternatives**: 기상청 API허브(apihub.kma.go.kr) — 같은 자료, 별도 회원 체계라 공공데이터포털로 통일. 민간 날씨 API — 유료·해외 격자라 기각.
- **확인 필요**: 트래픽 10,000이 일 단위인지, 운영계정 상향 조건(활용사례 등록). 키 승인까지 1~2시간 걸린다(웹).

## R4. 지도 표시 (카카오맵 Web SDK)

- **Decision**: 1차 길찾기에 쓰는 카카오 개발자 앱에서 JavaScript 키를 발급하고, 지도 SDK를 결과 화면에서만 필요할 때 동적으로 불러온다(`autoload=false` 후 `kakao.maps.load`). 키는 프런트엔드 빌드 변수 `VITE_KAKAO_MAP_KEY`로 넣는다(`frontend/.env.local`, `.gitignore`의 `.env.*` 규칙으로 제외). 동선은 방문 순서대로 좌표를 잇는 `Polyline`, 장소는 번호가 있는 `CustomOverlay`로 그린다. 키가 없거나 로드 실패, 429(한도 초과)면 대체 안내를 보인다.
- **Rationale**: 지도 Web(JavaScript) SDK 무료 쿼터는 300,000건이며 소진 시 429 오류가 난다(웹). 무료 쿼터는 계정에서 처음 카카오맵 API를 활성화한 앱에만 주어진다(웹) → 1차 길찾기 앱을 재사용해야 한다. 도메인이 등록과 다르면 401 domain mismatched(웹) → `http://p13.sumzip.com:9513`과 `http://localhost:9513`을 정확히 등록한다. JavaScript 키는 브라우저에 노출되는 구조라 도메인 제한으로 보호한다.
- **Alternatives**: Leaflet + OpenStreetMap — 키가 필요 없지만 새 라이브러리와 타일 서버 이용 정책 검토가 필요하고 국내 지도 표기 품질이 낮아 대안으로만 둔다. 실제 도로 경로선 — 길찾기 응답의 경로 좌표를 저장해야 해 범위 밖(spec Assumptions).
- **확인 필요**: `autoload=false` 사용법과 도메인 등록 형식(포트 포함)은 공식 문서에서 구현 직전에 확인한다.

## R5. 장소 사진 출처

- **Decision**: `place`에 `photo_url`, `photo_source`, `photo_license`를 추가한다. 우선순위는 (1) 매장·기관·관리자가 올린 사진 URL, (2) 한국관광공사 TourAPI 대표 이미지(관광지·문화시설·축제·체험), (3) 업종별 기본 그림. TourAPI 자료는 **실행 중 호출하지 않고** 데이터 준비 스크립트가 일괄 등록 CSV(R8)로 바꿔 관리자가 검토 후 올린다. 사진 원본 파일은 받지 않고 URL만 저장한다.
- **Rationale**: 관광공사 관광정보 서비스는 공공누리 1유형·3유형 이미지를 제공하며, 명예훼손 등 일반 정서에 반하는 용도와 기업 CI·BI 이용을 금지한다(웹). 3유형은 변경 금지이므로 **자르기·덧그리기 없이 원본 비율로 표시**하고 출처를 함께 표시한다. 국문 서비스의 이미지별 유형은 항목마다 다를 수 있어 `photo_license`에 유형을 저장하고 유형을 모르는 사진은 쓰지 않는다. 카카오 로컬 API는 사진을 주지 않고, Google Places 사진은 유료·저장 제한이 있어 기각(2차 요구사항 4장).
- **Alternatives**: 사진 파일 업로드 저장 — 저장소·백업 용량과 업로드 보안 검토가 필요해 2차에서는 URL만. 
- **확인 필요**: 국문 서비스(KorService2) 대표 이미지의 공공누리 유형 표기 방식(웹 검색으로 확정하지 못함).

## R6. 코스 저장과 삭제

- **Decision**: 새 표 `member_course_state(member_id, course_code, saved_at, deleted_at)` 하나로 저장과 삭제(숨김)를 함께 관리한다. 코스 버전과 무관하게 `course_code` 단위다. 삭제된 코드는 소유자 목록·조회에서 404로 보이고, 평가·통계·정산 기록은 그대로다.
- **Rationale**: 코스는 버전마다 행이 있어(`course_code, version_no`) 코스 행에 표시하면 새 버전마다 복사해야 한다. `course.discarded_at`은 제안 거부용으로 의미가 다르다(코드). 표를 하나로 두면 "저장했다가 삭제" 같은 상태를 한 행에서 판단한다.
- **Alternatives**: `course`에 `saved_at/hidden_at` 컬럼 — 버전 복사 문제로 기각. 저장·삭제 별도 표 2개 — 조인만 늘어 기각.

## R7. 관리자 장소 관리와 기존 매장 흐름의 공유

- **Decision**: 제휴매장 수정 서비스(`place-change.service.ts`)의 검증(G4), 변경 이력, 영향 코스 알림(`notify-affected.ts`)을 함수로 나눠 관리자 경로에서도 호출한다. 관리자 변경은 가격 급변 검수 대상이 아니다(관리자가 검수자이므로 `review_status='applied'`). 등록은 지자체 등록 서비스(`gov.service.ts`)의 중복 판정을 재사용한다. 삭제는 `is_active=FALSE`.
- **Rationale**: 같은 규칙을 두 번 구현하지 않는다(1차 "판정은 한 곳에서" 원칙). 비활성화는 1차 추천 후보 쿼리가 이미 `is_active=TRUE`로 거르므로 추천 반영이 자동이다.
- **Alternatives**: 관리자용 별도 서비스 — 규칙이 갈라져 기각.

## R8. 장소 일괄 등록

- **Decision**: CSV(UTF-8, 쉼표 구분, 첫 줄 머리글) 한 형식만 받는다. 업로드 → 서버가 메모리에서 파싱·검증 → 결과를 `place_import_job`에 "미리보기"로 저장 → 사용자가 확정하면 오류 없는 행만 한 트랜잭션으로 등록한다. 파일 원본은 디스크에 저장하지 않는다. 한 번에 최대 1,000행(`app_setting`의 `import.max_rows`). 파서는 `csv-parse`(동기 API)를 추가한다.
- **Rationale**: 미리보기와 확정 사이에 파일을 다시 올리지 않게 하면서 원본 파일이 서버·저장소에 남지 않는다(.gitignore `uploads/` 규칙과 일치). 따옴표 안 쉼표·줄바꿈 처리를 직접 구현하면 오류가 잦아 검증된 파서를 쓴다.
- **Alternatives**: 엑셀(.xlsx) — 의존성이 크고 서식 문제가 많아 제외. 파일 저장 후 비동기 처리 — 1,000행 규모에서는 불필요.

## R9. 관리자 대시보드 집계

- **Decision**: 저장하지 않고 요청마다 SQL로 집계한다. 추천 건수는 `course`의 버전 1 행(`version_no=1`, `status ≠ 'failed'`)의 `created_at` 기준, 지역별은 `course_request.region_code` 기준, 인기 장소는 기간 내 코스의 최신 버전(`v_current_course`)에 포함된 횟수, 만족도는 `course_review`의 정상 평가. 사용자 수는 `member.status ≠ 'withdrawn'`. 그래프는 새 라이브러리 없이 SVG 컴포넌트로 그린다(1차 `RegionBars.vue` 방식).
- **Rationale**: 데이터 규모(단일 인스턴스, 수천~수만 코스)에서 실시간 집계로 5초 기준(SC-207)을 충분히 맞춘다. 집계 표를 두면 정합성 관리가 늘어난다. 기간 조건 컬럼에 인덱스(`course.created_at`, `member.created_at`)를 추가한다.
- **Alternatives**: 차트 라이브러리 — 번들 크기와 스타일가이드 토큰 적용 비용 대비 이점이 적어 기각. 야간 집계 표 — 범위 밖.

## R10. 권한 키

- **Decision**: 대시보드는 기존 `dashboard:admin`을 쓴다. 새 권한 `place:manage_all`(전체 장소 관리·일괄 등록), `region:manage`(추천 지역 관리)를 운영자 역할에 추가한다. 지자체담당자의 관할 일괄 등록은 기존 `place:register_gov`로 허용한다.
- **Rationale**: 1차 RBAC 구조(라우트 권한 + 서비스 계층 소유 범위 재검사)를 그대로 쓴다. 기존 키를 다른 뜻으로 재사용하지 않는다.
- **영향**: 프런트 `src/tests/permissions.spec.ts`의 운영자 권한 기대값을 바꿔야 한다. RG-27의 "테스트를 고쳐야 하면 이유를 기록" 조건에 따라 plan.md Complexity Tracking에 기록한다.

## R11. 모바일 점검 자동화

- **Decision**: Playwright 설정에 모바일 프로젝트 2개(iPhone 13, Pixel 7 장치 프로필)와 360px 뷰포트 프로젝트를 추가하고, 대상 화면마다 `document.documentElement.scrollWidth ≤ innerWidth`, 글자 크기, 누르는 영역 크기를 검사하는 테스트를 둔다. 접근성 검사(axe)는 1차 설정을 그대로 쓴다.
- **Rationale**: FR-305와 SC-206은 측정 가능한 기준이라 자동 검사로 회귀를 막을 수 있다.

## R12. 배포와 데이터 보존

- **Decision**: 배포 조건은 1차와 같다(도메인 p13.sumzip.com, 프런트엔드 9513, 백엔드 9533, DB `ABC9pioneer13`). 팀 DB 마이그레이션 전 Docker 컨테이너의 `mariadb-dump`로 전체 백업을 받고(Homebrew 바이너리 금지 규칙), 같은 마이그레이션을 테스트 DB(`docker-compose.test.yml`)에서 먼저 통과시킨다. 2차 마이그레이션은 컬럼·표·행 추가와 CHECK 확장만 하고 기존 컬럼 삭제·이름 변경·타입 축소를 하지 않는다.
- **Rationale**: 실행기에 트랜잭션이 없어(코드) 실패 시 되돌릴 방법은 백업 복원이 가장 확실하다. 추가 전용 변경은 1차 코드가 새 스키마에서도 그대로 동작하게 해 단계적 배포와 되돌리기가 쉽다.

## 출처 (웹)

- [기상청_단기예보 조회서비스 (공공데이터포털)](https://www.data.go.kr/data/15084084/openapi.do)
- [기상청 API 호출 정리 (PTY 코드)](https://parkgihyeon.github.io/project/weather-api3)
- [단기예보 파라미터 설명 (iotnbigdata)](https://iotnbigdata.tistory.com/778)
- [카카오맵 API 공통 가이드](https://developers.kakao.com/docs/latest/ko/kakaomap/common)
- [Kakao Developers 쿼터](https://developers.kakao.com/docs/latest/ko/getting-started/quota)
- [카카오맵 API 활성화·추가 쿼터 공지 (devtalk)](https://devtalk.kakao.com/t/api/141107)
- [카카오맵 API FAQ (devtalk)](https://devtalk.kakao.com/t/faq-api/125610)
- [한국관광공사 영문 관광정보서비스 (공공데이터포털, 이미지 이용 조건)](https://www.data.go.kr/data/15101753/openapi.do?format=md)
- [관광정보 개방 서비스(TourAPI) 이용 안내](https://studygov.kr/blog/13071-tourism-info-service/)
