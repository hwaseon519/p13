/**
 * 2차 공통 테스트 픽스처 (T018). 1차 helpers*.ts는 고치지 않는다.
 * 1차 resetDb()는 region을 포함한 업무 표를 비우므로 시·도 행도 여기서 다시 만든다.
 */
import { pool, exec } from '../src/db/pool.js';
import { loginAs, makePlace } from './helpers.js';

export const PROVINCES: [string, string][] = [
  ['seoul', '서울특별시'], ['busan', '부산광역시'], ['daegu', '대구광역시'], ['incheon', '인천광역시'],
  ['gwangju', '광주광역시'], ['daejeon', '대전광역시'], ['ulsan', '울산광역시'], ['sejong', '세종특별자치시'],
  ['gyeonggi', '경기도'], ['gangwon', '강원특별자치도'], ['chungbuk', '충청북도'], ['chungnam', '충청남도'],
  ['jeonbuk', '전북특별자치도'], ['jeonnam', '전라남도'], ['gyeongbuk', '경상북도'], ['gyeongnam', '경상남도'],
  ['jeju', '제주특별자치도'],
];

export async function makeProvinces() {
  for (const [i, [code, name]] of PROVINCES.entries()) {
    await exec(
      pool,
      `INSERT IGNORE INTO region (region_code, name, short_name, parent_code, level, is_open, sort_order) VALUES (?,?,?,NULL,'province',TRUE,?)`,
      [code, name, name.slice(0, 2), i + 1],
    );
  }
}

export async function makeDistrict(code: string, name: string, parent: string, o: { open?: boolean; lat?: number; lng?: number } = {}) {
  await exec(
    pool,
    `INSERT INTO region (region_code, name, short_name, parent_code, level, is_open, center_lat, center_lng)
     VALUES (?,?,?,?,'district',?,?,?) ON DUPLICATE KEY UPDATE is_open = VALUES(is_open)`,
    [code, name, name.split(' ').pop(), parent, o.open ?? true, o.lat ?? 35.1631, o.lng ?? 129.1636],
  );
  return code;
}

const CATS = ['korean', 'western', 'japanese', 'chinese', 'cafe', 'exhibition', 'sightseeing', 'shopping', 'walk', 'experience'];

/** 서울 밖 공개 지역(부산 해운대구)과 업종이 섞인 활성 장소 n곳 */
export async function makeBusanHaeundae(n = 36) {
  await makeProvinces();
  await makeDistrict('busan-haeundae', '부산광역시 해운대구', 'busan');
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const cat = CATS[i % CATS.length];
    const outdoor = ['walk', 'sightseeing'].includes(cat);
    ids.push(
      await makePlace({
        name: `해운대${i + 1}`,
        regionCode: 'busan-haeundae',
        category: cat,
        avgPrice: outdoor ? 0 : 8000 + (i % 5) * 3000,
        indoorOutdoor: outdoor ? 'outdoor' : 'indoor',
        lat: 35.16 + (i % 6) * 0.002,
        lng: 129.16 + Math.floor(i / 6) * 0.002,
      }),
    );
  }
  return ids;
}

/** 장소가 기준(30곳) 미만인 공개 지역과 비공개 지역 */
export async function makeSparseAndClosed() {
  await makeProvinces();
  await makeDistrict('busan-suyeong', '부산광역시 수영구', 'busan', { lat: 35.1455, lng: 129.1131 });
  for (let i = 0; i < 5; i++) await makePlace({ regionCode: 'busan-suyeong', lat: 35.145 + i * 0.001, lng: 129.113 });
  await makeDistrict('jeju-jeju', '제주특별자치도 제주시', 'jeju', { open: false, lat: 33.4996, lng: 126.5312 });
  return { sparse: 'busan-suyeong', closed: 'jeju-jeju' };
}

export async function makeOrg(type: 'store' | 'government', regionCode: string | null = null, name = '테스트 기관') {
  const r = await exec(pool, 'INSERT INTO organization (name, type, region_code) VALUES (?,?,?)', [name, type, regionCode]);
  return r.insertId;
}

export const adminLogin = () => loginAs('admin');
export const userLogin = () => loginAs('user');
export async function govLogin(regionCode: string) {
  const orgId = await makeOrg('government', regionCode, '테스트 구청');
  return { ...(await loginAs('gov_admin', { organizationId: orgId })), organizationId: orgId };
}
