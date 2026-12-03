-- 036_place_import_job.sql: 2차 R2-12 (FR-328, FR-329). data-model.md §3.3
-- 업로드 원본 파일은 저장하지 않는다. 행별 정규화 값과 검증 결과만 JSON으로 둔다.
CREATE TABLE IF NOT EXISTS place_import_job (
    job_id        BIGINT      NOT NULL AUTO_INCREMENT,
    uploaded_by   BIGINT      NOT NULL,
    status        VARCHAR(20) NOT NULL DEFAULT 'previewed',
    total_rows    INT         NOT NULL DEFAULT 0,
    valid_rows    INT         NOT NULL DEFAULT 0,
    error_rows    INT         NOT NULL DEFAULT 0,
    warning_rows  INT         NOT NULL DEFAULT 0,
    success_rows  INT         NULL,
    failed_rows   INT         NULL,
    rows_json     LONGTEXT    NOT NULL,
    created_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    committed_at  TIMESTAMP   NULL,
    CONSTRAINT pk_place_import_job PRIMARY KEY (job_id),
    CONSTRAINT fk_pij_member FOREIGN KEY (uploaded_by) REFERENCES member(member_id),
    CONSTRAINT chk_pij_status CHECK (status IN ('previewed', 'committed', 'expired')),
    CONSTRAINT chk_pij_json CHECK (JSON_VALID(rows_json))
);
