import { pool, query, type Db } from '../../db/pool.js';
import { getNumberSetting } from '../../db/settings.js';
import { haversineKm } from '../../lib/geo.js';

/** FR-076: 공백·대소문자·특수문자를 뺀 명칭 */
export const normalizeName = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * 같은 지역에서 정규화한 명칭이 같고 좌표 거리가 `place.duplicate_meters` 이내인 활성 장소의 id.
 * 거리 기준은 운영 중 조정할 수 있어 app_setting에서 읽는다.
 */
export async function findDuplicates(args: { regionCode: string; name: string; lat: number; lng: number }, db: Db = pool): Promise<number[]> {
  const meters = await getNumberSetting('place.duplicate_meters');
  const dLat = (meters / 111_320) * 1.5 + 1e-6;
  const dLng = dLat / Math.max(0.2, Math.cos((args.lat * Math.PI) / 180));
  const rows = await query<{ place_id: number; name: string; latitude: number; longitude: number }>(
    db,
    `SELECT place_id, name, latitude, longitude FROM place
      WHERE region_code = ? AND is_active = TRUE AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?`,
    [args.regionCode, args.lat - dLat, args.lat + dLat, args.lng - dLng, args.lng + dLng],
  );
  const want = normalizeName(args.name);
  return rows
    .filter((r) => normalizeName(r.name) === want && haversineKm({ lat: args.lat, lng: args.lng }, { lat: Number(r.latitude), lng: Number(r.longitude) }) * 1000 <= meters)
    .map((r) => r.place_id);
}
