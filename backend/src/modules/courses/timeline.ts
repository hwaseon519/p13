import type { Candidate } from '../../adapters/recommendation/types.js';

/**
 * 도착 시각에 장소를 이용할 수 있는 가장 이른 시작 시각을 돌려준다.
 * 영업 시작 전이면 기다리고, 브레이크타임에 걸리면 끝난 뒤 시작한다. 이용할 수 없으면 null.
 */
export function fitVisit(c: Pick<Candidate, 'openMin' | 'closeMin' | 'breakStartMin' | 'breakEndMin'>, arrive: number, stay: number, maxWait = 30): number | null {
  let start = arrive;
  if (c.openMin != null && start < c.openMin) start = c.openMin;
  if (c.breakStartMin != null && c.breakEndMin != null && start < c.breakEndMin && start + stay > c.breakStartMin) {
    start = c.breakEndMin;
  }
  if (start - arrive > maxWait) return null;
  if (c.closeMin != null && start + stay > c.closeMin) return null;
  if (c.breakStartMin != null && c.breakEndMin != null && start < c.breakEndMin && start + stay > c.breakStartMin) return null;
  return start;
}

export function isVisitValid(
  c: Pick<Candidate, 'openMin' | 'closeMin' | 'breakStartMin' | 'breakEndMin'>,
  start: number,
  stay: number,
): boolean {
  if (c.openMin != null && start < c.openMin) return false;
  if (c.closeMin != null && start + stay > c.closeMin) return false;
  if (c.breakStartMin != null && c.breakEndMin != null && start < c.breakEndMin && start + stay > c.breakStartMin) return false;
  return true;
}
