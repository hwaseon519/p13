# Data Model: AI 맞춤 하루코스 추천 시스템

**기준**: `design/SD_03_데이터베이스설계서_맞춤하루코스.md`와 `design/맞춤하루코스_ddl.sql`의 16개 테이블을 유지하고, 아래 변경만 적용한다. 변경하지 않은 컬럼은 SD_03을 따른다.
**대상 DBMS**: MariaDB 12.1. 모든 PK는 `BIGINT AUTO_INCREMENT`로 바꾼다(원본 DDL에는 자동 증가가 없다).

## 1. 기존 테이블 변경

| 테이블 | 변경 | 이유 |
|---|---|---|
| member | `role` CHECK에 `admin` 추가. `password_hash`, `status`(active/disabled), `organization_id`(FK NULL) 추가. 마이그레이션 010: `status` CHECK에 `withdrawn` 추가, `password_hash` NULL 허용 | A5, FR-001, FR-005, FR-006, B10 |
| user_pref_weight | UNIQUE `(member_id, pref_category, pref_code)` | 가중치 중복 방지 |
| place | `region_code`(FK NOT NULL), `organization_id`(FK NULL) 추가 | A2, FR-005 |
| place_change_log | `review_status`(applied/pending/approved/rejected), `reviewed_by`, `reviewed_at`, `review_note` 추가 | FR-073, FR-082, B1 |
| course_request | `region` → `region_code`(FK), `include_nearby` 추가. `member_id` NULL 허용, `guest_token_hash` 추가. CHECK: 둘 중 하나는 존재. `consented_at` 추가. `companion_type` CHECK `alone/couple/friends/family/kids`(005 마이그레이션, FR-010) | A2, A4, FR-003 |
| course | `member_id` NULL 허용. UNIQUE를 `(course_code, version_no)`로 변경. `status`에 `failed`, `proposed` 추가. `failure_reason`, `engine`(rule/claude) 추가. `discarded_at`(NULL) 추가(마이그레이션 020): 거부·만료된 제안을 이력에서 빼는 표시 | A1, A4, 상태 전이, FR-035 |
| course_spot | `spot_type`(place/free_time) 추가, `place_id` NULL 허용. CHECK: place면 `place_id` 필수 | 자유시간 전환 |
| reservation | `status`에 `waiting` 추가. `settlement_target` BOOLEAN 추가. `is_simulated` BOOLEAN 추가 | B4, B2, R8 |
| spot_review | UNIQUE `(course_id, place_id, member_id)` | B9 |
| course_review | UNIQUE `(course_id, member_id)` | B9 |
| disruption | `disruption_type`에 `user_report` 추가, `user_decision`에 `expired` 추가. `source_log_id`(FK NULL), `reported_by`(FK NULL), `expires_at` 추가 | B4, B13, Edge Cases |
| gate_event | `member_id`(FK NULL) 추가, 판정 메모 `resolution_note` 추가 | FR-083, FR-095 |

유지 결정: `chk_place_hours`는 그대로 둔다. 자정을 넘는 영업은 첫 출시에서 지원하지 않는다(spec Assumptions).

## 2. 새 테이블

| 테이블 | 주요 컬럼 | 용도 |
|---|---|---|
| organization | organization_id, name, type(store/government), region_code | FR-005 |
| place_manager | member_id, place_id (복합 PK) | 관리자와 매장 연결, B11 |
| region | region_code, name, parent_code | G0 판정 단위, A2 |
| region_adjacent | region_code, adjacent_code (복합 PK) | 인근 지역 포함 |
| consent | consent_id, member_id, consent_type, version, agreed_at, withdrawn_at | FR-003 |
| refresh_token | token_id, member_id, token_hash, expires_at, revoked_at, replaced_by | R3 |
| notification | notification_id, member_id NULL, guest_token_hash NULL, type, course_id, disruption_id NULL, title, body, read_at, created_at | FR-051 |
| push_subscription | subscription_id, member_id, endpoint(UNIQUE), p256dh, auth, created_at | Web Push |
| app_setting | setting_key, setting_value, updated_by, updated_at | 조정 가능한 기준값 |

**app_setting 초기값**: `g0.min_places=30`, `price.flag_up=0.30`, `price.flag_down=-0.50`, `review.window_days=30`, `place.stale_days=30`, `commission.rate`는 값 없음(사업 협의 후 입력).

**회원 탈퇴 익명화 규칙(FR-006, 마이그레이션 010)**: 탈퇴는 한 트랜잭션에서 처리한다. 활성 예약(`confirmed`·`waiting`)은 사용자가 취소를 확인해야 하며 확인이 없으면 409(`RESERVATION_CANCEL_REQUIRED`)이다. `user_pref_weight`, `consent`, `notification`, `push_subscription`, `refresh_token`, `place_manager`, 코스 평가(`course_review`), 정상이 아닌 장소 평가를 삭제한다. 정상 장소 평가는 별점을 `member_id`와 함께 보존하고 후기 본문만 비운다(장소 평점 유지). 예약이 있거나 정상 평가가 남은 코스는 행을 보존하고 개인 조건(동행자, 분위기, 취향, 추천 근거)만 지우며, 나머지 코스는 삭제한다. 정산 대상 `reservation` 행은 보존한다. `member`는 `email = 'withdrawn-{member_id}@invalid'`, `nickname = '탈퇴한 회원'`, `password_hash = NULL`, `status = 'withdrawn'`, `organization_id = NULL`로 바꾼다. `place_change_log.changed_by`와 `gate_event` 판정자는 이 익명 행을 가리킨다. 탈퇴한 회원은 로그인할 수 없고, 운영자(`admin`)는 이 경로로 탈퇴할 수 없다.

## 3. 뷰 변경

- `v_region_place_count`: `place.region_code` 기준으로 활성 장소를 집계한다. 기간이 끝난 행사는 제외한다.
- `v_course_summary`: 예산 총액을 `CASE budget_type WHEN 'per_person' THEN budget_amount * COALESCE(party_size, 1) ELSE budget_amount END`로 계산한다(A3).
- `v_place_rating`: 유지.
- `v_valid_review` 삭제 → `v_valid_spot_review`, `v_valid_course_review`로 분리한다(B14).
- `v_current_course` 추가: 코스 코드별로 `archived`, `proposed`, `failed`를 제외한 최신 버전을 돌려준다.

## 4. 상태 전이

### 코스

```text
generating → active | failed
failed     → generating            (사용자 재시도, 같은 행)
active     → in_use                (코스 확정)
active     → archived              (수정본으로 대체)
in_use     → completed             (이용 완료 또는 방문일 다음 날 자동)
in_use     → archived              (재구성 승인으로 대체)
proposed   → in_use | archived     (대체안 승인 | 거부·만료)
```

한 코스 코드의 현재 버전은 항상 하나이며, 대체는 한 트랜잭션에서 처리한다.

### 변동

```text
pending → approved | rejected | skipped | freetime | expired
```

제안의 기준 버전이 현재 버전이 아니면 승인을 거부하고(409) 다시 계산한다. `expires_at`이 지나면 `expired`가 되고 원본이 유지된다.

### 예약

```text
pending → confirmed | waiting | cancelled
waiting → confirmed | cancelled
confirmed → cancelled | completed
```

### 평가와 가격 변경

```text
평가:      normal (정상)  |  held → normal | rejected
가격 변경: applied (일반 항목·정상 범위)  |  pending → approved | rejected
```

## 5. 코스 새 버전 생성 규칙

한 트랜잭션에서 처리한다(A6).

1. `course`에 같은 `course_code`, `version_no + 1`, `parent_course_id`로 새 행을 만든다.
2. `course_spot`과 `course_leg`를 새로 만든다.
3. 유지되는 장소의 활성 예약은 `reservation.spot_id`를 새 스팟으로 옮기고 예약 상태를 복사한다.
4. 사라지는 장소에 활성 예약이 있으면, 사용자가 취소를 확인한 경우에만 진행한다. 확인 전에는 409를 돌려준다.
5. 이전 버전을 `archived`로 바꾼다. 재구성 제안은 승인 시점까지 3~5단계를 미룬다.

구현 규칙(`version.service.ts`):

- 새 버전은 기준 버전의 `status`(active·in_use)를 이어받는다. 기준 버전 행을 `FOR UPDATE`로 잠그고, 이미 `active`·`in_use`가 아니면 409 `STALE_VERSION`.
- 3단계의 예약 이동은 같은 `place_id`의 새 `course_spot`으로 `reservation.spot_id`와 `reservation_status`를 옮긴다. 4단계는 확인이 없으면 409 `RESERVATION_CANCEL_REQUIRED`(본문 `reservations`)이고 트랜잭션 전체가 롤백된다. 취소는 예약을 `cancelled`로 바꾸고 커밋 뒤 예약 어댑터로 외부 취소를 요청한다.
- 제안(`proposed`)은 실제 이력 번호를 쓰지 않는다. `version_no`는 10000 이상의 임시 번호를 받고, `promoteProposed`가 승인 시점에 기준 코스의 다음 실제 번호로 바꾼다. 따라서 거부·만료된 제안이 이력 번호에 빈 칸을 만들지 않는다.
- 거부·만료된 제안은 `archived`와 `discarded_at`을 기록하고 `GET /courses/{code}/versions`에서 뺀다.
- 승인 시 기준 코스(`proposed.parent_course_id`)가 이미 현재 버전이 아니면 409 `STALE_PROPOSAL`이고, 변동 결정 API가 현재 버전 기준으로 제안을 다시 계산한다.

## 6. 검증 규칙

| 대상 | 규칙 | 근거 |
|---|---|---|
| 방문일 | 오늘 이후 | FR-011 |
| 시간대, 영업시간, 브레이크타임 | 시작 < 종료 | FR-011, FR-071 |
| 예산, 인원 | 양수 | FR-011 |
| 평균 가격 | 0 이상 | FR-071 |
| 별점과 코스 평가 | 1~5 | FR-060 |
| 평가 등록 | 회원, 코스 소유자, `completed`, 기한 이내 | FR-002, FR-062 |
| 코스 비용 | 총비용 ≤ 예산 총액 (초과 승인 전) | FR-016, FR-032 |
| 매장 수정 | `place_manager` 또는 기관 일치 | FR-005 |

DB CHECK와 애플리케이션 검증을 모두 둔다. 화면 검증은 사용성을 위한 것이며 서버가 최종 판정한다.


> 2차 변경(지역 계층, 사진, 방문 시각, 강수 형태, 저장·삭제, 운영자 감사·일괄 등록 등)은 `specs/002-day-course-improvements/data-model.md`와 마이그레이션 030~038을 본다.
