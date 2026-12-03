-- 033_course_weather.sql: 2차 R2-8 (FR-281, FR-284). data-model.md §2.4
-- rain_expected는 지우지 않고 "비 또는 눈"으로 의미를 넓힌다. 보정은 NULL만 채운다.
ALTER TABLE course
  ADD COLUMN IF NOT EXISTS precip_type VARCHAR(10) NULL AFTER rain_expected,
  ADD COLUMN IF NOT EXISTS precip_from TIME        NULL AFTER precip_type,
  ADD COLUMN IF NOT EXISTS precip_part VARCHAR(10) NULL AFTER precip_from;
ALTER TABLE course DROP CONSTRAINT IF EXISTS chk_course_precip;
ALTER TABLE course ADD CONSTRAINT chk_course_precip
  CHECK (precip_type IS NULL OR precip_type IN ('none', 'rain', 'snow', 'mixed'));
ALTER TABLE course DROP CONSTRAINT IF EXISTS chk_course_precip_part;
ALTER TABLE course ADD CONSTRAINT chk_course_precip_part
  CHECK (precip_part IS NULL OR precip_part IN ('am', 'pm', 'allday'));
UPDATE course
   SET precip_type = CASE WHEN rain_expected THEN 'rain' ELSE 'none' END
 WHERE precip_type IS NULL AND weather_applied = TRUE;
