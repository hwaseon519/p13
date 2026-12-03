-- 034_member_course_state.sql: 2차 R2-7 (FR-271~276). data-model.md §3.1
-- 행이 없으면 "저장 안 함·삭제 안 함"이라 기존 코스는 보정 없이 1차와 같다.
CREATE TABLE IF NOT EXISTS member_course_state (
    member_id    BIGINT      NOT NULL,
    course_code  VARCHAR(20) NOT NULL,
    saved_at     TIMESTAMP   NULL,
    deleted_at   TIMESTAMP   NULL,
    updated_at   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT pk_member_course_state PRIMARY KEY (member_id, course_code),
    CONSTRAINT fk_mcs_member FOREIGN KEY (member_id) REFERENCES member(member_id)
);
CREATE INDEX IF NOT EXISTS ix_mcs_saved ON member_course_state (member_id, saved_at);
