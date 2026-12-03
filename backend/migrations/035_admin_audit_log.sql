-- 035_admin_audit_log.sql: 2차 R2-13 (FR-335). data-model.md §3.2
CREATE TABLE IF NOT EXISTS admin_audit_log (
    audit_id     BIGINT       NOT NULL AUTO_INCREMENT,
    entity_type  VARCHAR(30)  NOT NULL,
    entity_key   VARCHAR(50)  NOT NULL,
    field_name   VARCHAR(50)  NOT NULL,
    old_value    VARCHAR(200) NULL,
    new_value    VARCHAR(200) NULL,
    changed_by   BIGINT       NOT NULL,
    changed_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_admin_audit_log PRIMARY KEY (audit_id),
    CONSTRAINT fk_aal_member FOREIGN KEY (changed_by) REFERENCES member(member_id),
    CONSTRAINT chk_aal_entity CHECK (entity_type IN ('region', 'region_adjacent'))
);
CREATE INDEX IF NOT EXISTS ix_aal_entity ON admin_audit_log (entity_type, entity_key, changed_at);
