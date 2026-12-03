# Quickstart: 맞춤 하루코스 2차 개선

2차 구현의 실행·배포·검증 절차다. 아직 2차 코드는 없으며, 이 문서가 구현 완료 기준이 된다. 1차 절차([1차 quickstart](../001-custom-day-course/quickstart.md))는 그대로 유효하고, 여기서는 달라지는 부분만 적는다.

## 배포 조건 (1차와 같음)

| 항목 | 값 |
|---|---|
| 도메인 | p13.sumzip.com (공유기 포트포워딩) |
| 프런트엔드 | 9513 — 브라우저가 보는 유일한 출처. `/api`를 백엔드로 프록시 |
| 백엔드 | 9533 |
| DB | 팀 MariaDB `ABC9pioneer13` (접속 정보는 `backend/.env`에만) |
| 실행 | `./check_project.sh start | stop | restart | status` |

## 1. 새 환경 변수

값은 저장소와 문서에 적지 않는다. `backend/.env.example`, 새 `frontend/.env.example`에는 **키 이름만** 추가한다.

```dotenv
# backend/.env
WEATHER_PROVIDER=simulator     # 운영에서 실제 예보를 쓰려면 kma
KMA_SERVICE_KEY=               # 공공데이터포털 "기상청_단기예보 조회서비스"·"중기예보 조회서비스" 인증키
```

```dotenv
# frontend/.env.local  (.gitignore의 .env.* 규칙으로 커밋되지 않음)
VITE_KAKAO_MAP_KEY=            # 카카오 개발자 콘솔의 JavaScript 키 (1차 길찾기와 같은 앱)
```

**외부 콘솔 설정**

1. 카카오 개발자 콘솔 → 1차 길찾기 앱 → 플랫폼 키 → JavaScript 키 → JavaScript SDK 도메인에 `http://p13.sumzip.com:9513`, `http://localhost:9513`을 등록하고 카카오맵 API를 활성화한다. 무료 쿼터는 계정에서 처음 활성화한 앱에만 주어지므로 새 앱을 만들지 않는다.
2. 공공데이터포털에서 기상청 단기예보·중기예보 조회서비스를 활용 신청한다(승인 후 1~2시간 뒤 호출 가능).
3. 키가 없으면 지도는 대체 안내, 날씨는 시뮬레이터로 동작한다. 기능 전체는 키 없이도 시험할 수 있다.

## 2. 개발 실행

```bash
cd backend && npm install && npm run migrate && npm run backfill:spot-times && npm run dev
cd frontend && npm install && npm run dev
```

`npm run migrate`는 `backend/.env`의 DB에 적용된다. **개발 중에는 `.env`가 팀 DB를 가리키지 않게 하거나**, 아래 3절 절차를 먼저 따른다.

## 3. 팀 DB 마이그레이션 (기존 데이터 보존)

`check_project.sh start/restart`는 기본으로 마이그레이션을 실행한다. 2차 배포에서는 아래 순서를 지키고, 재시작은 `--no-migrate`로 한다.

```bash
# 0) 백엔드 중지 (마이그레이션 중 쓰기 방지)
./check_project.sh stop

# 1) 백업 — Homebrew mysql 대신 Docker 컨테이너의 mariadb-dump를 쓴다.
#    비밀번호는 .env에서 읽어 환경 변수로만 넘기고 화면에 찍지 않는다.
mkdir -p backups
set -a; . backend/.env; set +a
docker run --rm -e MYSQL_PWD="$DB_PASSWORD" mariadb:12.1 \
  mariadb-dump -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" \
  --single-transaction --routines --triggers "$DB_NAME" \
  > "backups/backup_${DB_NAME}_$(date +%Y%m%d_%H%M).sql"
ls -l backups/   # 크기가 0이 아닌지 확인
```

`backups/`는 `.gitignore`에 추가한다(2차 구현 첫 작업). 덤프 파일은 저장소에 커밋하지 않는다.

```bash
# 2) 충돌 점검 — 시·도 코드가 이미 쓰이고 있지 않은지 (0이어야 한다)
docker run --rm -e MYSQL_PWD="$DB_PASSWORD" mariadb:12.1 \
  mariadb -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" -e \
  "SELECT COUNT(*) FROM region WHERE region_code IN ('seoul','busan','daegu','incheon','gwangju','daejeon','ulsan','sejong','gyeonggi','gangwon','chungbuk','chungnam','jeonbuk','jeonnam','gyeongbuk','gyeongnam','jeju');"

# 3) 테스트 DB에서 같은 마이그레이션 먼저 통과 (5절 자동 검증)

# 4) 팀 DB 적용과 시각 보정
cd backend && npm run migrate && npm run backfill:spot-times && cd ..

# 5) 적용 확인
docker run --rm -e MYSQL_PWD="$DB_PASSWORD" mariadb:12.1 \
  mariadb -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" -e \
  "SELECT name FROM schema_migrations WHERE name >= '030_' ORDER BY name;
   SELECT COUNT(*) AS courses, SUM(precip_type IS NULL AND weather_applied) AS unfilled_weather FROM course;
   SELECT COUNT(*) AS spots, SUM(start_time IS NULL) AS unfilled_times FROM course_spot;"

# 6) 재시작
./check_project.sh start --no-migrate && ./check_project.sh status
```

**기대 결과**: 030~038 9개 기록, `unfilled_weather` 0, `unfilled_times` 0(좌표·구간이 없는 비정상 1차 행은 예외로 로그에 남는다). 1차에 만든 코스 몇 개를 열어 내용이 같은지 확인한다.

**실패 시**: 원인을 고친 뒤 `npm run migrate`를 다시 실행한다(모든 문장이 재실행 안전). 되돌려야 하면 1)의 덤프로 복원한다.

```bash
docker run --rm -i -e MYSQL_PWD="$DB_PASSWORD" mariadb:12.1 \
  mariadb -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" < backups/backup_<파일>.sql
```

## 4. 지역 데이터 준비 (서울 밖 지역 공개)

1. 운영자 → 추천 지역 관리에서 시·군·구를 만든다(비공개로 생성).
2. 준비 스크립트(`npm run prepare:tourapi -- --region busan-haeundae`, 2차 구현)가 공공 관광정보로 관광지·체험시설 초안 CSV를 `backend/uploads/`(커밋 제외)에 만든다. 맛집·카페의 가격·영업시간은 운영자가 CSV에 보완한다.
3. 운영자 → 장소 관리 → 일괄 등록에 CSV를 올려 미리보기에서 오류를 확인하고 확정한다.
4. 추천 지역 관리에서 활성 장소가 30곳 이상(기준 충족)인지 보고 공개한다.

## 5. 자동 검증

```bash
docker compose -f docker-compose.test.yml up -d       # 테스트 전용 MariaDB(3307). 팀 DB를 쓰지 않는다
cd backend && npm test                               # 1차 테스트 + 2차 통합 테스트
cd frontend && npm test && npm run test:e2e          # 모바일 프로젝트(iPhone 13, Pixel 7, 360px) 포함
```

**회귀 기준(RG-27)**: 1차 테스트 파일은 고치지 않는다. 예외는 `frontend/src/tests/permissions.spec.ts`의 운영자 권한 기대값 1곳이며, 이유는 plan.md Complexity Tracking에 있다.

## 6. 시나리오 검증

1차 시나리오 1~17을 먼저 다시 실행해 결과가 같은지 확인한 뒤(회귀), 아래를 확인한다.

| # | 역할 | 절차 | 기대 결과 | FR |
|:--:|---|---|---|---|
| 18 | 누구나 | 홈 열기 (데스크톱, 360px) | 제목 "끝내주는 하루를 선사해줄게." 가장 크고 굵은 강조색, 바로 아래 설명 문구, 가로 넘침 없음 | FR-211~213 |
| 19 | 비회원 | 지역 선택: 부산 → 해운대구, 코스 생성 | 2단계 선택, 해운대구 장소만으로 코스 | FR-221~223 |
| 20 | 비회원 | 공개 지역이 없는 시·도 선택 | "준비 중" 안내, 생성 버튼 비활성, 다른 시·도 안내 | FR-222, Edge |
| 21 | 비회원 | 장소 30곳 미만 공개 지역 선택 | G0 차단(1차와 같은 표시) | FR-224 |
| 22 | 비회원 | 1인 예산, 3명으로 코스 생성 후 결과 확인 | 장소별 시각·대기·누적 비용·남은 예산, 1인 금액, 마지막 누적 = 총비용 | FR-231~233, FR-251, FR-252 |
| 23 | 비회원 | 결과의 지도에서 3번 표시 누르기, 지도 키 제거 후 다시 열기 | 3번 카드로 이동·강조 / 지도 자리 안내, 나머지 기능 정상 | FR-253~255 |
| 24 | 회원 | 카드의 "이 장소 바꾸기" → 대안 선택 → 확정 | 대안 목록 바로 열림, 비용·이동 차이, 그 장소만 변경, 시각·지도·누적 비용 갱신, 이전 버전 이력 | FR-241~243, FR-235, FR-256 |
| 25 | 회원 | 완료된 코스 열기 | "이 장소 바꾸기" 비활성 + 사유 | FR-244 |
| 26 | 비회원 | 사진 있는 장소·없는 장소·사진 URL 깨진 장소 상세 | 사진과 출처 / 기본 그림 / 기본 그림, 영업시간·휴무·전화, 없으면 "정보 없음" | FR-261~264 |
| 27 | 회원 | 코스 저장 → 저장 목록 → 저장 취소 → 다른 코스 삭제 | 상태 즉시 반영, 저장 목록 최근순, 삭제 후 404, 평가 유지 | FR-271~274 |
| 28 | 회원 | 예약이 있는 코스 삭제 시도 | 버튼 비활성, 사유와 "예약 취소" 안내 | FR-275 |
| 29 | 비회원 | 저장 누르기 → 로그인 | 로그인 안내, 로그인 후 이관·저장 | FR-272 |
| 30 | 비회원 | 시뮬레이터 `snow`(오후) 시나리오로 생성 | 오후 실내 우선, 날씨 요약, 남은 실외 카드에 "실내 대체 장소 보기"(실내 후보만) | FR-282~284 |
| 31 | 비회원 | 시뮬레이터 `fail`로 생성 | 코스 생성, "날씨를 반영하지 못했어요" | FR-285 |
| 32 | 회원 | 확정 후 방문일에 `snow` 시나리오 주입 | 변동 알림, 실내 전환 제안 | FR-286 |
| 33 | 회원(학습 동의) | 같은 업종 높게 반복 평가 | 완료 화면에 업종 ↑, 다음 코스 추천 근거에 반영 문장 | FR-291, FR-293 |
| 34 | 회원(미동의) | 평가 제출 | 동의 안내와 설정 경로, 가중치 변화 없음 | FR-292 |
| 35 | 운영자 | 대시보드 기간 7일/30일/직접 지정, 빈 기간 | 지표 재계산, 그래프+표, 빈 기간 안내, 이메일·닉네임 없음 | FR-311~317 |
| 36 | 사용자·매장 관리자 | `/admin/dashboard`, `/admin/places`, `/admin/regions` 접근 | 403, 권한 없음 화면 | FR-311, FR-321, FR-331 |
| 37 | 운영자 | 소속 없는 장소 가격·영업시간·휴무일 수정 | 저장, 이력 기록, 새 코스 반영, 영향 코스 알림 | FR-321~327 |
| 38 | 운영자 | 장소 비활성화 후 같은 지역 코스 생성·대안 조회, 지난 코스 열기 | 새 코스·대안에 없음, 지난 코스엔 그대로(경고 표시) | FR-325 |
| 39 | 운영자 | 정상 8행·오류 2행 CSV 미리보기 → 확정 | 오류 2행 표시, "성공 8, 실패 2" | FR-328, FR-329 |
| 40 | 지자체 담당자 | 관할 밖 지역 행이 섞인 CSV | 관할 밖 행만 오류 | FR-328 |
| 41 | 운영자 | 기준 미달 지역 공개 시도, 지역 비공개 후 사용자 화면 | 확인 대화상자 / 목록에서 사라짐, 기존 코스는 열림, 변경 기록 | FR-331~335 |
| 42 | 누구나 | 360·390·430px에서 18~41의 사용자 화면 | 가로 넘침 0, 글자·터치 크기 기준 충족, 상세 창 하단 시트 | FR-301~305 |
