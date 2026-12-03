import { describe, it, expect } from 'vitest';
import { toKmaGrid } from '../../src/lib/kma-grid.js';

/** 2차 T068 (R2-8 · FR-281): 기상청 격자 변환. 기상청 활용가이드의 지점 격자값과 비교한다. */
describe('toKmaGrid', () => {
  it.each([
    ['서울시청 부근', 37.5665, 126.978, 60, 127],
    ['부산 해운대구', 35.1631, 129.1636, 99, 75],
    ['제주시', 33.4996, 126.5312, 53, 38],
    ['원점(38N,126E)', 38.0, 126.0, 43, 136],
  ])('%s', (_n, lat, lng, nx, ny) => {
    expect(toKmaGrid(lat, lng)).toEqual({ nx, ny });
  });
});
