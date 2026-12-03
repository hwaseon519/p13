import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import CompareTable from '@/components/CompareTable.vue';
import StarRating from '@/components/StarRating.vue';
import type { Comparison, Course } from '@/api/types';

const mk = (names: string[], cost: number): Course => ({
  courseCode: 'C1', versionNo: 1, status: 'active', totalCost: cost,
  budget: { total: 50000, spent: cost, remaining: 50000 - cost, exceeded: cost > 50000 },
  spots: names.map((n, i) => ({ spotId: i + 1, spotType: 'place', visitOrder: i + 1, stayMinutes: 60, estimatedCost: 1, reservationStatus: 'none', place: { placeId: i + 1, name: n, category: 'x', indoorOutdoor: 'indoor' } })),
  legs: [],
});
const cmp = (over: Partial<Comparison> = {}): Comparison => ({
  before: mk(['A', 'B'], 30000),
  after: mk(['A', 'C'], 56000) as unknown as Comparison['after'],
  costDiff: 26000, travelDiff: 0, stayDiff: 0, overBudgetBy: 6000, reservationConflict: false, reservationWarnings: [],
  schedule: { before: [], after: [] },
  ...over,
});

describe('CompareTable', () => {
  it('장소·비용·초과액·예약 영향을 전후로 보여 준다', () => {
    const w = mount(CompareTable, { props: { comparison: cmp({ reservationConflict: true, reservationWarnings: ['B 예약이 취소됩니다'] }) } });
    const t = w.text();
    expect(t).toContain('변경 전');
    expect(t).toContain('변경 후');
    expect(t).toContain('30,000원');
    expect(t).toContain('56,000원');
    expect(t).toContain('▲ +26,000원');
    expect(w.get('[data-testid="over-budget"]').text()).toContain('6,000원');
    expect(w.get('[data-testid="reservation-impact"]').text()).toContain('B 예약이 취소됩니다');
    expect(w.findAll('.diff-hl').map((n) => n.text())).toEqual(['B', 'C']);
  });
  it('초과액과 예약 영향이 없으면 없다고 표시한다', () => {
    const w = mount(CompareTable, { props: { comparison: cmp({ overBudgetBy: 0, costDiff: 0 }) } });
    expect(w.find('[data-testid="over-budget"]').exists()).toBe(false);
    expect(w.get('[data-testid="reservation-impact"]').text()).toContain('영향을 받는 예약이 없어요');
  });
});

describe('StarRating', () => {
  it('라디오 그룹으로 화살표 키로 별점을 바꾼다', async () => {
    setActivePinia(createPinia());
    const w = mount(StarRating, { props: { modelValue: 3, label: '코스 만족도' }, attachTo: document.body });
    expect(w.get('[role="radiogroup"]').attributes('aria-label')).toBe('코스 만족도');
    const radios = w.findAll('[role="radio"]');
    expect(radios).toHaveLength(5);
    expect(radios[2].attributes('aria-checked')).toBe('true');
    expect(radios[2].attributes('tabindex')).toBe('0');
    expect(radios[0].attributes('tabindex')).toBe('-1');
    await radios[2].trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('update:modelValue')?.[0]).toEqual([4]);
    await radios[2].trigger('keydown', { key: 'Home' });
    expect(w.emitted('update:modelValue')?.[1]).toEqual([1]);
    w.unmount();
  });
});
