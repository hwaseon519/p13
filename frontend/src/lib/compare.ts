import type { Course, CompareCourse } from '@/api/types';
import { minutes, won } from './status';

export interface DeltaView {
  text: string;
  /** up: 늘어남(비용·시간은 부담), down: 줄어듦, flat: 같음. 색과 함께 기호로도 구분한다. */
  kind: 'up' | 'down' | 'flat';
  symbol: '▲' | '▼' | '＝';
}

export function delta(n: number, unit: 'won' | 'min'): DeltaView {
  if (!n) return { text: '변화 없음', kind: 'flat', symbol: '＝' };
  const abs = Math.abs(n);
  const body = unit === 'won' ? won(abs) : minutes(abs);
  return n > 0 ? { text: `+${body}`, kind: 'up', symbol: '▲' } : { text: `-${body}`, kind: 'down', symbol: '▼' };
}

type AnyCourse = Pick<Course | CompareCourse, 'legs'> & { spots: { stayMinutes: number; spotType: string; place?: { name: string } | null }[]; totalCost?: number; budget?: { spent: number } };

export interface CourseStats {
  names: string[];
  cost: number;
  stay: number;
  travel: number;
}

/** 비교 표에 쓰는 코스 요약(장소 이름 목록, 총 비용·체류·이동 시간). */
export function courseStats(c: AnyCourse): CourseStats {
  return {
    names: c.spots.map((s) => (s.spotType === 'free_time' ? '자유 시간' : (s.place?.name ?? '이름 없는 장소'))),
    cost: c.totalCost ?? c.budget?.spent ?? 0,
    stay: c.spots.reduce((a, s) => a + s.stayMinutes, 0),
    travel: c.legs.reduce((a, l) => a + l.travelMinutes, 0),
  };
}

/** 앞뒤 장소 목록에서 같은 위치에서 이름이 바뀐 칸의 번호(0부터). 길이가 다르면 넘치는 칸도 바뀐 것으로 본다. */
export function changedPositions(before: string[], after: string[]): { before: number[]; after: number[] } {
  const b = new Set(before);
  const a = new Set(after);
  return { before: before.map((n, i) => (a.has(n) ? -1 : i)).filter((i) => i >= 0), after: after.map((n, i) => (b.has(n) ? -1 : i)).filter((i) => i >= 0) };
}
