-- 004_auth_limits.sql: FR-001a 로그인 제한, FR-050 방문일 전 점검 시각. data-model.md §2와 함께 관리한다.
CREATE TABLE login_attempt (
    attempt_id    BIGINT       NOT NULL AUTO_INCREMENT,
    account_key   VARCHAR(200) NOT NULL,
    ip            VARCHAR(64)  NOT NULL,
    success       BOOLEAN      NOT NULL,
    attempted_at  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT pk_login_attempt PRIMARY KEY (attempt_id)
);
CREATE INDEX ix_la_account ON login_attempt (account_key, attempted_at);
CREATE INDEX ix_la_ip ON login_attempt (ip, attempted_at);

INSERT INTO app_setting (setting_key, setting_value, description) VALUES
 ('auth.password_min',   '10', 'FR-001a 비밀번호 최소 길이'),
 ('auth.lock_fail_count','5',  'FR-001a 로그인 실패 누적 횟수 (같은 계정 또는 같은 접속지)'),
 ('auth.lock_minutes',   '15', 'FR-001a 로그인 제한 시간(분)'),
 ('watch.daily_hour',    '7',  'FR-050 방문일 전 변동 점검 실행 시각(KST 시)');
