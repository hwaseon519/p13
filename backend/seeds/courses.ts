/** 코스 시나리오용 스케줄러: 영업시간·브레이크타임·휴무·예산·시간대·이동 시간을 지키는 3~5곳 일정을 만든다. */
import { fitVisit } from '../src/modules/courses/timeline.js';
import { haversineKm } from '../src/lib/geo.js';
import { dayOfWeek } from '../src/lib/time.js';
import { slotOf, type Slot } from '../src/modules/courses/catalog.js';
import { Rng } from './util.js';

export type Transport = 'walk' | 'car' | 'public_transit';

export interface PlaceRt {
  id: number;
  name: string;
  category: string;
  slot: Slot;
  regionCode: string;
  lat: number;
  lng: number;
  price: number;
  stay: number;
  openMin: number | null;
  closeMin: number | null;
  bsMin: number | null;
  beMin: number | null;
  io: 'indoor' | 'outdoor' | 'both';
  parking: boolean;
  booking: boolean;
  active: boolean;
  eventStart: string | null;
  eventEnd: string | null;
  closureDays: number[];
  tempClosed: Set<string>;
  quality: number;
  source: string;
}

export interface Req {
  date: string;
  timeFrom: number;
  timeTo: number;
  budgetType: 'total' | 'per_person';
  budgetAmount: number;
  party: number;
  transport: Transport;
  mood: string | null;
  ioPref: 'any' | 'indoor' | 'outdoor';
  prefs: Set<string>;
}

export interface PlanSpot {
  p: PlaceRt;
  stay: number;
  cost: number;
  arrive: number;
  start: number;
  depart: number;
}
export interface PlanLeg {
  transport: Transport;
  minutes: number;
  km: number;
}
export interface Plan {
  spots: PlanSpot[];
  legs: PlanLeg[];
  total: number;
  end: number;
}

export const budgetTotal = (q: Pick<Req, 'budgetType' | 'budgetAmount' | 'party'>) => (q.budgetType === 'per_person' ? q.budgetAmount * q.party : q.budgetAmount);

/** adapters/routing/estimate.ts와 같은 식 */
const SPEED: Record<Transport, number> = { walk: 4.5, public_transit: 20, car: 24 };
const OVER: Record<Transport, number> = { walk: 0, public_transit: 8, car: 4 };
export function route(a: PlaceRt, b: PlaceRt, mode: Transport): PlanLeg {
  const km = haversineKm(a, b) * 1.3;
  let min = (km / SPEED[mode]) * 60 + OVER[mode];
  if (mode === 'public_transit' && km < 0.8) min = (km / SPEED.walk) * 60;
  if (mode === 'car' && !b.parking) min += 10;
  return { transport: mode, minutes: Math.max(1, Math.ceil(min)), km: Math.round(km * 10) / 10 };
}

export function isAvailable(p: PlaceRt, date: string): boolean {
  if (!p.active) return false;
  if (p.eventStart && date < p.eventStart) return false;
  if (p.eventEnd && date > p.eventEnd) return false;
  if (p.closureDays.includes(dayOfWeek(date))) return false;
  if (p.tempClosed.has(date)) return false;
  return true;
}

const mealOk = (start: number) => (start >= 660 && start <= 870) || (start >= 1020 && start <= 1230);

export function scoreOf(p: PlaceRt, q: Req): number {
  let s = 1 + Math.max(0, p.quality - 3);
  if (q.prefs.has(p.category)) s += 1.5;
  if (q.ioPref === 'indoor' && p.io === 'indoor') s += 0.6;
  if (q.ioPref === 'outdoor' && p.io !== 'indoor') s += 0.6;
  if (p.booking) s += 0.8;
  return s;
}

/** 장소 목록이 정해졌을 때 시간표를 계산한다. 위반이면 null. */
export function schedule(places: PlaceRt[], q: Req): Plan | null {
  const spots: PlanSpot[] = [];
  const legs: PlanLeg[] = [];
  let t = q.timeFrom;
  let total = 0;
  const cap = budgetTotal(q);
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (!isAvailable(p, q.date)) return null;
    let leg: PlanLeg | null = null;
    if (i > 0) {
      leg = route(places[i - 1], p, q.transport);
      if (q.transport === 'walk' && leg.km > 2.5) return null;
      if (leg.km > 7) return null;
      legs.push(leg);
    }
    const arrive = t + (leg?.minutes ?? 0);
    const start = fitVisit({ openMin: p.openMin, closeMin: p.closeMin, breakStartMin: p.bsMin, breakEndMin: p.beMin }, arrive, p.stay, 30);
    if (start == null) return null;
    const depart = start + p.stay;
    if (depart > q.timeTo) return null;
    if (p.slot === 'meal' && !mealOk(start)) return null;
    const cost = Math.round(p.price * q.party);
    total += cost;
    if (total > cap) return null;
    spots.push({ p, stay: p.stay, cost, arrive, start, depart });
    t = depart;
  }
  return { spots, legs, total, end: t };
}

const TEMPLATES: Slot[][] = [
  ['act', 'meal', 'cafe'],
  ['meal', 'act', 'cafe'],
  ['cafe', 'act', 'meal', 'act'],
  ['act', 'meal', 'cafe', 'act'],
  ['meal', 'cafe', 'act', 'meal'],
  ['act', 'meal', 'act', 'cafe'],
  ['act', 'act', 'meal', 'cafe', 'meal'],
  ['cafe', 'meal', 'act', 'cafe'],
];

export interface PlanOpts {
  outdoorAct?: boolean; // 비 시나리오: 야외 일정 포함
  minSpots?: number;
}

export function planCourse(r: Rng, pool: PlaceRt[], q: Req, opts: PlanOpts = {}): Plan | null {
  const minSpots = opts.minSpots ?? 3;
  for (let attempt = 0; attempt < 80; attempt++) {
    const tpl = r.pick(TEMPLATES.filter((t) => t.length >= minSpots));
    if (opts.outdoorAct && !tpl.includes('act')) continue;
    const chosen: PlaceRt[] = [];
    let ok = true;
    let outdoorDone = !opts.outdoorAct;
    for (const slot of tpl) {
      const base = pool.filter((p) => p.slot === slot && !chosen.includes(p) && isAvailable(p, q.date));
      const wantOutdoor = slot === 'act' && !outdoorDone;
      const cands = wantOutdoor ? base.filter((p) => p.io !== 'indoor') : base;
      const feasible: { p: PlaceRt; w: number }[] = [];
      for (const c of r.sample(cands, 40)) {
        const plan = schedule([...chosen, c], q);
        if (plan) feasible.push({ p: c, w: scoreOf(c, q) });
      }
      if (!feasible.length) {
        ok = false;
        break;
      }
      const pick = r.weighted(feasible, (f) => f.w * f.w).p;
      chosen.push(pick);
      if (wantOutdoor) outdoorDone = true;
    }
    if (!ok || !outdoorDone) continue;
    const plan = schedule(chosen, q);
    if (plan && plan.spots.length >= minSpots) return plan;
  }
  return null;
}

/** 일정 중 한 곳을 같은 슬롯의 다른 장소로 바꾼 새 일정. 조건을 지킬 수 없으면 null. */
export function replaceSpot(r: Rng, plan: Plan, idx: number, pool: PlaceRt[], q: Req, accept: (p: PlaceRt) => boolean = () => true): Plan | null {
  const cur = plan.spots.map((s) => s.p);
  const slot = cur[idx].slot;
  const cands = r.shuffle(pool.filter((p) => p.slot === slot && !cur.includes(p) && accept(p) && isAvailable(p, q.date)));
  for (const c of cands) {
    const next = [...cur];
    next[idx] = c;
    const sch = schedule(next, q);
    if (sch) return sch;
  }
  return null;
}

export { slotOf };
