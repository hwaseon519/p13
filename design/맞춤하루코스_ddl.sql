-- =============================================================
-- AI 맞춤 하루코스 추천 시스템 DDL
-- 표준 SQL. DBMS 전용 구문 사용 시 주석으로 사유 명시.
-- FK 의존 위상 정렬 순서로 생성.
-- 멱등: CREATE TABLE IF NOT EXISTS 사용.
--   (표준 SQL 에는 IF NOT EXISTS 가 없으나 대부분 DBMS 지원.
--    미지원 DBMS 에서는 DROP IF EXISTS + CREATE 로 대체.)
-- =============================================================

-- -------------------------------------------------------
-- A 영역: 사용자
-- -------------------------------------------------------

CREATE TABLE IF NOT EXISTS member (
    member_id       BIGINT       NOT NULL,
    email           VARCHAR(200) NOT NULL,
    nickname        VARCHAR(50)  NOT NULL,
    role            VARCHAR(20)  NOT NULL,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP,

    CONSTRAINT pk_member PRIMARY KEY (member_id),
    CONSTRAINT uq_member_email UNIQUE (email),
    CONSTRAINT chk_member_role CHECK (role IN ('user', 'store_admin', 'gov_admin'))
);

CREATE TABLE IF NOT EXISTS user_pref_weight (
    pref_weight_id  BIGINT       NOT NULL,
    member_id       BIGINT       NOT NULL,
    pref_category   VARCHAR(20)  NOT NULL,
    pref_code       VARCHAR(20)  NOT NULL,
    weight          NUMERIC(5,2) NOT NULL DEFAULT 1.00,
    updated_at      TIMESTAMP,

    CONSTRAINT pk_user_pref_weight PRIMARY KEY (pref_weight_id),
    CONSTRAINT fk_upw_member FOREIGN KEY (member_id) REFERENCES member(member_id)
);

-- -------------------------------------------------------
-- B 영역: 장소
-- -------------------------------------------------------

CREATE TABLE IF NOT EXISTS place (
    place_id            BIGINT       NOT NULL,
    name                VARCHAR(100) NOT NULL,
    category            VARCHAR(20)  NOT NULL,
    address             VARCHAR(300) NOT NULL,
    latitude            NUMERIC(10,7) NOT NULL,
    longitude           NUMERIC(10,7) NOT NULL,
    avg_price           NUMERIC(12,0),
    open_time           TIME,
    close_time          TIME,
    break_start         TIME,
    break_end           TIME,
    avg_stay_minutes    SMALLINT,
    indoor_outdoor      VARCHAR(10)  NOT NULL,
    parking_available   BOOLEAN,
    booking_available   BOOLEAN,
    phone               VARCHAR(20),
    description         TEXT,
    source_type         VARCHAR(20)  NOT NULL,
    registered_by       BIGINT,
    event_start         DATE,
    event_end           DATE,
    is_active           BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP,

    CONSTRAINT pk_place PRIMARY KEY (place_id),
    CONSTRAINT fk_place_member FOREIGN KEY (registered_by) REFERENCES member(member_id),
    -- G4: UC06 E1 — 영업 종료시간이 시작시간보다 빨라서는 안 된다
    CONSTRAINT chk_place_hours CHECK (open_time < close_time OR open_time IS NULL),
    -- G4: 브레이크타임 논리 검증
    CONSTRAINT chk_place_break CHECK (break_start < break_end OR break_start IS NULL),
    -- G4: 가격 음수 방지
    CONSTRAINT chk_place_price CHECK (avg_price >= 0 OR avg_price IS NULL),
    CONSTRAINT chk_place_indoor CHECK (indoor_outdoor IN ('indoor', 'outdoor', 'both')),
    CONSTRAINT chk_place_source CHECK (source_type IN ('partner', 'government', 'crawl'))
);

CREATE TABLE IF NOT EXISTS place_weekly_closure (
    closure_id      BIGINT   NOT NULL,
    place_id        BIGINT   NOT NULL,
    day_of_week     SMALLINT NOT NULL,

    CONSTRAINT pk_place_weekly_closure PRIMARY KEY (closure_id),
    CONSTRAINT fk_pwc_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_pwc UNIQUE (place_id, day_of_week),
    CONSTRAINT chk_day_range CHECK (day_of_week BETWEEN 0 AND 6)
);

CREATE TABLE IF NOT EXISTS place_temp_closure (
    temp_closure_id BIGINT    NOT NULL,
    place_id        BIGINT    NOT NULL,
    closure_date    DATE      NOT NULL,
    registered_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_place_temp_closure PRIMARY KEY (temp_closure_id),
    CONSTRAINT fk_ptc_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_ptc UNIQUE (place_id, closure_date)
);

-- BR-STORE-01: 매장 정보 변경 이력 보존. H6 인계물 근거.
CREATE TABLE IF NOT EXISTS place_change_log (
    log_id          BIGINT       NOT NULL,
    place_id        BIGINT       NOT NULL,
    changed_by      BIGINT       NOT NULL,
    change_reason   VARCHAR(500) NOT NULL,
    field_name      VARCHAR(50)  NOT NULL,
    old_value       VARCHAR(200),
    new_value       VARCHAR(200),
    changed_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_place_change_log PRIMARY KEY (log_id),
    CONSTRAINT fk_pcl_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT fk_pcl_member FOREIGN KEY (changed_by) REFERENCES member(member_id)
);

-- -------------------------------------------------------
-- C 영역: 코스
-- -------------------------------------------------------

CREATE TABLE IF NOT EXISTS course_request (
    request_id          BIGINT       NOT NULL,
    member_id           BIGINT       NOT NULL,
    region              VARCHAR(100) NOT NULL,
    visit_date          DATE         NOT NULL,
    time_from           TIME         NOT NULL,
    time_to             TIME         NOT NULL,
    budget_type         VARCHAR(10)  NOT NULL,
    budget_amount       NUMERIC(12,0) NOT NULL,
    companion_type      VARCHAR(20),
    party_size          SMALLINT,
    mood                VARCHAR(20),
    indoor_outdoor_pref VARCHAR(10),
    transport           VARCHAR(20)  NOT NULL,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_course_request PRIMARY KEY (request_id),
    CONSTRAINT fk_cr_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_budget_type CHECK (budget_type IN ('total', 'per_person')),
    -- BR-COURSE-02: 예산은 양수
    CONSTRAINT chk_budget_positive CHECK (budget_amount > 0),
    CONSTRAINT chk_time_range CHECK (time_from < time_to),
    -- BR-COURSE-01: 이동수단 열거
    CONSTRAINT chk_cr_transport CHECK (transport IN ('walk', 'car', 'public_transit'))
);

CREATE TABLE IF NOT EXISTS request_preference (
    pref_id         BIGINT      NOT NULL,
    request_id      BIGINT      NOT NULL,
    pref_category   VARCHAR(20) NOT NULL,
    pref_code       VARCHAR(20) NOT NULL,

    CONSTRAINT pk_request_preference PRIMARY KEY (pref_id),
    CONSTRAINT fk_rp_request FOREIGN KEY (request_id) REFERENCES course_request(request_id)
);

CREATE TABLE IF NOT EXISTS course (
    course_id           BIGINT      NOT NULL,
    course_code         VARCHAR(20) NOT NULL,
    request_id          BIGINT      NOT NULL,
    member_id           BIGINT      NOT NULL,
    version_no          SMALLINT    NOT NULL DEFAULT 1,
    status              VARCHAR(20) NOT NULL DEFAULT 'generating',
    parent_course_id    BIGINT,
    change_reason       VARCHAR(500),
    created_at          TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_course PRIMARY KEY (course_id),
    CONSTRAINT uq_course_code UNIQUE (course_code),
    CONSTRAINT fk_co_request FOREIGN KEY (request_id) REFERENCES course_request(request_id),
    CONSTRAINT fk_co_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT fk_co_parent FOREIGN KEY (parent_course_id) REFERENCES course(course_id),
    CONSTRAINT chk_course_status CHECK (status IN ('generating', 'active', 'in_use', 'completed', 'archived'))
);

CREATE TABLE IF NOT EXISTS course_spot (
    spot_id             BIGINT       NOT NULL,
    course_id           BIGINT       NOT NULL,
    place_id            BIGINT       NOT NULL,
    visit_order         SMALLINT     NOT NULL,
    stay_minutes        SMALLINT     NOT NULL,
    estimated_cost      NUMERIC(12,0) NOT NULL,
    reservation_status  VARCHAR(20)  NOT NULL DEFAULT 'none',

    CONSTRAINT pk_course_spot PRIMARY KEY (spot_id),
    CONSTRAINT fk_cs_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_cs_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_cs_order UNIQUE (course_id, visit_order),
    CONSTRAINT chk_reservation_status CHECK (reservation_status IN ('none', 'reserved', 'waiting'))
);

-- BR-COURSE-01: 이동수단별 이동시간 산출
CREATE TABLE IF NOT EXISTS course_leg (
    leg_id          BIGINT       NOT NULL,
    course_id       BIGINT       NOT NULL,
    from_spot_id    BIGINT       NOT NULL,
    to_spot_id      BIGINT       NOT NULL,
    transport       VARCHAR(20)  NOT NULL,
    travel_minutes  SMALLINT     NOT NULL,
    distance_km     NUMERIC(6,1) NOT NULL,

    CONSTRAINT pk_course_leg PRIMARY KEY (leg_id),
    CONSTRAINT fk_cl_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_cl_from FOREIGN KEY (from_spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_cl_to FOREIGN KEY (to_spot_id) REFERENCES course_spot(spot_id),
    -- BR-COURSE-01: 이동수단 열거
    CONSTRAINT chk_leg_transport CHECK (transport IN ('walk', 'car', 'public_transit'))
);

-- -------------------------------------------------------
-- D 영역: 예약
-- -------------------------------------------------------

-- BR-BOOK-01: 예약 중개 수수료. 수수료율 자료 없음 — 확인 필요.
CREATE TABLE IF NOT EXISTS reservation (
    reservation_id      BIGINT       NOT NULL,
    spot_id             BIGINT       NOT NULL,
    place_id            BIGINT       NOT NULL,
    member_id           BIGINT       NOT NULL,
    reserved_time       TIMESTAMP    NOT NULL,
    party_size          SMALLINT     NOT NULL,
    status              VARCHAR(20)  NOT NULL DEFAULT 'pending',
    external_booking_id VARCHAR(100),
    commission_amount   NUMERIC(12,0),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP,

    CONSTRAINT pk_reservation PRIMARY KEY (reservation_id),
    CONSTRAINT fk_rv_spot FOREIGN KEY (spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_rv_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT fk_rv_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_rv_status CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    -- BR-BOOK-01: 수수료 음수 방지
    CONSTRAINT chk_commission CHECK (commission_amount >= 0 OR commission_amount IS NULL)
);

-- -------------------------------------------------------
-- E 영역: 평가
-- -------------------------------------------------------

CREATE TABLE IF NOT EXISTS spot_review (
    review_id       BIGINT      NOT NULL,
    course_id       BIGINT      NOT NULL,
    place_id        BIGINT      NOT NULL,
    member_id       BIGINT      NOT NULL,
    rating          SMALLINT    NOT NULL,
    comment         TEXT,
    review_status   VARCHAR(20) NOT NULL DEFAULT 'normal',
    created_at      TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_spot_review PRIMARY KEY (review_id),
    CONSTRAINT fk_sr_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_sr_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT fk_sr_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    -- UC05 기본흐름 2: 별점 1~5
    CONSTRAINT chk_rating CHECK (rating BETWEEN 1 AND 5),
    -- BR-EVAL-01: 허위 리뷰 탐지 시 held 처리
    CONSTRAINT chk_sr_review_status CHECK (review_status IN ('normal', 'held', 'rejected'))
);

CREATE TABLE IF NOT EXISTS course_review (
    course_review_id    BIGINT      NOT NULL,
    course_id           BIGINT      NOT NULL,
    member_id           BIGINT      NOT NULL,
    satisfaction        SMALLINT    NOT NULL,
    route_satisfaction  SMALLINT    NOT NULL,
    budget_fit          SMALLINT    NOT NULL,
    revisit_intent      BOOLEAN     NOT NULL,
    review_status       VARCHAR(20) NOT NULL DEFAULT 'normal',
    created_at          TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_course_review PRIMARY KEY (course_review_id),
    CONSTRAINT fk_crv_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_crv_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_satisfaction CHECK (satisfaction BETWEEN 1 AND 5),
    CONSTRAINT chk_route_sat CHECK (route_satisfaction BETWEEN 1 AND 5),
    CONSTRAINT chk_budget_fit CHECK (budget_fit BETWEEN 1 AND 5),
    -- BR-EVAL-01
    CONSTRAINT chk_crv_review_status CHECK (review_status IN ('normal', 'held', 'rejected'))
);

-- -------------------------------------------------------
-- F 영역: 게이트·변동
-- -------------------------------------------------------

CREATE TABLE IF NOT EXISTS gate_event (
    event_id            BIGINT       NOT NULL,
    gate_code           VARCHAR(10)  NOT NULL,
    related_entity_type VARCHAR(30)  NOT NULL,
    related_entity_id   BIGINT       NOT NULL,
    status              VARCHAR(20)  NOT NULL DEFAULT 'triggered',
    trigger_reason      VARCHAR(500) NOT NULL,
    resolved_by         BIGINT,
    resolved_at         TIMESTAMP,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_gate_event PRIMARY KEY (event_id),
    CONSTRAINT fk_ge_resolved FOREIGN KEY (resolved_by) REFERENCES member(member_id),
    CONSTRAINT chk_gate_code CHECK (gate_code IN ('G0', 'G1', 'G2', 'G3', 'G4')),
    CONSTRAINT chk_gate_status CHECK (status IN ('triggered', 'resolved'))
);

CREATE TABLE IF NOT EXISTS disruption (
    disruption_id       BIGINT       NOT NULL,
    course_id           BIGINT       NOT NULL,
    disruption_type     VARCHAR(20)  NOT NULL,
    affected_spot_id    BIGINT,
    reason              VARCHAR(500) NOT NULL,
    suggested_course_id BIGINT,
    user_decision       VARCHAR(20)  NOT NULL DEFAULT 'pending',
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at          TIMESTAMP,

    CONSTRAINT pk_disruption PRIMARY KEY (disruption_id),
    CONSTRAINT fk_dis_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_dis_spot FOREIGN KEY (affected_spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_dis_suggested FOREIGN KEY (suggested_course_id) REFERENCES course(course_id),
    CONSTRAINT chk_disruption_type CHECK (disruption_type IN ('weather', 'closure', 'traffic', 'booking', 'store_change')),
    CONSTRAINT chk_user_decision CHECK (user_decision IN ('pending', 'approved', 'rejected', 'skipped', 'freetime'))
);

-- -------------------------------------------------------
-- 뷰: 유도 속성 단일 산출 지점
-- -------------------------------------------------------

-- 유도 속성: 총 비용, 총 이동시간, 총 체류시간, 잔여 예산
CREATE OR REPLACE VIEW v_course_summary AS
SELECT co.course_id,
       co.course_code,
       co.status,
       cr.budget_amount,
       COALESCE(s.total_cost, 0)         AS total_estimated_cost,
       cr.budget_amount - COALESCE(s.total_cost, 0) AS budget_remaining,
       COALESCE(s.total_stay, 0)         AS total_stay_minutes,
       COALESCE(l.total_travel, 0)       AS total_travel_minutes
  FROM course co
  JOIN course_request cr ON cr.request_id = co.request_id
  LEFT JOIN (SELECT course_id,
                    SUM(estimated_cost) AS total_cost,
                    SUM(stay_minutes)   AS total_stay
               FROM course_spot GROUP BY course_id) s ON s.course_id = co.course_id
  LEFT JOIN (SELECT course_id,
                    SUM(travel_minutes) AS total_travel
               FROM course_leg GROUP BY course_id) l ON l.course_id = co.course_id;

-- 유도 속성: 장소 평균 평점 (G3 통과 리뷰만)
CREATE OR REPLACE VIEW v_place_rating AS
SELECT place_id,
       AVG(rating)   AS avg_rating,
       COUNT(*)      AS review_count
  FROM spot_review
 WHERE review_status = 'normal'
 GROUP BY place_id;

-- G0 판정: 지역별 활성 장소 수
CREATE OR REPLACE VIEW v_region_place_count AS
SELECT address AS region_keyword,
       COUNT(*) AS active_place_count
  FROM place
 WHERE is_active = TRUE
 GROUP BY address;

-- G3 판정: 정상 리뷰만 노출
CREATE OR REPLACE VIEW v_valid_review AS
SELECT * FROM spot_review WHERE review_status = 'normal'
UNION ALL
SELECT course_review_id, course_id, NULL, member_id, satisfaction, NULL, review_status, created_at
  FROM course_review WHERE review_status = 'normal';
-- 주석: v_valid_review 는 spot_review 와 course_review 컬럼 차이로
-- 실제 구현 시 별도 뷰 분리가 필요할 수 있다. [추론]

-- -------------------------------------------------------
-- 위반 거부 확인 쿼리 (③ 검증)
-- 실행하여 제약이 실제로 거부하는지 확인한다.
-- -------------------------------------------------------

-- 검증 1: member.role CHECK — 허용되지 않는 역할
-- INSERT INTO member (member_id, email, nickname, role)
-- VALUES (9999, 'test@test.com', 'test', 'superadmin');
-- 기대: chk_member_role 위반으로 거부

-- 검증 2: place.open_time >= close_time — G4 차단 조건
-- INSERT INTO place (place_id, name, category, address, latitude, longitude,
--   indoor_outdoor, source_type, open_time, close_time, is_active)
-- VALUES (9999, 'test', 'restaurant', 'test', 37.0, 127.0,
--   'indoor', 'partner', '22:00', '10:00', TRUE);
-- 기대: chk_place_hours 위반으로 거부

-- 검증 3: spot_review.rating 범위 초과
-- INSERT INTO spot_review (review_id, course_id, place_id, member_id, rating, review_status)
-- VALUES (9999, 1, 1, 1, 6, 'normal');
-- 기대: chk_rating 위반으로 거부

-- 검증 4: course_request.budget_amount <= 0
-- INSERT INTO course_request (request_id, member_id, region, visit_date,
--   time_from, time_to, budget_type, budget_amount, transport)
-- VALUES (9999, 1, 'test', '2026-10-15', '10:00', '21:00', 'total', -10000, 'walk');
-- 기대: chk_budget_positive 위반으로 거부

-- 검증 5: disruption.user_decision 허용되지 않는 값
-- INSERT INTO disruption (disruption_id, course_id, disruption_type, reason, user_decision)
-- VALUES (9999, 1, 'weather', 'test', 'invalid_status');
-- 기대: chk_user_decision 위반으로 거부

-- 검증 6: course_leg.transport 열거 외 값 — BR-COURSE-01
-- INSERT INTO course_leg (leg_id, course_id, from_spot_id, to_spot_id,
--   transport, travel_minutes, distance_km)
-- VALUES (9999, 1, 1, 2, 'helicopter', 5, 10.0);
-- 기대: chk_leg_transport 위반으로 거부