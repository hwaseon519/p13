-- 030_region_hierarchy.sql: 2차 R2-2, R2-13 (FR-221, FR-222, FR-331). data-model.md §2.1
-- 추가 전용·재실행 안전. 기존 지역 행은 기본값(district, 공개)으로 1차와 같게 동작한다.
ALTER TABLE region
  ADD COLUMN IF NOT EXISTS level      VARCHAR(10)   NOT NULL DEFAULT 'district' AFTER parent_code,
  ADD COLUMN IF NOT EXISTS is_open    BOOLEAN       NOT NULL DEFAULT TRUE AFTER level,
  ADD COLUMN IF NOT EXISTS center_lat NUMERIC(10,7) NULL,
  ADD COLUMN IF NOT EXISTS center_lng NUMERIC(10,7) NULL,
  ADD COLUMN IF NOT EXISTS sort_order SMALLINT      NULL;
ALTER TABLE region DROP CONSTRAINT IF EXISTS chk_region_level;
ALTER TABLE region ADD CONSTRAINT chk_region_level CHECK (level IN ('province', 'district'));

INSERT IGNORE INTO region (region_code, name, short_name, parent_code, level, is_open, sort_order) VALUES
 ('seoul','서울특별시','서울',NULL,'province',TRUE,1), ('busan','부산광역시','부산',NULL,'province',TRUE,2),
 ('daegu','대구광역시','대구',NULL,'province',TRUE,3), ('incheon','인천광역시','인천',NULL,'province',TRUE,4),
 ('gwangju','광주광역시','광주',NULL,'province',TRUE,5), ('daejeon','대전광역시','대전',NULL,'province',TRUE,6),
 ('ulsan','울산광역시','울산',NULL,'province',TRUE,7), ('sejong','세종특별자치시','세종',NULL,'province',TRUE,8),
 ('gyeonggi','경기도','경기',NULL,'province',TRUE,9), ('gangwon','강원특별자치도','강원',NULL,'province',TRUE,10),
 ('chungbuk','충청북도','충북',NULL,'province',TRUE,11), ('chungnam','충청남도','충남',NULL,'province',TRUE,12),
 ('jeonbuk','전북특별자치도','전북',NULL,'province',TRUE,13), ('jeonnam','전라남도','전남',NULL,'province',TRUE,14),
 ('gyeongbuk','경상북도','경북',NULL,'province',TRUE,15), ('gyeongnam','경상남도','경남',NULL,'province',TRUE,16),
 ('jeju','제주특별자치도','제주',NULL,'province',TRUE,17);

UPDATE region SET parent_code = 'seoul'
 WHERE region_code LIKE 'seoul-%' AND parent_code IS NULL;

UPDATE region SET center_lat = CASE region_code
    WHEN 'seoul-seongdong' THEN 37.5634 WHEN 'seoul-mapo' THEN 37.5663 WHEN 'seoul-jongno' THEN 37.5735
    WHEN 'seoul-gangnam' THEN 37.5172 WHEN 'seoul-songpa' THEN 37.5145 WHEN 'seoul-yongsan' THEN 37.5326
    WHEN 'seoul-seodaemun' THEN 37.5791 WHEN 'seoul-gwangjin' THEN 37.5385 WHEN 'seoul-dongdaemun' THEN 37.5744 END,
                  center_lng = CASE region_code
    WHEN 'seoul-seongdong' THEN 127.0369 WHEN 'seoul-mapo' THEN 126.9019 WHEN 'seoul-jongno' THEN 126.9790
    WHEN 'seoul-gangnam' THEN 127.0473 WHEN 'seoul-songpa' THEN 127.1059 WHEN 'seoul-yongsan' THEN 126.9906
    WHEN 'seoul-seodaemun' THEN 126.9368 WHEN 'seoul-gwangjin' THEN 127.0823 WHEN 'seoul-dongdaemun' THEN 127.0400 END
 WHERE region_code IN ('seoul-seongdong','seoul-mapo','seoul-jongno','seoul-gangnam','seoul-songpa',
                       'seoul-yongsan','seoul-seodaemun','seoul-gwangjin','seoul-dongdaemun')
   AND center_lat IS NULL;

ALTER TABLE region
  ADD CONSTRAINT fk_region_parent FOREIGN KEY IF NOT EXISTS (parent_code) REFERENCES region(region_code);
