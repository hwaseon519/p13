-- 005_companion_check.sql: FR-010 동행자 5종 (alone, couple, friends, family, kids). 기존 행은 모두 이 값이거나 NULL이다.
ALTER TABLE course_request
  ADD CONSTRAINT chk_cr_companion CHECK (companion_type IS NULL OR companion_type IN ('alone','couple','friends','family','kids'));
