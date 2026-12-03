-- 010_member_withdrawal.sql: 회원 탈퇴 (FR-006, T122a)
-- 탈퇴 회원은 행을 지우지 않고 익명화한다(변경 이력·게이트 이력·정산 기록이 member를 참조하므로).
-- email은 `withdrawn-{id}@invalid`로 바꿔 UNIQUE를 유지하고, 같은 이메일로 재가입할 수 있게 한다.
ALTER TABLE member DROP CONSTRAINT chk_member_status;
ALTER TABLE member ADD CONSTRAINT chk_member_status CHECK (status IN ('active', 'disabled', 'withdrawn'));
ALTER TABLE member MODIFY password_hash VARCHAR(255) NULL;
