/**
 * 2차 T108 (R2-2 · FR-223 / R2-6 · FR-261 / R2-12 · FR-328)
 * 한국관광공사 국문 관광정보(KorService2 locationBasedList2)에서 지역 중심 반경 안의
 * 관광지·문화시설·축제·레포츠(체험)·쇼핑·음식점을 받아 일괄 등록 CSV로 저장한다.
 *
 *   npm run prepare:tourapi -- --region busan-haeundae --lat 35.1631 --lng 129.1636 [--radius 5000] [--rows 100]
 *
 * - 키는 환경 변수 TOURAPI_KEY(.env)에서만 읽는다. 화면·파일에 키를 남기지 않는다.
 * - 사진은 공공누리 유형이 확인된 것(Type1 → kogl-1, Type3 → kogl-3)만 넣고, 그 밖에는 비운다.
 * - 결과는 backend/uploads/tourapi-<지역>-<날짜>.csv (커밋하지 않음). 운영자가 영업시간·가격을 보완한 뒤
 *   /admin/places/import 화면에서 올린다.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMPORT_COLUMNS } from '../src/modules/places/import.service.js';

const TYPES: { id: number; category: string; io: 'indoor' | 'outdoor' | 'both'; stay: number }[] = [
  { id: 12, category: 'sightseeing', io: 'outdoor', stay: 60 },
  { id: 14, category: 'exhibition', io: 'indoor', stay: 90 },
  { id: 15, category: 'festival', io: 'outdoor', stay: 90 },
  { id: 28, category: 'experience', io: 'both', stay: 90 },
  { id: 38, category: 'shopping', io: 'indoor', stay: 60 },
  { id: 39, category: 'korean', io: 'indoor', stay: 60 },
];
const LICENSE: Record<string, string> = { Type1: 'kogl-1', Type3: 'kogl-3' };

function arg(name: string, def?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
}
const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function fetchType(key: string, typeId: number, lat: number, lng: number, radius: number, rows: number) {
  const u = new URL('https://apis.data.go.kr/B551011/KorService2/locationBasedList2');
  u.searchParams.set('MobileOS', 'ETC');
  u.searchParams.set('MobileApp', 'harucourse');
  u.searchParams.set('_type', 'json');
  u.searchParams.set('mapX', String(lng));
  u.searchParams.set('mapY', String(lat));
  u.searchParams.set('radius', String(radius));
  u.searchParams.set('contentTypeId', String(typeId));
  u.searchParams.set('numOfRows', String(rows));
  u.searchParams.set('pageNo', '1');
  u.searchParams.set('arrange', 'Q'); // 대표 이미지가 있는 것 우선
  // serviceKey는 이미 인코딩된 키일 수 있어 그대로 붙인다
  const res = await fetch(`${u.toString()}&serviceKey=${key}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: any = await res.json().catch(() => null);
  const items = body?.response?.body?.items?.item;
  if (!items) return [];
  return Array.isArray(items) ? items : [items];
}

async function main() {
  const key = process.env.TOURAPI_KEY?.trim();
  if (!key) {
    console.error('TOURAPI_KEY가 설정되지 않았습니다 (.env)');
    process.exit(1);
  }
  const region = arg('region');
  const lat = Number(arg('lat'));
  const lng = Number(arg('lng'));
  const radius = Math.min(20000, Number(arg('radius', '5000')));
  const rows = Math.min(100, Number(arg('rows', '50')));
  if (!region || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    console.error('사용법: --region <지역코드> --lat <위도> --lng <경도> [--radius 5000] [--rows 50]');
    process.exit(1);
  }
  const lines = [IMPORT_COLUMNS.map(([, h]) => h).join(',')];
  const seen = new Set<string>();
  let count = 0;
  for (const t of TYPES) {
    let items: any[] = [];
    try {
      items = await fetchType(key, t.id, lat, lng, radius, rows);
    } catch (e) {
      console.warn(`유형 ${t.id} 조회 실패: ${(e as Error).message}`);
      continue;
    }
    for (const it of items) {
      const name = String(it.title ?? '').trim().slice(0, 100);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const lic = LICENSE[String(it.cpyrhtDivCd ?? '')];
      const photo = lic && typeof it.firstimage === 'string' && it.firstimage.startsWith('http') ? it.firstimage.replace(/^http:/, 'https:') : '';
      const row: Record<string, unknown> = {
        name,
        category: t.category,
        regionCode: region,
        address: [it.addr1, it.addr2].filter(Boolean).join(' ').slice(0, 200),
        lat: Number(it.mapy).toFixed(6),
        lng: Number(it.mapx).toFixed(6),
        avgPrice: '',
        openTime: '',
        closeTime: '',
        breakStart: '',
        breakEnd: '',
        avgStayMinutes: t.stay,
        indoorOutdoor: t.io,
        parkingAvailable: '',
        bookingAvailable: '',
        phone: String(it.tel ?? '').slice(0, 20),
        description: '',
        moodTags: '',
        photoUrl: photo,
        photoSource: photo ? '한국관광공사' : '',
        photoLicense: photo ? lic : '',
      };
      lines.push(IMPORT_COLUMNS.map(([k]) => csvCell(row[k])).join(','));
      count++;
    }
  }
  const dir = join(process.cwd(), 'uploads');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `tourapi-${region}-${new Date().toISOString().slice(0, 10)}.csv`);
  writeFileSync(file, `﻿${lines.join('\r\n')}\r\n`, 'utf8');
  console.log(`${count}곳을 ${file}에 저장했습니다. 영업시간·가격을 보완한 뒤 일괄 등록 화면에서 올려 주세요.`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
