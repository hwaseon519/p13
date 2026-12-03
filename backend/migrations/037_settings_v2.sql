-- 037_settings_v2.sql: 2차 기준값 (FR-281, FR-312, FR-315, FR-329). data-model.md §4
-- INSERT IGNORE: 운영자가 이미 바꾼 값은 덮지 않는다.
INSERT IGNORE INTO app_setting (setting_key, setting_value, description) VALUES
 ('import.max_rows',          '1000', '장소 일괄 등록 한 번의 최대 행 수 (2차 R2-12)'),
 ('import.preview_hours',     '24',   '일괄 등록 미리보기 보존 시간 (2차 R2-12)'),
 ('import.max_km',            '30',   '일괄 등록 시 지역 중심에서 장소까지 허용 거리 km (2차 R2-12)'),
 ('weather.cache_minutes',    '60',   '날씨 예보 캐시 시간 (2차 R2-8)'),
 ('weather.short_range_days', '3',    '시간 단위 단기예보를 쓰는 기간 일수 (2차 R2-8)'),
 ('dashboard.default_days',   '30',   '관리자 대시보드 기본 기간 (2차 R2-11)'),
 ('dashboard.top_places',     '10',   '관리자 대시보드 인기 장소 개수 (2차 R2-11)');
