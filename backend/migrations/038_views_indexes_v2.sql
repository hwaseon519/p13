-- 038_views_indexes_v2.sql: 2차 R2-11, R2-13 (FR-313~315, FR-331). data-model.md §5
-- 1차 v_region_place_count는 바꾸지 않는다.
CREATE OR REPLACE VIEW v_region_place_category AS
SELECT r.region_code, p.category, COUNT(p.place_id) AS active_place_count
  FROM region r
  JOIN place p ON p.region_code = r.region_code
   AND p.is_active = TRUE
   AND (p.event_end IS NULL OR p.event_end >= CURRENT_DATE)
 WHERE r.level = 'district'
 GROUP BY r.region_code, p.category;

CREATE INDEX IF NOT EXISTS ix_course_created ON course (created_at, version_no, status);
CREATE INDEX IF NOT EXISTS ix_member_created ON member (created_at, status);
CREATE INDEX IF NOT EXISTS ix_cr_region ON course_request (region_code, created_at);

-- 1차 v_current_course는 SELECT c.* 라 생성 시점의 열로 고정된다. 033의 새 열(precip_*)이 보이도록
-- 정의는 바꾸지 않고 같은 문장으로 다시 만든다 (1차 002_views.sql과 동일).
CREATE OR REPLACE VIEW v_current_course AS
SELECT c.*
  FROM course c
  JOIN (SELECT course_code, MAX(version_no) AS version_no
          FROM course
         WHERE status NOT IN ('archived', 'proposed')
         GROUP BY course_code) m
    ON m.course_code = c.course_code AND m.version_no = c.version_no;
