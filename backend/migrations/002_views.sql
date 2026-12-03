-- 002_views.sql: data-model.md §3. 유도 속성은 이 뷰에서만 계산한다.

-- G0: 지역별 활성 장소 수. 기간이 끝난 행사는 제외한다.
CREATE OR REPLACE VIEW v_region_place_count AS
SELECT r.region_code,
       COUNT(p.place_id) AS active_place_count
  FROM region r
  LEFT JOIN place p
    ON p.region_code = r.region_code
   AND p.is_active = TRUE
   AND (p.event_end IS NULL OR p.event_end >= CURRENT_DATE)
 GROUP BY r.region_code;

-- A3: 1인당 예산은 인원을 곱한다.
CREATE OR REPLACE VIEW v_course_summary AS
SELECT co.course_id,
       co.course_code,
       co.version_no,
       co.status,
       CASE cr.budget_type
            WHEN 'per_person' THEN cr.budget_amount * COALESCE(cr.party_size, 1)
            ELSE cr.budget_amount END                         AS budget_total,
       COALESCE(s.total_cost, 0)                              AS total_estimated_cost,
       CASE cr.budget_type
            WHEN 'per_person' THEN cr.budget_amount * COALESCE(cr.party_size, 1)
            ELSE cr.budget_amount END - COALESCE(s.total_cost, 0) AS budget_remaining,
       COALESCE(s.total_stay, 0)                              AS total_stay_minutes,
       COALESCE(l.total_travel, 0)                            AS total_travel_minutes
  FROM course co
  JOIN course_request cr ON cr.request_id = co.request_id
  LEFT JOIN (SELECT course_id, SUM(estimated_cost) AS total_cost, SUM(stay_minutes) AS total_stay
               FROM course_spot GROUP BY course_id) s ON s.course_id = co.course_id
  LEFT JOIN (SELECT course_id, SUM(travel_minutes) AS total_travel
               FROM course_leg GROUP BY course_id) l ON l.course_id = co.course_id;

CREATE OR REPLACE VIEW v_place_rating AS
SELECT place_id, AVG(rating) AS avg_rating, COUNT(*) AS review_count
  FROM spot_review
 WHERE review_status = 'normal'
 GROUP BY place_id;

-- B14: 장소 평가와 코스 평가를 분리한다.
CREATE OR REPLACE VIEW v_valid_spot_review AS
SELECT * FROM spot_review WHERE review_status = 'normal';

CREATE OR REPLACE VIEW v_valid_course_review AS
SELECT * FROM course_review WHERE review_status = 'normal';

-- 코스 코드별 현재 버전 (archived, proposed, failed 제외 중 최신. 없으면 failed/generating 포함 최신)
CREATE OR REPLACE VIEW v_current_course AS
SELECT c.*
  FROM course c
  JOIN (SELECT course_code, MAX(version_no) AS version_no
          FROM course
         WHERE status NOT IN ('archived', 'proposed')
         GROUP BY course_code) m
    ON m.course_code = c.course_code AND m.version_no = c.version_no;
