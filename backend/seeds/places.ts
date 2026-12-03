/** 장소 시드 생성: 지역별 수량·업종 분포·영업시간·좌표·소유자(제휴/지자체/운영 등록)를 정한다. */
import { CATEGORIES } from '../src/modules/courses/catalog.js';
import { ACCOUNTS, REGIONS, type RegionDef } from './base.js';
import { CAT, CAT_ORDER, FESTIVALS } from './pools.js';
import { Rng, addDays, dtFromMs, hhmmss, roundTo } from './util.js';

export type Source = 'partner' | 'government' | 'crawl' | 'seed';

export interface PlaceSeed {
  name: string;
  category: string;
  regionCode: string;
  hood: string;
  org: 'S1' | 'S2' | 'G1' | 'G2' | null;
  owner: string; // 계정 key (registered_by)
  manager: string | null; // place_manager 계정 key
  source: Source;
  address: string;
  lat: number;
  lng: number;
  avgPrice: number | null;
  open: string | null;
  close: string | null;
  breakStart: string | null;
  breakEnd: string | null;
  stay: number;
  indoorOutdoor: 'indoor' | 'outdoor' | 'both';
  parking: boolean;
  booking: boolean;
  phone: string | null;
  description: string;
  mood: string;
  eventStart: string | null;
  eventEnd: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  stale: boolean;
  closureDays: number[];
  quality: number;
}

const gauss = (r: Rng) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.7;

function scatter(r: Rng, reg: RegionDef) {
  const rad = reg.radiusKm * Math.sqrt(r.next());
  const ang = r.float(0, Math.PI * 2);
  const dLat = (rad * Math.sin(ang)) / 111.0;
  const dLng = (rad * Math.cos(ang)) / (111.0 * Math.cos((reg.lat * Math.PI) / 180));
  return { lat: Math.round((reg.lat + dLat) * 1e6) / 1e6, lng: Math.round((reg.lng + dLng) * 1e6) / 1e6 };
}

function phone(r: Rng) {
  return `02-${r.int(200, 9999)}-${String(r.int(0, 9999)).padStart(4, '0')}`;
}

export function generatePlaces(r: Rng, today: string, nowMs: number): PlaceSeed[] {
  const names = new Set<string>();
  const out: PlaceSeed[] = [];
  const dayMs = 86400_000;

  const uniqueName = (cat: string, hood: string): string => {
    const spec = CAT[cat];
    for (let i = 0; i < 200; i++) {
      const adj = r.pick(spec.adjs);
      const noun = r.pick(spec.nouns);
      const suf = spec.suffixes ? r.pick(spec.suffixes) : '';
      let n: string;
      if (spec.pattern === 'hood-adj-noun') n = `${hood} ${adj} ${noun}`;
      else if (spec.pattern === 'adj-noun-hood') n = `${adj} ${noun} ${hood}${suf || (cat === 'cafe' || cat === 'experience' ? '점' : '')}`;
      else n = `${hood} ${adj} ${noun}${suf}`;
      if (!names.has(n)) {
        names.add(n);
        return n;
      }
    }
    throw new Error(`이름 생성 실패: ${cat}`);
  };

  for (const reg of REGIONS) {
    const fests = FESTIVALS.filter((f) => f.region === reg.code);
    const regular = reg.places - fests.length;
    // 업종별 수량: 가중치 비례 + 나머지 배분
    const totalW = CAT_ORDER.reduce((a, c) => a + CAT[c].weight, 0);
    const raw = CAT_ORDER.map((c) => (regular * CAT[c].weight) / totalW);
    const counts = raw.map(Math.floor);
    let rest = regular - counts.reduce((a, b) => a + b, 0);
    const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f);
    for (const o of order) {
      if (rest <= 0) break;
      counts[o.i]++;
      rest--;
    }
    CAT_ORDER.forEach((cat, ci) => {
      for (let k = 0; k < counts[ci]; k++) out.push(makePlace(cat, reg));
    });
    for (const f of fests) out.push(makeFestival(f, reg));
  }

  function makePlace(cat: string, reg: RegionDef): PlaceSeed {
    const spec = CAT[cat];
    const hood = r.pick(reg.hoods);
    const { lat, lng } = scatter(r, reg);
    const alwaysOpen = r.chance(spec.alwaysOpenChance);
    const openMin = alwaysOpen ? null : roundTo(r.int(spec.open[0], spec.open[1]), 30);
    let closeMin: number | null = null;
    if (!alwaysOpen) {
      closeMin = roundTo(r.int(spec.close[0], spec.close[1]), 30);
      if (closeMin - (openMin as number) < 240) closeMin = (openMin as number) + 480;
      if (closeMin > 1380) closeMin = 1380;
    }
    let bs: number | null = null;
    let be: number | null = null;
    if (!alwaysOpen && r.chance(spec.breakChance)) {
      bs = r.pick([900, 930, 900]);
      be = bs + r.pick([60, 90, 120]);
      if (bs <= (openMin as number) + 150 || be >= (closeMin as number) - 150) {
        bs = null;
        be = null;
      }
    }
    let price: number | null;
    if (spec.price[1] === 0) price = 0;
    else if ((cat === 'sightseeing' && r.chance(0.5)) || (cat === 'shopping' && r.chance(0.6)) || (cat === 'exhibition' && r.chance(0.2))) price = 0;
    else price = roundTo(r.float(spec.price[0], spec.price[1]), cat === 'cafe' ? 500 : 1000);
    if (price !== 0 && price! < 1000 && spec.price[0] >= 1000) price = 1000;
    const stay = roundTo(r.int(spec.stay[0], spec.stay[1]), 5);
    const closure: number[] = [];
    for (const c of spec.closure) if (r.chance(c.chance)) closure.push(c.day);
    const updatedMs = nowMs - r.float(1, 25) * dayMs;
    const moodCodes = r.sample(spec.moods, r.int(1, Math.min(3, spec.moods.length)));
    return {
      name: uniqueName(cat, hood),
      category: cat,
      regionCode: reg.code,
      hood,
      org: null,
      owner: 'admin1',
      manager: null,
      source: 'seed',
      address: `${reg.name} ${r.pick(reg.streets)} ${r.int(1, 220)}`,
      lat,
      lng,
      avgPrice: price,
      open: openMin == null ? null : hhmmss(openMin),
      close: closeMin == null ? null : hhmmss(closeMin),
      breakStart: bs == null ? null : hhmmss(bs),
      breakEnd: be == null ? null : hhmmss(be),
      stay,
      indoorOutdoor: r.pick(spec.indoor),
      parking: r.chance(spec.parking),
      booking: r.chance(spec.booking),
      phone: cat === 'walk' && r.chance(0.7) ? null : r.chance(0.08) ? null : phone(r),
      description: r.pick(spec.desc).replace('{hood}', hood),
      mood: moodCodes.join(','),
      eventStart: null,
      eventEnd: null,
      isActive: true,
      createdAt: dtFromMs(updatedMs - r.float(30, 300) * dayMs),
      updatedAt: dtFromMs(updatedMs),
      stale: false,
      closureDays: closure,
      quality: Math.max(2.4, Math.min(4.8, 3.9 + gauss(r) * 0.5)),
    };
  }

  function makeFestival(f: (typeof FESTIVALS)[number], reg: RegionDef): PlaceSeed {
    names.add(f.name);
    const { lat, lng } = scatter(r, reg);
    const hood = r.pick(reg.hoods);
    return {
      name: f.name,
      category: 'festival',
      regionCode: reg.code,
      hood,
      org: f.owner === 'gov1' ? 'G1' : f.owner === 'gov2' ? 'G2' : null,
      owner: f.owner,
      manager: null,
      source: f.owner === 'admin1' ? 'seed' : 'government',
      address: `${reg.name} ${r.pick(reg.streets)} ${r.int(1, 120)}`,
      lat,
      lng,
      avgPrice: f.price,
      open: hhmmss(f.phase === 'ongoing' && f.region === 'seoul-jongno' ? 17 * 60 : 11 * 60),
      close: hhmmss(f.phase === 'ongoing' && f.region === 'seoul-jongno' ? 22 * 60 : 21 * 60),
      breakStart: null,
      breakEnd: null,
      stay: CATEGORIES.festival.defaultStay,
      indoorOutdoor: 'outdoor',
      parking: false,
      booking: false,
      phone: phone(r),
      description: f.desc,
      mood: f.mood,
      eventStart: addDays(today, f.startOffset),
      eventEnd: addDays(today, f.endOffset),
      isActive: f.isActive,
      createdAt: dtFromMs(nowMs - r.float(30, 60) * dayMs),
      updatedAt: dtFromMs(nowMs - r.float(1, 4) * dayMs),
      stale: false,
      closureDays: [],
      quality: 4.2,
    };
  }

  // ---------- 소유자 지정 ----------
  const regular = (p: PlaceSeed) => p.category !== 'festival' && p.source === 'seed';
  const storeCats = new Set(['korean', 'western', 'japanese', 'chinese', 'cafe', 'experience', 'shopping']);
  const orgOf = (key: string) => ACCOUNTS.find((a) => a.key === key)!.org!;
  const assignStore = (key: string, plan: [string, number][]) => {
    for (const [region, n] of plan) {
      const pool = r.shuffle(out.filter((p) => regular(p) && p.regionCode === region && storeCats.has(p.category)));
      for (const p of pool.slice(0, n)) {
        p.source = 'partner';
        p.org = orgOf(key);
        p.owner = key;
        p.manager = key;
        if (CAT[p.category].booking >= 0.3) p.booking = r.chance(0.85);
      }
    }
  };
  assignStore('store1', [['seoul-mapo', 6]]);
  assignStore('store2', [['seoul-mapo', 3], ['seoul-yongsan', 2]]);
  assignStore('store3', [['seoul-seongdong', 7]]);
  assignStore('store4', [['seoul-gangnam', 4]]);

  const govCats = new Set(['sightseeing', 'walk', 'exhibition', 'shopping']);
  const assignGov = (key: string, region: string, min: number) => {
    let n = out.filter((p) => p.owner === key).length;
    for (const p of r.shuffle(out.filter((x) => regular(x) && x.regionCode === region && govCats.has(x.category)))) {
      if (n >= min && ['sightseeing', 'walk', 'exhibition'].indexOf(p.category) < 0) continue;
      p.source = 'government';
      p.org = orgOf(key);
      p.owner = key;
      n++;
    }
  };
  assignGov('gov1', 'seoul-seongdong', 6);
  assignGov('gov2', 'seoul-jongno', 6);

  for (const p of out) {
    if (p.source === 'seed' && p.category !== 'festival' && r.chance(0.35)) {
      p.source = 'crawl';
      p.owner = 'admin2';
    }
  }

  // ---------- 비활성, 갱신 지연(신뢰도 경고), 예약 가능, 정기 휴무 보정 ----------
  const passing = new Set(REGIONS.filter((x) => x.places >= 30).map((x) => x.code));
  const plain = out.filter((p) => p.source === 'seed' || p.source === 'crawl');
  for (const p of r.shuffle(plain.filter((x) => passing.has(x.regionCode) && x.category !== 'festival')).slice(0, 4)) p.isActive = false;
  for (const p of r.shuffle(out.filter((x) => x.isActive && x.category !== 'festival' && x.source !== 'partner')).slice(0, 9)) {
    p.stale = true;
    const ms = nowMs - r.float(35, 120) * dayMs;
    p.updatedAt = dtFromMs(ms);
    p.createdAt = dtFromMs(ms - r.float(60, 300) * dayMs);
  }
  let bookable = out.filter((p) => p.booking).length;
  for (const p of r.shuffle(out.filter((x) => !x.booking && x.isActive && ['korean', 'western', 'japanese', 'experience', 'exhibition'].includes(x.category)))) {
    if (bookable >= 50) break;
    p.booking = true;
    bookable++;
  }
  let closures = out.filter((p) => p.closureDays.length).length;
  for (const p of r.shuffle(out.filter((x) => !x.closureDays.length && ['korean', 'japanese', 'chinese', 'western', 'cafe', 'shopping'].includes(x.category)))) {
    if (closures >= 38) break;
    p.closureDays = [r.pick([0, 1, 2, 3])];
    closures++;
  }
  // 종료된 행사 중 이용 가능한 기간 규칙 확인용 휴무는 두지 않는다
  return out;
}
