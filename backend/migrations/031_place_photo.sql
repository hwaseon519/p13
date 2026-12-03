-- 031_place_photo.sql: 2차 R2-6, R2-12 (FR-261, FR-321, FR-328). data-model.md §2.2
-- 기존 source_type 값은 모두 새 허용 목록에 포함되고, 기존 행은 photo_url이 NULL이라 새 CHECK를 통과한다.
ALTER TABLE place
  ADD COLUMN IF NOT EXISTS photo_url     VARCHAR(500) NULL AFTER description,
  ADD COLUMN IF NOT EXISTS photo_source  VARCHAR(200) NULL AFTER photo_url,
  ADD COLUMN IF NOT EXISTS photo_license VARCHAR(20)  NULL AFTER photo_source;
ALTER TABLE place DROP CONSTRAINT IF EXISTS chk_place_source;
ALTER TABLE place ADD CONSTRAINT chk_place_source
  CHECK (source_type IN ('partner', 'government', 'crawl', 'seed', 'admin', 'tourapi'));
ALTER TABLE place DROP CONSTRAINT IF EXISTS chk_place_photo;
ALTER TABLE place ADD CONSTRAINT chk_place_photo
  CHECK (photo_url IS NULL OR (photo_source IS NOT NULL AND photo_license IS NOT NULL));
