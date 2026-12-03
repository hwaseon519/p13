# Data Model: 맞춤 하루코스 2차 개선

**기준**: [1차 data-model.md](../001-custom-day-course/data-model.md)와 `backend/migrations/001~020`의 현재 스키마. 아래 변경만 더한다. 적지 않은 표·컬럼·뷰는 1차 그대로다.
**대상 DBMS**: MariaDB 12.1 (팀 DB `ABC9pioneer13`, 테스트는 `docker-compose.test.yml`)
**변경 원칙 (기존 데이터 보존)**

1. **추가만 한다.** 컬럼·표·행·인덱스 추가와 CHECK 허용값 확장만 한다. 기존 컬럼의 삭제, 이름 변경, 타입 축소, NOT NULL 강화는 하지 않는다.
2. **새 컬럼은 NULL 허용이거나 기본값이 있다.** 1차 코드와 테스트 픽스처가 새 컬럼을 모르고 INSERT해도 성공한다.
3. **다시 실행해도 안전하다.** 실행기(`migrate.ts`)는 트랜잭션 없이 파일 단위로 실행하므로 모든 문장을 `IF NOT EXISTS` / `IF EXISTS` / `INSERT IGNORE` / `WHERE ... IS NULL` 형태로 쓴다. 중간 실패 뒤 원인을 고치고 다시 실행하면 이어서 적용된다.
4. **기존 값은 덮어쓰지 않는다.** 보정(backfill)은 비어 있는(NULL) 칸만 채운다.
5. **적용 전 백업, 테스트 DB 먼저.** 절차는 [quickstart.md](./quickstart.md) "팀 DB 마이그레이션".

## 1. 마이그레이션 파일 목록

| 파일 | 내용 | 근거 FR |
|---|---|---|
| `030_region_hierarchy.sql` | region 컬럼 추가, 시·도 17행, 서울 9개 구 상위·중심 좌표 보정, 상위 FK | FR-221, FR-222, FR-331~335, R2-8 격자 |
| `031_place_photo.sql` | place 사진 컬럼, `source_type` 허용값 확장 | FR-261~264, FR-321, FR-328 |
| `032_course_spot_times.sql` | course_spot 방문 시각 3개 컬럼 | FR-251~256 |
| `033_course_weather.sql` | course 강수 형태·시작 시각, 기존 행 보정 | FR-281~286 |
| `034_member_course_state.sql` | 새 표: 코스 저장·삭제 상태 | FR-271~276 |
| `035_admin_audit_log.sql` | 새 표: 지역 공개·인근 관계 변경 기록 | FR-335 |
| `036_place_import_job.sql` | 새 표: 일괄 등록 작업 | FR-328, FR-329 |
| `037_settings_v2.sql` | 2차 기준값 `app_setting` 행 | FR-312, FR-329 |
| `038_views_indexes_v2.sql` | 지역 업종별 장소 수 뷰, 기간 집계 인덱스 | FR-313~315, FR-331 |

`migrate.ts`의 파일 이름 규칙(`^\d{3}_.+\.sql$`)을 따르고, 1차 마지막 번호(020) 뒤로 이어 붙인다.

## 2. 기존 테이블 변경

### 2.1 region (030)

| 컬럼 | 정의 | 기존 행 처리 |
|---|---|---|
| `level` | `VARCHAR(10) NOT NULL DEFAULT 'district'`, CHECK `IN ('province','district')` | 기존 9행은 기본값 district |
| `is_open` | `BOOLEAN NOT NULL DEFAULT TRUE` | 기존 9행은 공개 유지(1차 동작 그대로) |
| `center_lat`, `center_lng` | `NUMERIC(10,7) NULL` | 서울 9개 구는 1차 시드(`seeds/base.ts`) 좌표로 보정. 시·도 행은 NULL |
| `sort_order` | `SMALLINT NULL` | 시·도 행만 1~17 |
| `parent_code` (기존) | FK `fk_region_parent → region(region_code)` 추가 | 서울 9개 구의 NULL만 `'seoul'`로 채움 |

```sql
-- 030_region_hierarchy.sql (요지)
ALTER TABLE region
  ADD COLUMN IF NOT EXISTS level      VARCHAR(10)   NOT NULL DEFAULT 'district' AFTER parent_code,
  ADD COLUMN IF NOT EXISTS is_open    BOOLEAN       NOT NULL DEFAULT TRUE AFTER level,
  ADD COLUMN IF NOT EXISTS center_lat NUMERIC(10,7) NULL,
  ADD COLUMN IF NOT EXISTS center_lng NUMERIC(10,7) NULL,
  ADD COLUMN IF NOT EXISTS sort_order SMALLINT      NULL;
ALTER TABLE region DROP CONSTRAINT IF EXISTS chk_region_level;
ALTER TABLE region ADD CONSTRAINT chk_region_level CHECK (level IN ('province', 'district'));

INSERT IGNORE INTO region (region_code, name, short_name, parent_code, level, is_open, sort_order) VALUES
 ('seoul','서울특별시','서울',NULL,'province',TRUE,1), ('busan','부산광역시','부산',NULL,'province',TRUE,2),
 ('daegu','대구광역시','대구',NULL,'province',TRUE,3), ('incheon','인천광역시','인천',NULL,'province',TRUE,4),
 ('gwangju','광주광역시','광주',NULL,'province',TRUE,5), ('daejeon','대전광역시','대전',NULL,'province',TRUE,6),
 ('ulsan','울산광역시','울산',NULL,'province',TRUE,7), ('sejong','세종특별자치시','세종',NULL,'province',TRUE,8),
 ('gyeonggi','경기도','경기',NULL,'province',TRUE,9), ('gangwon','강원특별자치도','강원',NULL,'province',TRUE,10),
 ('chungbuk','충청북도','충북',NULL,'province',TRUE,11), ('chungnam','충청남도','충남',NULL,'province',TRUE,12),
 ('jeonbuk','전북특별자치도','전북',NULL,'province',TRUE,13), ('jeonnam','전라남도','전남',NULL,'province',TRUE,14),
 ('gyeongbuk','경상북도','경북',NULL,'province',TRUE,15), ('gyeongnam','경상남도','경남',NULL,'province',TRUE,16),
 ('jeju','제주특별자치도','제주',NULL,'province',TRUE,17);

UPDATE region SET parent_code = 'seoul'
 WHERE region_code LIKE 'seoul-%' AND parent_code IS NULL;

UPDATE region SET center_lat = CASE region_code
    WHEN 'seoul-seongdong' THEN 37.5634 WHEN 'seoul-mapo' THEN 37.5663 WHEN 'seoul-jongno' THEN 37.5735
    WHEN 'seoul-gangnam' THEN 37.5172 WHEN 'seoul-songpa' THEN 37.5145 WHEN 'seoul-yongsan' THEN 37.5326
    WHEN 'seoul-seodaemun' THEN 37.5791 WHEN 'seoul-gwangjin' THEN 37.5385 WHEN 'seoul-dongdaemun' THEN 37.5744 END,
                  center_lng = CASE region_code
    WHEN 'seoul-seongdong' THEN 127.0369 WHEN 'seoul-mapo' THEN 126.9019 WHEN 'seoul-jongno' THEN 126.9790
    WHEN 'seoul-gangnam' THEN 127.0473 WHEN 'seoul-songpa' THEN 127.1059 WHEN 'seoul-yongsan' THEN 126.9906
    WHEN 'seoul-seodaemun' THEN 126.9368 WHEN 'seoul-gwangjin' THEN 127.0823 WHEN 'seoul-dongdaemun' THEN 127.0400 END
 WHERE region_code LIKE 'seoul-%' AND center_lat IS NULL;

ALTER TABLE region
  ADD CONSTRAINT fk_region_parent FOREIGN KEY IF NOT EXISTS (parent_code) REFERENCES region(region_code);
```

- 서울 밖 시·군·구 행(예: `busan-haeundae`)은 마이그레이션에 넣지 않는다. 운영자가 추천 지역 관리 화면에서 비공개로 만들거나, 일괄 등록 준비 스크립트가 `is_open=FALSE`로 넣고 장소가 기준을 채우면 공개한다(FR-333).
- 시·도 행은 장소·코스를 갖지 않는다. 코스 요청과 장소 등록은 `level='district'`만 허용한다(서비스 검증 + G0 판정).
- **확인 사항**: 테스트 DB에 이미 `seoul` 코드 행이 있으면 INSERT IGNORE가 건너뛴다. 적용 전 `SELECT region_code FROM region WHERE region_code IN (시·도 코드)`로 충돌을 점검한다(quickstart). `ADD ... FOREIGN KEY IF NOT EXISTS` 문법은 테스트 DB에서 먼저 확인한다.

### 2.2 place (031)

| 컬럼 | 정의 | 기존 행 처리 |
|---|---|---|
| `photo_url` | `VARCHAR(500) NULL` | NULL (화면은 업종별 기본 그림) |
| `photo_source` | `VARCHAR(200) NULL` | NULL |
| `photo_license` | `VARCHAR(20) NULL`, 예: `owner`, `kogl-1`, `kogl-3` | NULL |
| CHECK `chk_place_photo` | `photo_url IS NULL OR (photo_source IS NOT NULL AND photo_license IS NOT NULL)` | 기존 행은 photo_url이 NULL이라 통과 |
| CHECK `chk_place_source` | 허용값에 `admin`, `tourapi` 추가 | 기존 값(partner/government/crawl/seed)은 모두 새 목록에 포함 |

```sql
ALTER TABLE place
  ADD COLUMN IF NOT EXISTS photo_url     VARCHAR(500) NULL AFTER description,
  ADD COLUMN IF NOT EXISTS photo_source  VARCHAR(200) NULL AFTER photo_url,
  ADD COLUMN IF NOT EXISTS photo_license VARCHAR(20)  NULL AFTER photo_source;
ALTER TABLE place DROP CONSTRAINT IF EXISTS chk_place_source;
ALTER TABLE place ADD CONSTRAINT chk_place_source
  CHECK (source_type IN ('partner', 'government', 'crawl', 'seed', 'admin', 'tourapi'));
ALTER TABLE place DROP CONSTRAINT IF EXISTS chk_place_photo;
ALTER TABLE place ADD CONSTRAINT chk_place_photo
  CHECK (photo_url IS NULL OR (photo_source IS NOT NULL AND photo_license IS NOT NULL));
```

CHECK를 지웠다 다시 만드는 사이에는 제약이 잠깐 없지만, 같은 파일 안에서 즉시 다시 만들고 기존 값이 모두 새 조건을 만족하므로 데이터 손실이 없다. 다시 만들 때 기존 행이 조건을 어기면 MariaDB가 ALTER를 거부하므로 잘못된 데이터가 섞이지 않는다.

### 2.3 course_spot (032)

| 컬럼 | 정의 | 기존 행 처리 |
|---|---|---|
| `arrive_time` | `TIME NULL` | 보정 스크립트로 채움 |
| `start_time` | `TIME NULL` | 〃 |
| `end_time` | `TIME NULL` | 〃 |

```sql
ALTER TABLE course_spot
  ADD COLUMN IF NOT EXISTS arrive_time TIME NULL AFTER stay_minutes,
  ADD COLUMN IF NOT EXISTS start_time  TIME NULL AFTER arrive_time,
  ADD COLUMN IF NOT EXISTS end_time    TIME NULL AFTER start_time;
```

- **보정**: SQL만으로는 영업시간·대기 규칙을 재현할 수 없어 `backend/scripts/backfill-spot-times.ts`(새 파일, `npm run backfill:spot-times`)로 처리한다. `start_time IS NULL`인 코스만 골라, 저장된 방문 순서·체류시간·구간 이동시간과 `course_request.time_from`으로 `planner.timePlan()`을 다시 돌려 세 컬럼만 UPDATE한다. 다른 컬럼은 건드리지 않고, 다시 실행해도 이미 채운 행은 건너뛴다. 배치 단위 트랜잭션으로 처리한다.
- **보정 전 조회**: 값이 NULL이면 조회 시 같은 함수로 계산해 응답하고(`timesEstimated: true`), 저장은 하지 않는다. 따라서 보정 스크립트를 늦게 돌려도 화면은 정상이다.
- **기준 시각**: 지난 코스는 보정 시점의 장소 영업시간이 아니라 **대기 없이** 도착 즉시 시작한 것으로 계산한다(영업시간이 그 뒤 바뀌었을 수 있으므로). 이 차이는 1차 코스에만 해당한다.

### 2.4 course (033)

| 컬럼 | 정의 | 기존 행 처리 |
|---|---|---|
| `precip_type` | `VARCHAR(10) NULL`, CHECK `IN ('none','rain','snow','mixed')` | `weather_applied=FALSE` → NULL, `rain_expected=TRUE` → `rain`, 그 밖 → `none` |
| `precip_from` | `TIME NULL` (시간 단위 예보일 때 강수 시작) | NULL |
| `precip_part` | `VARCHAR(10) NULL`, CHECK `IN ('am','pm','allday')` (중기예보일 때) | NULL |
| `rain_expected` (기존) | **유지**. 의미를 "비 또는 눈"으로 넓힌다. 새 코스는 `precip_type <> 'none'`과 같게 저장 | 변경 없음 |

```sql
ALTER TABLE course
  ADD COLUMN IF NOT EXISTS precip_type VARCHAR(10) NULL AFTER rain_expected,
  ADD COLUMN IF NOT EXISTS precip_from TIME        NULL AFTER precip_type,
  ADD COLUMN IF NOT EXISTS precip_part VARCHAR(10) NULL AFTER precip_from;
ALTER TABLE course DROP CONSTRAINT IF EXISTS chk_course_precip;
ALTER TABLE course ADD CONSTRAINT chk_course_precip
  CHECK (precip_type IS NULL OR precip_type IN ('none', 'rain', 'snow', 'mixed'));
ALTER TABLE course DROP CONSTRAINT IF EXISTS chk_course_precip_part;
ALTER TABLE course ADD CONSTRAINT chk_course_precip_part
  CHECK (precip_part IS NULL OR precip_part IN ('am', 'pm', 'allday'));
UPDATE course
   SET precip_type = CASE WHEN rain_expected THEN 'rain' ELSE 'none' END
 WHERE precip_type IS NULL AND weather_applied = TRUE;
```

`rain_expected`를 지우지 않으므로 1차 코드(추천 엔진, 변동 감시, 결과 화면의 "날씨 주의")가 그대로 동작한다.

## 3. 새 테이블

### 3.1 member_course_state (034) — 코스 저장·삭제

| 컬럼 | 정의 |
|---|---|
| `member_id` | `BIGINT NOT NULL`, FK → member |
| `course_code` | `VARCHAR(20) NOT NULL` (버전과 무관) |
| `saved_at` | `TIMESTAMP NULL` — NULL이면 저장 안 함 |
| `deleted_at` | `TIMESTAMP NULL` — NULL이 아니면 사용자 화면에서 숨김 |
| `updated_at` | `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` |
| PK | `(member_id, course_code)` |
| INDEX | `ix_mcs_saved (member_id, saved_at)` |

- 행이 없으면 "저장 안 함·삭제 안 함"이다. 기존 코스는 행이 없으므로 1차와 똑같이 보인다(보정 불필요).
- 삭제하면 `saved_at`도 NULL로 바꾼다. 다시 살리는 기능은 두지 않는다.
- `course_code`는 `course`의 단독 키가 아니라(버전별 행) FK를 걸지 않고, 서비스가 소유자 검사 때 존재를 확인한다.
- 회원 탈퇴(1차 FR-006, 마이그레이션 010 흐름) 시 이 표의 해당 회원 행을 함께 삭제한다(`withdraw.service.ts`에 한 줄 추가).

### 3.2 admin_audit_log (035) — 지역 관리 기록

| 컬럼 | 정의 |
|---|---|
| `audit_id` | `BIGINT AUTO_INCREMENT` PK |
| `entity_type` | `VARCHAR(30) NOT NULL`, CHECK `IN ('region','region_adjacent')` |
| `entity_key` | `VARCHAR(50) NOT NULL` (예: `busan-haeundae`, `busan-haeundae>busan-suyeong`) |
| `field_name` | `VARCHAR(50) NOT NULL` (예: `is_open`, `adjacent`) |
| `old_value`, `new_value` | `VARCHAR(200) NULL` |
| `changed_by` | `BIGINT NOT NULL`, FK → member |
| `changed_at` | `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP` |

장소 변경은 이 표가 아니라 1차 `place_change_log`에 계속 기록한다(FR-326). 탈퇴 회원 익명화 규칙(1차 Assumptions "보존 기간")을 같이 적용한다.

### 3.3 place_import_job (036) — 일괄 등록

| 컬럼 | 정의 |
|---|---|
| `job_id` | `BIGINT AUTO_INCREMENT` PK |
| `uploaded_by` | `BIGINT NOT NULL`, FK → member |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'previewed'`, CHECK `IN ('previewed','committed','expired')` |
| `total_rows`, `valid_rows`, `error_rows`, `warning_rows` | `INT NOT NULL DEFAULT 0` |
| `success_rows`, `failed_rows` | `INT NULL` (확정 후) |
| `rows_json` | `LONGTEXT NOT NULL`, CHECK `JSON_VALID(rows_json)` — 행별 정규화 값, 오류·경고 목록 |
| `created_at` | `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `committed_at` | `TIMESTAMP NULL` |

- 원본 파일은 저장하지 않는다. 미리보기 후 24시간이 지난 `previewed` 작업은 1차 작업 스케줄러(`jobs/`)가 `expired`로 바꾸고 `rows_json`을 `'[]'`로 비운다.
- 확정은 오류 없는 행만 한 트랜잭션으로 `place`(+ `place_weekly_closure`)에 INSERT하고, 행마다 `place_change_log`에 `field_name='created'`, 사유 `일괄 등록 #job_id`로 남긴다.

## 4. 설정값 (037)

`INSERT IGNORE INTO app_setting`으로 넣어 운영자가 이미 바꾼 값은 덮지 않는다.

| 키 | 값 | 설명 |
|---|---|---|
| `import.max_rows` | 1000 | 일괄 등록 한 번의 최대 행 수 |
| `import.preview_hours` | 24 | 미리보기 보존 시간 |
| `import.max_km` | 30 | 지역 중심에서 장소 위치까지 허용 거리(km) |
| `weather.cache_minutes` | 60 | 예보 캐시 시간 |
| `weather.short_range_days` | 3 | 시간 단위 예보를 쓰는 기간 |
| `dashboard.default_days` | 30 | 대시보드 기본 기간 |
| `dashboard.top_places` | 10 | 인기 장소 개수 |

1차 `g0.min_places`(30)는 그대로 쓴다.

## 5. 뷰와 인덱스 (038)

```sql
-- 지역별 업종별 활성 장소 수 (FR-331). 1차 v_region_place_count는 바꾸지 않는다.
CREATE OR REPLACE VIEW v_region_place_category AS
SELECT r.region_code, p.category, COUNT(p.place_id) AS active_place_count
  FROM region r
  JOIN place p ON p.region_code = r.region_code
   AND p.is_active = TRUE
   AND (p.event_end IS NULL OR p.event_end >= CURRENT_DATE)
 WHERE r.level = 'district'
 GROUP BY r.region_code, p.category;

CREATE INDEX IF NOT EXISTS ix_course_created ON course (created_at, version_no, status);
CREATE INDEX IF NOT EXISTS ix_member_created ON member (created_at, status);
CREATE INDEX IF NOT EXISTS ix_cr_region ON course_request (region_code, created_at);
```

**v_current_course 재생성 (구현 중 추가)**: 1차 `v_current_course`는 `SELECT c.*`로 정의돼 있어 MariaDB가 뷰를 만들 때의 열 목록으로 고정한다. 033에서 `course`에 추가한 `precip_type/precip_from/precip_part`가 현재 버전 조회에 보이도록 038 끝에서 1차 002와 **같은 정의**로 `CREATE OR REPLACE VIEW v_current_course`를 다시 실행한다. 정의와 결과 행은 1차와 같고 열만 늘어난다.

`v_region_place_count`는 시·도 행도 0으로 포함하지만, 지역 목록 API와 G0 판정이 `level='district'`만 쓰므로 결과는 1차와 같다.

## 6. 상태와 규칙

### 코스 저장·삭제

```text
(행 없음) --저장--> saved_at=now
saved     --저장 취소--> saved_at=NULL
(행 없음 | saved) --삭제 [status ∉ {in_use} 이고 활성 예약·대기 없음]--> deleted_at=now, saved_at=NULL
deleted   --(어떤 변경도 불가)--
```

### 일괄 등록 작업

```text
previewed --확정(작성자 본인, 24시간 이내)--> committed
previewed --24시간 경과--> expired
```

### 지역 공개

```text
district: is_open TRUE <--> FALSE (운영자, 기준 미달 공개는 확인 후)
province: 공개 여부는 하위 공개 지역 수로 판단(저장값 사용 안 함)
```

## 7. 검증 규칙 (서버)

| 대상 | 규칙 | 근거 |
|---|---|---|
| 코스 요청 지역 | `level='district'` 이고 `is_open=TRUE` | FR-222, FR-332 |
| 기존 코스 조회 | 지역 공개 여부와 무관하게 열림 | FR-332, RG-26 |
| 장소 등록·수정 | 1차 G4 규칙 + 필수 항목 + 지역은 district | FR-323 |
| 사진 | URL은 `https://`만, 출처·이용 유형 필수 | FR-261 |
| 일괄 등록 위치 | 지역 중심에서 `import.max_km`(기본 30km) 밖이면 오류 | FR-329 |
| 코스 삭제 | 소유자, `in_use` 아님, 예약 `confirmed/pending/waiting` 없음 | FR-275, FR-276 |
| 방문 시각 | `start ≥ arrive`, `end = start + stay`, 다음 `arrive = end + travel` | FR-251 |

## 8. 되돌리기 (필요할 때만)

기본 방법은 **적용 전 백업으로 복원**이다. 백업 이후 운영 중 생긴 데이터를 살려야 하면 아래 역순 스크립트를 쓴다. 2차 변경은 추가만 했으므로 역순 삭제가 1차 데이터에 영향을 주지 않는다.

```sql
-- 2차 데이터도 함께 사라지므로 실행 전 반드시 확인한다.
DROP VIEW IF EXISTS v_region_place_category;
DROP TABLE IF EXISTS place_import_job, admin_audit_log, member_course_state;
ALTER TABLE course DROP CONSTRAINT IF EXISTS chk_course_precip, DROP CONSTRAINT IF EXISTS chk_course_precip_part,
  DROP COLUMN IF EXISTS precip_type, DROP COLUMN IF EXISTS precip_from, DROP COLUMN IF EXISTS precip_part;
ALTER TABLE course_spot DROP COLUMN IF EXISTS arrive_time, DROP COLUMN IF EXISTS start_time, DROP COLUMN IF EXISTS end_time;
-- place: admin/tourapi 출처 행이 있으면 먼저 처리해야 CHECK를 1차 값으로 되돌릴 수 있다.
-- region: 서울 밖 지역에 장소·코스가 있으면 시·도 행을 지울 수 없다(FK). 1차 코드는 추가 컬럼이 있어도 동작하므로 region·place 컬럼은 남겨 둔다.
DELETE FROM schema_migrations WHERE name >= '030_';
```

## 9. 문서 동기화

CLAUDE.md 규칙에 따라 구현 시 이 문서와 마이그레이션 파일을 함께 고친다. 1차 [data-model.md](../001-custom-day-course/data-model.md) 끝에 "2차 변경은 specs/002-day-course-improvements/data-model.md 참조" 한 줄을 추가한다. `design/SD_03` 도면 반영은 2차 완료 후 별도로 한다.
