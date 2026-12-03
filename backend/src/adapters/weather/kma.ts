/**
 * 2차 R2-8 (FR-281, FR-285): 기상청 단기예보·중기예보 어댑터 (공공데이터포털).
 * - 방문일이 weather.short_range_days 안이면 단기예보(getVilageFcst)의 시간별 PTY로 첫 강수 시각을 구한다.
 * - 그 뒤 10일까지는 중기육상예보(getMidLandFcst)의 오전/오후 문구로 강수 형태만 판단한다.
 * - 키 없음·오류·한도 초과·범위 밖은 available=false로 돌려 코스 생성이 계속되게 한다(예외를 던지지 않는다).
 * - 키는 config에서만 받고 로그에 남기지 않는다.
 */
import { pool, one } from '../../db/pool.js';
import { getNumberSetting } from '../../db/settings.js';
import { addDays, todayKst } from '../../lib/time.js';
import { toKmaGrid } from '../../lib/kma-grid.js';
import type { Forecast, PrecipPart, PrecipType, WeatherProvider } from './types.js';
import { PRECIP_LABEL } from './types.js';

const BASE = 'https://apis.data.go.kr/1360000';
type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

/** 시·도 → 중기육상예보 구역 코드 (기상청 중기예보 구역) */
export const MID_LAND_REG: Record<string, string> = {
  seoul: '11B00000', incheon: '11B00000', gyeonggi: '11B00000',
  gangwon: '11D10000',
  daejeon: '11C20000', sejong: '11C20000', chungnam: '11C20000',
  chungbuk: '11C10000',
  gwangju: '11F20000', jeonnam: '11F20000',
  jeonbuk: '11F10000',
  daegu: '11H10000', gyeongbuk: '11H10000',
  busan: '11H20000', ulsan: '11H20000', gyeongnam: '11H20000',
  jeju: '11G00000',
};

/** PTY 코드 → 강수 형태 (0 없음, 1 비, 2 비/눈, 3 눈, 4 소나기) */
export function ptyToPrecip(code: number): PrecipType {
  if (code === 1 || code === 4) return 'rain';
  if (code === 2) return 'mixed';
  if (code === 3) return 'snow';
  return 'none';
}
/** 중기예보 하늘·강수 문구 → 강수 형태 ("흐리고 비", "구름많고 눈", "흐리고 비/눈", "소나기" …) */
export function midTextToPrecip(text: string | null | undefined): PrecipType {
  const t = String(text ?? '');
  const rain = /비|소나기/.test(t);
  const snow = /눈/.test(t);
  if (rain && snow) return 'mixed';
  if (snow) return 'snow';
  if (rain) return 'rain';
  return 'none';
}
export function mergePrecip(types: PrecipType[]): PrecipType {
  const set = new Set(types.filter((t) => t !== 'none'));
  if (!set.size) return 'none';
  if (set.has('mixed') || (set.has('rain') && set.has('snow'))) return 'mixed';
  return [...set][0];
}

/** 단기예보 발표 시각: 02·05·08·11·14·17·20·23시, 발표 10분 뒤부터 조회 가능 */
export function shortBase(now: Date): { baseDate: string; baseTime: string } {
  const k = new Date(now.getTime() + 9 * 3600_000 - 10 * 60_000);
  const h = k.getUTCHours();
  const slots = [2, 5, 8, 11, 14, 17, 20, 23];
  const slot = [...slots].reverse().find((s) => s <= h);
  if (slot == null) {
    const prev = new Date(k.getTime() - 86400_000);
    return { baseDate: prev.toISOString().slice(0, 10).replace(/-/g, ''), baseTime: '2300' };
  }
  return { baseDate: k.toISOString().slice(0, 10).replace(/-/g, ''), baseTime: `${String(slot).padStart(2, '0')}00` };
}
/** 중기예보 발표 시각: 06시·18시 */
export function midBase(now: Date): string {
  const k = new Date(now.getTime() + 9 * 3600_000 - 10 * 60_000);
  const h = k.getUTCHours();
  if (h >= 18) return `${k.toISOString().slice(0, 10).replace(/-/g, '')}1800`;
  if (h >= 6) return `${k.toISOString().slice(0, 10).replace(/-/g, '')}0600`;
  const prev = new Date(k.getTime() - 86400_000);
  return `${prev.toISOString().slice(0, 10).replace(/-/g, '')}1800`;
}

const unavailable = (summary: string): Forecast => ({ available: false, rain: false, rainFromMinute: null, summary, precipType: 'none' });
function result(type: PrecipType, from: number | null, part: PrecipPart | null): Forecast {
  if (type === 'none') return { available: true, rain: false, rainFromMinute: null, summary: '비·눈 예보 없음', precipType: 'none', part: null };
  const label = PRECIP_LABEL[type];
  return { available: true, rain: true, rainFromMinute: from, summary: `${label} 예보`, precipType: type, precipFromMinute: from, part };
}

interface RegionGeo { lat: number; lng: number; province: string }

export class KmaWeather implements WeatherProvider {
  name = 'kma';
  private cache = new Map<string, { at: number; data: any }>();
  constructor(
    private serviceKey: string,
    private opts: { fetchImpl?: FetchFn; now?: () => Date; geo?: (regionCode: string) => Promise<RegionGeo | null> } = {},
  ) {}

  private now() {
    return this.opts.now ? this.opts.now() : new Date();
  }

  async forecast(regionCode: string, date: string): Promise<Forecast> {
    if (!this.serviceKey) return unavailable('날씨 서비스 키가 없어요');
    try {
      const geo = await (this.opts.geo ?? regionGeo)(regionCode);
      if (!geo) return unavailable('지역 위치를 알 수 없어요');
      const today = todayKst();
      const shortDays = await getNumberSetting('weather.short_range_days').catch(() => 3);
      if (date < today || date > addDays(today, 10)) return unavailable('아직 예보가 없어요');
      if (date <= addDays(today, shortDays)) {
        const r = await this.short(geo, date);
        if (r) return r;
      }
      return (await this.mid(geo, date, today)) ?? unavailable('아직 예보가 없어요');
    } catch {
      // 오류·시간 초과·한도 초과: 날씨 반영 없이 진행 (FR-285)
      return unavailable('날씨 정보를 가져오지 못했어요');
    }
  }

  private async get(url: string, cacheKey: string): Promise<any> {
    const minutes = await getNumberSetting('weather.cache_minutes').catch(() => 60);
    const hit = this.cache.get(cacheKey);
    if (hit && Date.now() - hit.at < minutes * 60_000) return hit.data;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const f = this.opts.fetchImpl ?? (fetch as unknown as FetchFn);
      const res = await f(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`KMA HTTP ${res.status}`);
      const body = await res.json();
      const code = body?.response?.header?.resultCode;
      if (code !== '00') throw new Error(`KMA result ${code}`);
      const items = body?.response?.body?.items?.item ?? [];
      this.cache.set(cacheKey, { at: Date.now(), data: items });
      return items;
    } finally {
      clearTimeout(timer);
    }
  }

  private async short(geo: RegionGeo, date: string): Promise<Forecast | null> {
    const { nx, ny } = toKmaGrid(geo.lat, geo.lng);
    const { baseDate, baseTime } = shortBase(this.now());
    const q = new URLSearchParams({ pageNo: '1', numOfRows: '1000', dataType: 'JSON', base_date: baseDate, base_time: baseTime, nx: String(nx), ny: String(ny) });
    const url = `${BASE}/VilageFcstInfoService_2.0/getVilageFcst?serviceKey=${encodeURIComponent(this.serviceKey)}&${q}`;
    const items: any[] = await this.get(url, `short|${nx},${ny}|${baseDate}${baseTime}`);
    const ymd = date.replace(/-/g, '');
    const pty = items.filter((i) => i.category === 'PTY' && String(i.fcstDate) === ymd);
    if (!pty.length) return null; // 이 발표에 그날 자료가 없으면 중기예보로
    const wet = pty
      .map((i) => ({ minute: Number(String(i.fcstTime).slice(0, 2)) * 60, type: ptyToPrecip(Number(i.fcstValue)) }))
      .filter((x) => x.type !== 'none')
      .sort((a, b) => a.minute - b.minute);
    if (!wet.length) return result('none', null, null);
    const am = wet.some((x) => x.minute < 720);
    const pm = wet.some((x) => x.minute >= 720);
    return result(mergePrecip(wet.map((x) => x.type)), wet[0].minute, am && pm ? 'allday' : am ? 'am' : 'pm');
  }

  private async mid(geo: RegionGeo, date: string, today: string): Promise<Forecast | null> {
    const regId = MID_LAND_REG[geo.province] ?? MID_LAND_REG.seoul;
    const tmFc = midBase(this.now());
    const q = new URLSearchParams({ pageNo: '1', numOfRows: '10', dataType: 'JSON', regId, tmFc });
    const url = `${BASE}/MidFcstInfoService/getMidLandFcst?serviceKey=${encodeURIComponent(this.serviceKey)}&${q}`;
    const items: any[] = await this.get(url, `mid|${regId}|${tmFc}`);
    const it = items[0];
    if (!it) return null;
    const baseDay = `${tmFc.slice(0, 4)}-${tmFc.slice(4, 6)}-${tmFc.slice(6, 8)}`;
    let n = 0;
    while (n <= 11 && addDays(baseDay, n) !== date) n += 1;
    if (n > 10 || n < 3) return null;
    const amText = it[`wf${n}Am`] ?? it[`wf${n}`];
    const pmText = it[`wf${n}Pm`] ?? it[`wf${n}`];
    if (amText == null && pmText == null) return null;
    const am = midTextToPrecip(amText);
    const pm = midTextToPrecip(pmText);
    const type = mergePrecip([am, pm]);
    if (type === 'none') return result('none', null, null);
    const part: PrecipPart = am !== 'none' && pm !== 'none' ? 'allday' : am !== 'none' ? 'am' : 'pm';
    // 오전/오후만 알므로 오후면 12시부터, 그 밖은 하루 종일(0)로 본다
    return result(type, part === 'pm' ? 12 * 60 : 0, part);
  }
}

/** 지역 중심 좌표(없으면 활성 장소 평균)와 시·도 코드 */
async function regionGeo(regionCode: string): Promise<RegionGeo | null> {
  const r = await one(
    pool,
    `SELECT r.region_code, r.level, r.parent_code, r.center_lat, r.center_lng,
            (SELECT AVG(p.latitude) FROM place p WHERE p.region_code = r.region_code AND p.is_active = TRUE) AS plat,
            (SELECT AVG(p.longitude) FROM place p WHERE p.region_code = r.region_code AND p.is_active = TRUE) AS plng
       FROM region r WHERE r.region_code = ?`,
    [regionCode],
  );
  if (!r) return null;
  const lat = Number(r.center_lat ?? r.plat);
  const lng = Number(r.center_lng ?? r.plng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return null;
  const province = r.level === 'province' ? r.region_code : r.parent_code ?? String(r.region_code).split('-')[0];
  return { lat, lng, province };
}
