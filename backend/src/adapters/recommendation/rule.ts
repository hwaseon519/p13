import { fitVisit } from '../../modules/courses/timeline.js';
import { labelOf, MOOD_LABELS, type Slot } from '../../modules/courses/catalog.js';
import type { Candidate, EngineInput, EngineResult, EngineSpot, RecommendationEngine } from './types.js';

const LUNCH: [number, number] = [11 * 60, 14 * 60];
const DINNER: [number, number] = [17 * 60 + 30, 20 * 60 + 30];
const MAX_SPOTS = 7;

/** 시드 기반 의사 난수 (mulberry32). 같은 입력이면 같은 코스, 요청마다 변주 (FR-021). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inWin = (t: number, w: [number, number]) => t >= w[0] && t < w[1];

/**
 * R5 규칙 엔진: 후보 점수화 → 시간대를 채우는 탐욕 선택 → 거리 감점으로 이동 최소화.
 * 개발·자동 테스트 기본값이며 과금이 없다.
 */
export class RuleEngine implements RecommendationEngine {
  name = 'rule' as const;

  async recommend(input: EngineInput): Promise<EngineResult> {
    const rand = rng(input.seed);
    const { candidates, timeFrom, timeTo, budgetTotal, partySize } = input;
    if (!candidates.length) return { ok: false, kind: 'no_candidate', reason: '조건에 맞는 영업 중인 장소가 없습니다' };

    const used = new Set<number>();
    const chosen: { c: Candidate; stay: number; start: number; end: number }[] = [];
    let t = timeFrom;
    let prev = null as Candidate | null;
    let budgetLeft = budgetTotal;
    let lunchDone = !(timeFrom < LUNCH[1] && timeTo > LUNCH[0] + 60);
    let dinnerDone = !(timeFrom < DINNER[1] && timeTo > DINNER[0] + 60);
    let cafes = 0;
    let lastSlot: Slot | null = null;
    let budgetBlocked = 0;

    const minMeal = Math.min(...candidates.filter((c) => c.slot === 'meal').map((c) => c.avgPrice * partySize), Infinity);
    const mealReserve = (exclude: 'lunch' | 'dinner' | null) => {
      if (!Number.isFinite(minMeal)) return 0;
      let n = 0;
      if (!lunchDone && exclude !== 'lunch') n++;
      if (!dinnerDone && exclude !== 'dinner') n++;
      return n * minMeal;
    };

    while (chosen.length < MAX_SPOTS && t < timeTo - 30) {
      const order = this.slotOrder(t, lunchDone, dinnerDone, lastSlot, cafes);
      let best: { c: Candidate; score: number; start: number; stay: number } | null = null;

      for (const slot of order) {
        const mealKind = slot === 'meal' ? (inWin(t, LUNCH) && !lunchDone ? 'lunch' : 'dinner') : null;
        const reserve = mealReserve(mealKind);
        for (const c of candidates) {
          if (c.slot !== slot || used.has(c.placeId)) continue;
          if (prev && prev.category === c.category) continue;
          const cost = c.avgPrice * partySize;
          if (cost > budgetLeft - reserve) {
            budgetBlocked++;
            continue;
          }
          const travel: number = prev ? await input.travel(prev, c) : 0;
          const stay = c.stayMinutes;
          const start = fitVisit(c, t + travel, stay);
          if (start == null || start + stay > timeTo) continue;
          const score: number = this.score(input, c, travel, start, cost) + rand() * 0.25;
          if (!best || score > best.score) best = { c, score, start, stay };
        }
        if (best) break;
      }
      if (!best) break;

      used.add(best.c.placeId);
      chosen.push({ c: best.c, stay: best.stay, start: best.start, end: best.start + best.stay });
      budgetLeft -= best.c.avgPrice * partySize;
      if (best.c.slot === 'meal') {
        if (!lunchDone && best.start < LUNCH[1] + 30) lunchDone = true;
        else dinnerDone = true;
      }
      if (best.c.slot === 'cafe') cafes++;
      lastSlot = best.c.slot;
      prev = best.c;
      t = best.start + best.stay;
    }

    if (!chosen.length) {
      return budgetBlocked > 0
        ? { ok: false, kind: 'budget', reason: '입력한 예산으로 구성할 수 있는 코스가 없습니다' }
        : { ok: false, kind: 'no_candidate', reason: '선택한 시간대에 이용할 수 있는 장소가 없습니다' };
    }

    const spots: EngineSpot[] = chosen.map((x) => ({ placeId: x.c.placeId, stayMinutes: x.stay }));
    return { ok: true, spots, rationale: this.rationale(input, chosen.map((x) => x.c)) };
  }

  private slotOrder(t: number, lunchDone: boolean, dinnerDone: boolean, last: Slot | null, cafes: number): Slot[] {
    if (!lunchDone && inWin(t, LUNCH)) return ['meal', 'cafe', 'act'];
    if (!dinnerDone && inWin(t, DINNER)) return ['meal', 'act', 'cafe'];
    const canCafe = cafes < 2 && last !== 'cafe';
    if (last === 'meal') return canCafe ? ['cafe', 'act'] : ['act'];
    if (last === 'cafe') return ['act'];
    return canCafe ? ['act', 'cafe'] : ['act'];
  }

  private score(input: EngineInput, c: Candidate, travel: number, start: number, cost: number): number {
    const hasPrefs = Object.keys(input.prefs).length > 0;
    let s = hasPrefs ? (input.prefs[c.category] ?? 0.2) : 0.5;
    s += ((c.rating ?? 4.0) - 3.8) * 0.6;
    if (input.mood && c.moodTags.includes(input.mood)) s += 0.4;
    if (input.indoorOutdoorPref === 'indoor' && c.indoorOutdoor === 'outdoor') s -= 0.8;
    if (input.indoorOutdoorPref === 'outdoor' && c.indoorOutdoor === 'indoor') s -= 0.5;
    // BR-COURSE-03: 비 예보면 실외를 피한다. 사용자가 실외를 원하면 존중한다.
    if (input.rain && input.indoorOutdoorPref !== 'outdoor') {
      const raining = input.rainFromMinute == null || start + 30 >= input.rainFromMinute;
      if (raining && c.indoorOutdoor === 'outdoor') s -= 1.6;
      if (raining && c.indoorOutdoor === 'indoor') s += 0.3;
    }
    s -= (travel / 10) * 0.15;
    s -= (cost / Math.max(1, input.budgetTotal)) * 0.5;
    // FR-021: 최근에 추천한 장소와 인기 편중을 줄인다.
    if (input.recentPlaceIds.has(c.placeId)) s -= 0.6;
    if (c.reviewCount > 300) s -= 0.1;
    return s;
  }

  private rationale(input: EngineInput, picked: Candidate[]): string[] {
    const r: string[] = [];
    r.push(`후보 ${input.candidates.length}곳 중 ${picked.length}곳을 골랐어요`);
    const liked = picked.filter((c) => (input.prefs[c.category] ?? 0) >= 1).map((c) => labelOf(c.category));
    if (liked.length) r.push(`좋아하는 ${[...new Set(liked)].join('·')}을(를) 넣었어요`);
    if (input.rain) {
      const indoor = picked.filter((c) => c.indoorOutdoor !== 'outdoor').length;
      // 2차 R2-8 (FR-282): 눈·비와 눈도 비와 같은 실내 우선 규칙, 문구만 강수 형태에 맞춘다.
      const w = precipWord(input.precipType);
      r.push(
        input.indoorOutdoorPref === 'outdoor'
          ? `${w} 예보가 있지만 실외를 원하셔서 그대로 넣었어요. ${input.precipType === 'snow' ? '미끄럼에 주의하세요' : '우산을 챙기세요'}`
          : `${w} 예보라 실내 장소를 우선했어요 (${indoor}/${picked.length}곳 실내)`,
      );
    }
    if (input.mood && MOOD_LABELS[input.mood]) r.push(`${MOOD_LABELS[input.mood]} 분위기의 장소에 점수를 더 줬어요`);
    r.push('이동이 짧은 순서로 동선을 짰어요');
    return r;
  }
}

/** 2차 R2-8: 강수 형태 → 문구 */
export const precipWord = (t?: string) => (t === 'snow' ? '눈' : t === 'mixed' ? '비 또는 눈' : '비');
