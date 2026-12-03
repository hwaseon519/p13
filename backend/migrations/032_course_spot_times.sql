-- 032_course_spot_times.sql: 2차 R2-5 (FR-251). data-model.md §2.3
-- 1차 행은 NULL로 남고 scripts/backfill-spot-times.ts 가 NULL만 채운다. 보정 전에는 조회 시 계산값을 쓴다.
ALTER TABLE course_spot
  ADD COLUMN IF NOT EXISTS arrive_time TIME NULL AFTER stay_minutes,
  ADD COLUMN IF NOT EXISTS start_time  TIME NULL AFTER arrive_time,
  ADD COLUMN IF NOT EXISTS end_time    TIME NULL AFTER start_time;
