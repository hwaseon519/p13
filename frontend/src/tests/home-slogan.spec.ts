import { describe, expect, it, vi } from 'vitest';
import { mount, RouterLinkStub } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

/** 2차 T088 (R2-1 · FR-211~213) */
vi.mock('@/api/endpoints', () => ({
  dashboardApi: { overview: vi.fn().mockResolvedValue({ regions: [] }) },
  regionApi: { list: vi.fn().mockResolvedValue([]), availability: vi.fn() },
}));

describe('홈 슬로건', () => {
  it('h1 슬로건과 보조 문구를 정확히 보인다', async () => {
    setActivePinia(createPinia());
    const HomeView = (await import('@/views/HomeView.vue')).default;
    const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub, MyPanel: true, StatCard: true, RegionBars: true, FeatureCard: true, FlowDiagram: true } } });
    expect(w.get('h1').text()).toBe('끝내주는 하루를 선사해줄게.');
    expect(w.get('[data-testid="slogan-lead"]').text()).toBe('당신의 취향과 지갑 사정까지 고려해, 예산 안에서 최고의 하루를 설계해 드립니다.');
    expect(w.findAll('h1')).toHaveLength(1);
  });
});
