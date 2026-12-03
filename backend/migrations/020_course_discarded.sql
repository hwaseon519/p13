-- 020_course_discarded.sql: 거부·만료된 재구성 제안을 코스 이력(GET /versions)에서 빼기 위한 표시.
-- 제안(proposed)은 거부되면 archived가 되지만, 대체되어 보존되는 이전 버전과 구분해야 한다 (FR-035, FR-054).
ALTER TABLE course ADD COLUMN discarded_at TIMESTAMP NULL AFTER failure_reason;
