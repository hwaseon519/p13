-- 003_settings.sql: 조정 가능한 기준값. 코드에 직접 쓰지 않는다 (SD_03 §1 임계값 원칙).
INSERT INTO app_setting (setting_key, setting_value, description) VALUES
 ('g0.min_places',        '30',    'G0 지역별 최소 활성 장소 수 (프로토타입 가정)'),
 ('price.flag_up',        '0.30',  '가격 급변 검수 기준: 인상률 초과 (FR-073)'),
 ('price.flag_down',      '-0.50', '가격 급변 검수 기준: 인하율 미만 (FR-073)'),
 ('review.window_days',   '30',    '이용 완료 후 평가 가능 기간 (FR-062)'),
 ('review.burst_count',   '3',     'G3 규칙1: 기간 내 극단 별점 제출 횟수 (FR-063)'),
 ('review.burst_hours',   '24',    'G3 규칙1: 집계 기간(시간) (FR-063)'),
 ('place.stale_days',     '30',    '장소 정보 신뢰도 경고 기준 (FR-079)'),
 ('place.duplicate_meters','50',   '중복 장소 판정 거리 (FR-076)'),
 ('commission.rate',      NULL,    '예약 중개 수수료율. 사업 협의 후 입력 (BR-BOOK-01)');
