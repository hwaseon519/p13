/** 시드 생성기 공용 유틸: 고정 시드 난수와 KST 날짜·시각 문자열. */
import { addDays, todayKst, toHHMM } from '../src/lib/time.js';

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  /** mulberry32 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  float(a: number, b: number): number {
    return a + this.next() * (b - a);
  }
  int(a: number, b: number): number {
    return Math.floor(this.float(a, b + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  shuffle<T>(arr: readonly T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  /** 가중치 선택 */
  weighted<T>(items: readonly T[], w: (t: T) => number): T {
    const ws = items.map(w);
    const sum = ws.reduce((a, b) => a + b, 0);
    let r = this.next() * sum;
    for (let i = 0; i < items.length; i++) {
      r -= ws[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
  sample<T>(arr: readonly T[], n: number): T[] {
    return this.shuffle(arr).slice(0, n);
  }
}

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const hhmmss = (min: number) => `${toHHMM(min)}:00`;
/** KST 날짜(YYYY-MM-DD) + 분 → 'YYYY-MM-DD HH:MM:SS' */
export const dtAt = (date: string, minutes: number): string => {
  const m = Math.max(0, Math.min(1439, Math.round(minutes)));
  return `${date} ${pad2(Math.floor(m / 60))}:${pad2(m % 60)}:00`;
};
/** epoch ms → KST 'YYYY-MM-DD HH:MM:SS' */
export const dtFromMs = (ms: number): string => new Date(ms + 9 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
export const nowMs = () => Date.now();
export const roundTo = (n: number, unit: number) => Math.round(n / unit) * unit;
export { addDays, todayKst, toHHMM };
