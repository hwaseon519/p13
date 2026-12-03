# 2차 작업 기준선과 점검 기록

## 1차 기준선 (T006, 2026-12-03)

| 항목 | 결과 |
|---|---|
| 백엔드 `npx vitest run` | 14개 파일, 106개 테스트 모두 통과 |
| 프런트엔드 `npx vitest run` | 5개 파일, 43개 테스트 모두 통과 |
| 프런트엔드 e2e (`tests/e2e`) | 1차 e2e 테스트 파일 없음. Playwright 미설치 |
| 테스트 DB | `docker-compose.test.yml` 컨테이너 `harucourse-mariadb-test`(3307) |

**테스트 DB 메모**: 기존 `harucourse_test`는 표 32개가 있으나 `schema_migrations`가 비어 있어(이전 실행 중단으로 추정) 마이그레이션이 `Table 'region' already exists`로 실패했다. 기존 DB는 건드리지 않고 1차 `tests/env.ts`가 허용하는 이름 규칙으로 `harucourse_test_v2`를 새로 만들어 사용했다. 실행: `TEST_DB_NAME=harucourse_test_v2 npx vitest run`.

## 2차 점검 (T110·T111, 2026-12-03)

실행 환경: 테스트 컨테이너(3307)의 `harucourse_e2e` DB(마이그레이션 001~038 + 1차 시드), 백엔드 9598(`NODE_ENV=test`, 규칙 엔진, 날씨 시뮬레이터, 경로 추정), 프런트엔드 개발 서버 9599. 팀 DB는 쓰지 않았다.

### 자동 테스트

| 항목 | 결과 |
|---|---|
| 백엔드 `TEST_DB_NAME=harucourse_test_v2 npx vitest run` | 28개 파일, 166개 테스트 통과 (1차 106개 포함) |
| 프런트엔드 `npx vitest run` | 8개 파일, 60개 테스트 통과 (1차 43개 포함, 권한 기대값 1건은 RG-27 예외로 갱신) |
| 프런트엔드 `npx vue-tsc --noEmit` | 오류 0 |
| e2e `tests/e2e/mobile-layout.spec.ts` (Playwright, Chromium) | 12개 시나리오 × 4개 기기(desktop, iphone-13, pixel-7, mobile-360) = 48개 통과 |

### 접근성(T110)

axe-core(`wcag2a`, `wcag2aa`, `region` 규칙 제외)로 홈·조건 입력·로그인·회원가입·내 코스(저장 탭)·코스 결과·상세 창·코스 수정·운영자 4화면(현황판, 장소 관리, CSV 일괄 등록, 운영 지역)을 검사해 위반 0건. 점검 중 고친 것:

- 좁은 화면 진행 단계 버튼의 글자를 `display:none`으로 숨겨 버튼 이름이 사라짐(1차 결함) → 시각적으로만 숨김
- 변화 없음 배지(`.delta.flat`)·선택된 장소 보조 글자 대비 부족 → `--text-2`
- 저장 탭에 `role=tab`과 `aria-pressed` 혼용 → 토글 버튼 묶음(`role=group`)
- 그래프 막대 `g`에 역할 없이 `aria-label` → `role=img`
- 640px 이하 버튼·칩·요일 선택 44px, 입력칸 16px (FR-302~304)

### 성능(T111)

| 기준 | 측정 | 결과 |
|---|---|---|
| SC-202 코스 생성 95% 30초 이내 | 20회 생성(서울 3개 지역, 대중교통·자동차 교대, 규칙 엔진) | p50 130ms, p95 133ms, 최대 147ms |
| SC-207 대시보드 기간 변경 5초 이내 | 30일·90일·1년 | 4~6ms |
| SC-208 지도·날씨·사진 장애 시 생성·조회·확정 성공 | 지도 키 없음: e2e에서 대체 안내 표시와 결과 화면 정상 / 날씨 실패: `weather-v2.test.ts`(생성 성공, `weatherApplied=false`) / 사진 실패: `course-v2.spec.ts`(기본 그림으로 교체) | 통과 |

측정 한계: 서울 밖 지역은 테스트 픽스처(`region-v2.test.ts`, 부산 해운대구 36곳)로 생성 성공만 확인했고 시간은 같은 엔진·같은 데이터 규모라 위 수치와 같은 범위로 본다. Claude 엔진과 실제 기상청·카카오 응답 시간은 키가 없어 측정하지 못했다.
