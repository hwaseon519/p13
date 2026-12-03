-- 001_schema.sql
-- 기준: design/맞춤하루코스_ddl.sql 16개 테이블 + data-model.md §1 변경 + §2 새 테이블 9개
-- 대상: MariaDB 12.1, utf8mb4_unicode_ci. FK 의존 순서로 생성한다.

-- ---------- 지역·조직 (data-model §2) ----------
CREATE TABLE region (
    region_code  VARCHAR(20)  NOT NULL,
    name         VARCHAR(50)  NOT NULL,
    short_name   VARCHAR(20)  NOT NULL,
    parent_code  VARCHAR(20),
    CONSTRAINT pk_region PRIMARY KEY (region_code)
);

CREATE TABLE region_adjacent (
    region_code   VARCHAR(20) NOT NULL,
    adjacent_code VARCHAR(20) NOT NULL,
    CONSTRAINT pk_region_adjacent PRIMARY KEY (region_code, adjacent_code),
    CONSTRAINT fk_ra_region FOREIGN KEY (region_code) REFERENCES region(region_code),
    CONSTRAINT fk_ra_adjacent FOREIGN KEY (adjacent_code) REFERENCES region(region_code)
);

CREATE TABLE organization (
    organization_id BIGINT       NOT NULL AUTO_INCREMENT,
    name            VARCHAR(100) NOT NULL,
    type            VARCHAR(20)  NOT NULL,
    region_code     VARCHAR(20),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_organization PRIMARY KEY (organization_id),
    CONSTRAINT fk_org_region FOREIGN KEY (region_code) REFERENCES region(region_code),
    CONSTRAINT chk_org_type CHECK (type IN ('store', 'government'))
);

-- ---------- A 영역: 사용자 ----------
CREATE TABLE member (
    member_id       BIGINT       NOT NULL AUTO_INCREMENT,
    email           VARCHAR(200) NOT NULL,
    nickname        VARCHAR(50)  NOT NULL,
    role            VARCHAR(20)  NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    status          VARCHAR(20)  NOT NULL DEFAULT 'active',
    organization_id BIGINT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NULL,
    CONSTRAINT pk_member PRIMARY KEY (member_id),
    CONSTRAINT uq_member_email UNIQUE (email),
    CONSTRAINT fk_member_org FOREIGN KEY (organization_id) REFERENCES organization(organization_id),
    CONSTRAINT chk_member_role CHECK (role IN ('user', 'store_admin', 'gov_admin', 'admin')),
    CONSTRAINT chk_member_status CHECK (status IN ('active', 'disabled'))
);

CREATE TABLE user_pref_weight (
    pref_weight_id  BIGINT       NOT NULL AUTO_INCREMENT,
    member_id       BIGINT       NOT NULL,
    pref_category   VARCHAR(20)  NOT NULL,
    pref_code       VARCHAR(20)  NOT NULL,
    weight          NUMERIC(5,2) NOT NULL DEFAULT 1.00,
    updated_at      TIMESTAMP    NULL,
    CONSTRAINT pk_user_pref_weight PRIMARY KEY (pref_weight_id),
    CONSTRAINT fk_upw_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT uq_upw UNIQUE (member_id, pref_category, pref_code)
);

CREATE TABLE consent (
    consent_id    BIGINT      NOT NULL AUTO_INCREMENT,
    member_id     BIGINT      NOT NULL,
    consent_type  VARCHAR(20) NOT NULL,
    version       VARCHAR(20) NOT NULL DEFAULT '2026-11',
    agreed_at     TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    withdrawn_at  TIMESTAMP   NULL,
    CONSTRAINT pk_consent PRIMARY KEY (consent_id),
    CONSTRAINT fk_consent_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_consent_type CHECK (consent_type IN ('location', 'preference', 'companion', 'push'))
);

CREATE TABLE refresh_token (
    token_id     BIGINT     NOT NULL AUTO_INCREMENT,
    member_id    BIGINT     NOT NULL,
    token_hash   CHAR(64)   NOT NULL,
    expires_at   TIMESTAMP  NOT NULL,
    revoked_at   TIMESTAMP  NULL,
    replaced_by  BIGINT,
    created_at   TIMESTAMP  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_refresh_token PRIMARY KEY (token_id),
    CONSTRAINT uq_refresh_hash UNIQUE (token_hash),
    CONSTRAINT fk_rt_member FOREIGN KEY (member_id) REFERENCES member(member_id)
);

-- ---------- B 영역: 장소 ----------
CREATE TABLE place (
    place_id            BIGINT        NOT NULL AUTO_INCREMENT,
    name                VARCHAR(100)  NOT NULL,
    category            VARCHAR(20)   NOT NULL,
    region_code         VARCHAR(20)   NOT NULL,
    organization_id     BIGINT,
    address             VARCHAR(300)  NOT NULL,
    latitude            NUMERIC(10,7) NOT NULL,
    longitude           NUMERIC(10,7) NOT NULL,
    avg_price           NUMERIC(12,0),
    open_time           TIME,
    close_time          TIME,
    break_start         TIME,
    break_end           TIME,
    avg_stay_minutes    SMALLINT,
    indoor_outdoor      VARCHAR(10)   NOT NULL,
    parking_available   BOOLEAN,
    booking_available   BOOLEAN,
    phone               VARCHAR(20),
    description         TEXT,
    mood_tags           VARCHAR(200),
    source_type         VARCHAR(20)   NOT NULL,
    registered_by       BIGINT,
    event_start         DATE,
    event_end           DATE,
    is_active           BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP     NULL,
    CONSTRAINT pk_place PRIMARY KEY (place_id),
    CONSTRAINT fk_place_member FOREIGN KEY (registered_by) REFERENCES member(member_id),
    CONSTRAINT fk_place_region FOREIGN KEY (region_code) REFERENCES region(region_code),
    CONSTRAINT fk_place_org FOREIGN KEY (organization_id) REFERENCES organization(organization_id),
    -- G4: 자정 넘김 영업은 첫 출시 미지원 (spec Assumptions)
    CONSTRAINT chk_place_hours CHECK (open_time < close_time OR open_time IS NULL),
    CONSTRAINT chk_place_break CHECK (break_start < break_end OR break_start IS NULL),
    CONSTRAINT chk_place_price CHECK (avg_price >= 0 OR avg_price IS NULL),
    CONSTRAINT chk_place_indoor CHECK (indoor_outdoor IN ('indoor', 'outdoor', 'both')),
    CONSTRAINT chk_place_source CHECK (source_type IN ('partner', 'government', 'crawl', 'seed')),
    CONSTRAINT chk_place_event CHECK (event_start <= event_end OR event_start IS NULL OR event_end IS NULL)
);
CREATE INDEX ix_place_region_active ON place (region_code, is_active);
CREATE INDEX ix_place_category ON place (category, is_active);

CREATE TABLE place_manager (
    member_id  BIGINT NOT NULL,
    place_id   BIGINT NOT NULL,
    CONSTRAINT pk_place_manager PRIMARY KEY (member_id, place_id),
    CONSTRAINT fk_pm_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT fk_pm_place FOREIGN KEY (place_id) REFERENCES place(place_id)
);

CREATE TABLE place_weekly_closure (
    closure_id      BIGINT   NOT NULL AUTO_INCREMENT,
    place_id        BIGINT   NOT NULL,
    day_of_week     SMALLINT NOT NULL,
    CONSTRAINT pk_place_weekly_closure PRIMARY KEY (closure_id),
    CONSTRAINT fk_pwc_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_pwc UNIQUE (place_id, day_of_week),
    CONSTRAINT chk_day_range CHECK (day_of_week BETWEEN 0 AND 6)
);

CREATE TABLE place_temp_closure (
    temp_closure_id BIGINT    NOT NULL AUTO_INCREMENT,
    place_id        BIGINT    NOT NULL,
    closure_date    DATE      NOT NULL,
    registered_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_place_temp_closure PRIMARY KEY (temp_closure_id),
    CONSTRAINT fk_ptc_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_ptc UNIQUE (place_id, closure_date)
);

CREATE TABLE place_change_log (
    log_id          BIGINT       NOT NULL AUTO_INCREMENT,
    place_id        BIGINT       NOT NULL,
    changed_by      BIGINT       NOT NULL,
    change_reason   VARCHAR(500) NOT NULL,
    field_name      VARCHAR(50)  NOT NULL,
    old_value       VARCHAR(200),
    new_value       VARCHAR(200),
    changed_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    review_status   VARCHAR(20)  NOT NULL DEFAULT 'applied',
    reviewed_by     BIGINT,
    reviewed_at     TIMESTAMP    NULL,
    review_note     VARCHAR(500),
    CONSTRAINT pk_place_change_log PRIMARY KEY (log_id),
    CONSTRAINT fk_pcl_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT fk_pcl_member FOREIGN KEY (changed_by) REFERENCES member(member_id),
    CONSTRAINT fk_pcl_reviewer FOREIGN KEY (reviewed_by) REFERENCES member(member_id),
    CONSTRAINT chk_pcl_review CHECK (review_status IN ('applied', 'pending', 'approved', 'rejected'))
);

-- ---------- C 영역: 코스 ----------
CREATE TABLE course_request (
    request_id          BIGINT        NOT NULL AUTO_INCREMENT,
    member_id           BIGINT,
    guest_token_hash    CHAR(64),
    region_code         VARCHAR(20)   NOT NULL,
    include_nearby      BOOLEAN       NOT NULL DEFAULT FALSE,
    visit_date          DATE          NOT NULL,
    time_from           TIME          NOT NULL,
    time_to             TIME          NOT NULL,
    budget_type         VARCHAR(10)   NOT NULL,
    budget_amount       NUMERIC(12,0) NOT NULL,
    companion_type      VARCHAR(20),
    party_size          SMALLINT,
    mood                VARCHAR(20),
    indoor_outdoor_pref VARCHAR(10),
    transport           VARCHAR(20)   NOT NULL,
    consented_at        TIMESTAMP     NULL,
    created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_course_request PRIMARY KEY (request_id),
    CONSTRAINT fk_cr_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT fk_cr_region FOREIGN KEY (region_code) REFERENCES region(region_code),
    CONSTRAINT chk_cr_owner CHECK (member_id IS NOT NULL OR guest_token_hash IS NOT NULL),
    CONSTRAINT chk_budget_type CHECK (budget_type IN ('total', 'per_person')),
    CONSTRAINT chk_budget_positive CHECK (budget_amount > 0),
    CONSTRAINT chk_party_positive CHECK (party_size > 0 OR party_size IS NULL),
    CONSTRAINT chk_time_range CHECK (time_from < time_to),
    CONSTRAINT chk_cr_transport CHECK (transport IN ('walk', 'car', 'public_transit'))
);
CREATE INDEX ix_cr_guest ON course_request (guest_token_hash);

CREATE TABLE request_preference (
    pref_id         BIGINT      NOT NULL AUTO_INCREMENT,
    request_id      BIGINT      NOT NULL,
    pref_category   VARCHAR(20) NOT NULL,
    pref_code       VARCHAR(20) NOT NULL,
    CONSTRAINT pk_request_preference PRIMARY KEY (pref_id),
    CONSTRAINT fk_rp_request FOREIGN KEY (request_id) REFERENCES course_request(request_id) ON DELETE CASCADE
);

CREATE TABLE course (
    course_id           BIGINT       NOT NULL AUTO_INCREMENT,
    course_code         VARCHAR(20)  NOT NULL,
    request_id          BIGINT       NOT NULL,
    member_id           BIGINT,
    version_no          SMALLINT     NOT NULL DEFAULT 1,
    status              VARCHAR(20)  NOT NULL DEFAULT 'generating',
    parent_course_id    BIGINT,
    change_reason       VARCHAR(500),
    failure_reason      VARCHAR(500),
    engine              VARCHAR(10)  NOT NULL DEFAULT 'rule',
    weather_applied     BOOLEAN      NOT NULL DEFAULT FALSE,
    rain_expected       BOOLEAN      NOT NULL DEFAULT FALSE,
    rationale           TEXT,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NULL,
    CONSTRAINT pk_course PRIMARY KEY (course_id),
    CONSTRAINT uq_course_code_ver UNIQUE (course_code, version_no),
    CONSTRAINT fk_co_request FOREIGN KEY (request_id) REFERENCES course_request(request_id),
    CONSTRAINT fk_co_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT fk_co_parent FOREIGN KEY (parent_course_id) REFERENCES course(course_id),
    CONSTRAINT chk_course_status CHECK (status IN ('generating', 'active', 'in_use', 'completed', 'archived', 'failed', 'proposed')),
    CONSTRAINT chk_course_engine CHECK (engine IN ('rule', 'claude'))
);
CREATE INDEX ix_course_member ON course (member_id, status);

CREATE TABLE course_spot (
    spot_id             BIGINT        NOT NULL AUTO_INCREMENT,
    course_id           BIGINT        NOT NULL,
    spot_type           VARCHAR(10)   NOT NULL DEFAULT 'place',
    place_id            BIGINT,
    visit_order         SMALLINT      NOT NULL,
    stay_minutes        SMALLINT      NOT NULL,
    estimated_cost      NUMERIC(12,0) NOT NULL,
    reservation_status  VARCHAR(20)   NOT NULL DEFAULT 'none',
    CONSTRAINT pk_course_spot PRIMARY KEY (spot_id),
    CONSTRAINT fk_cs_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_cs_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT uq_cs_order UNIQUE (course_id, visit_order),
    CONSTRAINT chk_spot_type CHECK (spot_type IN ('place', 'free_time')),
    CONSTRAINT chk_spot_place CHECK (spot_type = 'free_time' OR place_id IS NOT NULL),
    CONSTRAINT chk_reservation_status CHECK (reservation_status IN ('none', 'reserved', 'waiting'))
);

CREATE TABLE course_leg (
    leg_id          BIGINT       NOT NULL AUTO_INCREMENT,
    course_id       BIGINT       NOT NULL,
    from_spot_id    BIGINT       NOT NULL,
    to_spot_id      BIGINT       NOT NULL,
    transport       VARCHAR(20)  NOT NULL,
    travel_minutes  SMALLINT     NOT NULL,
    distance_km     NUMERIC(6,1) NOT NULL,
    is_estimated    BOOLEAN      NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_course_leg PRIMARY KEY (leg_id),
    CONSTRAINT fk_cl_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_cl_from FOREIGN KEY (from_spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_cl_to FOREIGN KEY (to_spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT chk_leg_transport CHECK (transport IN ('walk', 'car', 'public_transit'))
);

-- ---------- D 영역: 예약 ----------
CREATE TABLE reservation (
    reservation_id      BIGINT        NOT NULL AUTO_INCREMENT,
    spot_id             BIGINT        NOT NULL,
    place_id            BIGINT        NOT NULL,
    member_id           BIGINT        NOT NULL,
    reserved_time       DATETIME      NOT NULL,
    party_size          SMALLINT      NOT NULL,
    status              VARCHAR(20)   NOT NULL DEFAULT 'pending',
    external_booking_id VARCHAR(100),
    commission_amount   NUMERIC(12,0),
    settlement_target   BOOLEAN       NOT NULL DEFAULT FALSE,
    is_simulated        BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP     NULL,
    CONSTRAINT pk_reservation PRIMARY KEY (reservation_id),
    CONSTRAINT fk_rv_spot FOREIGN KEY (spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_rv_place FOREIGN KEY (place_id) REFERENCES place(place_id),
    CONSTRAINT fk_rv_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_rv_status CHECK (status IN ('pending', 'waiting', 'confirmed', 'cancelled', 'completed')),
    CONSTRAINT chk_rv_party CHECK (party_size > 0),
    CONSTRAINT chk_commission CHECK (commission_amount >= 0 OR commission_amount IS NULL)
);

-- ---------- E 영역: 평가 ----------
CREATE TABLE spot_review (
    review_id       BIGINT      NOT NULL AUTO_INCREMENT,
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
    CONSTRAINT uq_spot_review UNIQUE (course_id, place_id, member_id),
    CONSTRAINT chk_rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT chk_sr_review_status CHECK (review_status IN ('normal', 'held', 'rejected'))
);

CREATE TABLE course_review (
    course_review_id    BIGINT      NOT NULL AUTO_INCREMENT,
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
    CONSTRAINT uq_course_review UNIQUE (course_id, member_id),
    CONSTRAINT chk_satisfaction CHECK (satisfaction BETWEEN 1 AND 5),
    CONSTRAINT chk_route_sat CHECK (route_satisfaction BETWEEN 1 AND 5),
    CONSTRAINT chk_budget_fit CHECK (budget_fit BETWEEN 1 AND 5),
    CONSTRAINT chk_crv_review_status CHECK (review_status IN ('normal', 'held', 'rejected'))
);

-- ---------- F 영역: 게이트·변동·알림 ----------
CREATE TABLE gate_event (
    event_id            BIGINT       NOT NULL AUTO_INCREMENT,
    gate_code           VARCHAR(10)  NOT NULL,
    related_entity_type VARCHAR(30)  NOT NULL,
    related_entity_id   BIGINT,
    member_id           BIGINT,
    status              VARCHAR(20)  NOT NULL DEFAULT 'triggered',
    trigger_reason      VARCHAR(500) NOT NULL,
    resolved_by         BIGINT,
    resolved_at         TIMESTAMP    NULL,
    resolution_note     VARCHAR(500),
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_gate_event PRIMARY KEY (event_id),
    CONSTRAINT fk_ge_resolved FOREIGN KEY (resolved_by) REFERENCES member(member_id),
    CONSTRAINT fk_ge_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT chk_gate_code CHECK (gate_code IN ('G0', 'G1', 'G2', 'G3', 'G4')),
    CONSTRAINT chk_gate_status CHECK (status IN ('triggered', 'resolved', 'rejected'))
);
CREATE INDEX ix_gate_code_status ON gate_event (gate_code, status);

CREATE TABLE disruption (
    disruption_id       BIGINT       NOT NULL AUTO_INCREMENT,
    course_id           BIGINT       NOT NULL,
    disruption_type     VARCHAR(20)  NOT NULL,
    affected_spot_id    BIGINT,
    reason              VARCHAR(500) NOT NULL,
    suggested_course_id BIGINT,
    user_decision       VARCHAR(20)  NOT NULL DEFAULT 'pending',
    source_log_id       BIGINT,
    reported_by         BIGINT,
    expires_at          DATETIME,
    detected_at         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    notified_at         TIMESTAMP(3) NULL,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at          TIMESTAMP    NULL,
    CONSTRAINT pk_disruption PRIMARY KEY (disruption_id),
    CONSTRAINT fk_dis_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_dis_spot FOREIGN KEY (affected_spot_id) REFERENCES course_spot(spot_id),
    CONSTRAINT fk_dis_suggested FOREIGN KEY (suggested_course_id) REFERENCES course(course_id),
    CONSTRAINT fk_dis_log FOREIGN KEY (source_log_id) REFERENCES place_change_log(log_id),
    CONSTRAINT fk_dis_reporter FOREIGN KEY (reported_by) REFERENCES member(member_id),
    CONSTRAINT chk_disruption_type CHECK (disruption_type IN ('weather', 'closure', 'traffic', 'booking', 'store_change', 'user_report')),
    CONSTRAINT chk_user_decision CHECK (user_decision IN ('pending', 'approved', 'rejected', 'skipped', 'freetime', 'expired'))
);

CREATE TABLE notification (
    notification_id   BIGINT       NOT NULL AUTO_INCREMENT,
    member_id         BIGINT,
    guest_token_hash  CHAR(64),
    type              VARCHAR(30)  NOT NULL,
    course_id         BIGINT,
    disruption_id     BIGINT,
    title             VARCHAR(200) NOT NULL,
    body              VARCHAR(1000),
    read_at           TIMESTAMP    NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT pk_notification PRIMARY KEY (notification_id),
    CONSTRAINT fk_nt_member FOREIGN KEY (member_id) REFERENCES member(member_id),
    CONSTRAINT fk_nt_course FOREIGN KEY (course_id) REFERENCES course(course_id),
    CONSTRAINT fk_nt_disruption FOREIGN KEY (disruption_id) REFERENCES disruption(disruption_id),
    CONSTRAINT chk_nt_owner CHECK (member_id IS NOT NULL OR guest_token_hash IS NOT NULL)
);
CREATE INDEX ix_nt_member ON notification (member_id, read_at);
CREATE INDEX ix_nt_guest ON notification (guest_token_hash, read_at);

CREATE TABLE push_subscription (
    subscription_id BIGINT       NOT NULL AUTO_INCREMENT,
    member_id       BIGINT       NOT NULL,
    endpoint        VARCHAR(500) NOT NULL,
    p256dh          VARCHAR(200) NOT NULL,
    auth            VARCHAR(100) NOT NULL,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_push_subscription PRIMARY KEY (subscription_id),
    CONSTRAINT uq_push_endpoint UNIQUE (endpoint),
    CONSTRAINT fk_ps_member FOREIGN KEY (member_id) REFERENCES member(member_id)
);

CREATE TABLE app_setting (
    setting_key    VARCHAR(50)  NOT NULL,
    setting_value  VARCHAR(200),
    description    VARCHAR(300),
    updated_by     BIGINT,
    updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_app_setting PRIMARY KEY (setting_key),
    CONSTRAINT fk_as_member FOREIGN KEY (updated_by) REFERENCES member(member_id)
);
