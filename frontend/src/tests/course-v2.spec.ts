import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, RouterLinkStub } from '@vue/test-utils';
import CourseCard from '@/components/CourseCard.vue';
import BudgetBar from '@/components/BudgetBar.vue';
import MobileSummaryBar from '@/components/MobileSummaryBar.vue';
import PlacePhoto from '@/components/PlacePhoto.vue';
import WeatherSummary from '@/components/WeatherSummary.vue';
import BarChart from '@/components/charts/BarChart.vue';
import type { CourseSpot } from '@/api/types';
import { categoryImage } from '@/lib/place-image';
import { loadKakaoMaps, resetKakaoLoader } from '@/lib/kakao-map';

/** 2차 T029 (R2-3·R2-4·R2-5·R2-6·R2-8 / FR-231~234, FR-241, FR-251, FR-262, FR-283~284) */
const spot = (o: Partial<CourseSpot> = {}): CourseSpot => ({
  spotId: 11,
  spotType: 'place',
  visitOrder: 2,
  stayMinutes: 60,
  estimatedCost: 12000,
  reservationStatus: 'none',
  place: { placeId: 5, name: '해운대 카페', category: 'cafe', categoryLabel: '카페', indoorOutdoor: 'indoor', avgRating: 4.3, avgPrice: 6000, parkingAvailable: true },
  startTime: '11:10',
  endTime: '12:10',
  arriveTime: '11:00',
  waitMinutes: 10,
  cumulativeCost: 30000,
  remainingBudget: 20000,
  changeable: true,
  ...o,
});
const mk = (props: Record<string, unknown>) => mount(CourseCard, { props: props as any, global: { stubs: { RouterLink: RouterLinkStub } } });

describe('CourseCard 2차', () => {
  it('방문 시각·대기·누적·남은 예산·평균 가격·주차를 보인다', () => {
    const w = mk({ spot: spot(), courseCode: 'ABC' });
    expect(w.get('[data-testid="spot-time"]').text()).toContain('11:10 ~ 12:10');
    expect(w.get('[data-testid="spot-wait"]').text()).toContain('대기 10분');
    expect(w.get('[data-testid="spot-cumulative"]').text()).toContain('누적');
    expect(w.get('[data-testid="spot-cumulative"]').text()).toContain('남은 예산');
    expect(w.text()).toContain('주차 가능');
    expect(w.find('[data-testid="place-photo"] img').attributes('src')).toBe('/images/category/cafe.svg');
  });

  it('이전 코스면 "예상" 표시, 예산을 넘으면 초과 금액을 기호와 함께', () => {
    const w = mk({ spot: spot({ remainingBudget: -5000 }), timesEstimated: true });
    expect(w.get('.badge-est').text()).toBe('예상');
    expect(w.get('[data-testid="spot-over"]').text()).toContain('✕ 예산 초과');
  });

  it('바꿀 수 있으면 수정 화면 링크(?spot=), 못 바꾸면 버튼 비활성 + 사유', () => {
    const ok = mk({ spot: spot(), courseCode: 'ABC' });
    expect(ok.getComponent(RouterLinkStub).props('to')).toBe('/courses/ABC/modify?spot=11');
    const no = mk({ spot: spot({ changeable: false, changeBlockedReason: '이미 지난 장소예요' }), courseCode: 'ABC' });
    expect(no.get('button[data-testid="change-spot"]').attributes('disabled')).toBeDefined();
    expect(no.get('[data-testid="change-blocked"]').text()).toContain('이미 지난 장소예요');
  });

  it('courseCode가 없으면 1차처럼 바꾸기 버튼이 없다 (RG)', () => {
    expect(mk({ spot: spot() }).find('[data-testid="change-spot"]').exists()).toBe(false);
  });

  it('눈 예보면 "눈 소식"과 실내 대체 링크', () => {
    const w = mk({ spot: spot({ weatherWarning: true }), courseCode: 'ABC', precipType: 'snow' });
    expect(w.text()).toContain('눈 소식이 있어요');
    const links = w.findAllComponents(RouterLinkStub).map((l) => l.props('to'));
    expect(links).toContain('/courses/ABC/modify?spot=11&indoor=1');
  });
});

describe('예산 요약', () => {
  it('BudgetBar 1인 금액', () => {
    const w = mount(BudgetBar, { props: { total: 100000, spent: 60000, perPerson: { cost: 30000, remaining: 20000 } } });
    expect(w.get('[data-testid="budget-per-person"]').text()).toContain('1인');
    expect(w.text()).toContain('1인 30,000원');
  });
  it('BudgetBar perPerson 없으면 1차 그대로', () => {
    const w = mount(BudgetBar, { props: { total: 100000, spent: 60000 } });
    expect(w.find('[data-testid="budget-per-person"]').exists()).toBe(false);
  });
  it('MobileSummaryBar 초과 표시', () => {
    const w = mount(MobileSummaryBar, { props: { total: 50000, spent: 62000 } });
    expect(w.get('[data-testid="mobile-summary"]').text()).toContain('예산 초과');
    expect(w.text()).toContain('✕ 12,000원');
  });
});

describe('사진·날씨', () => {
  it('사진 실패 시 업종 기본 그림, 큰 사진은 출처·이용 유형 표시', async () => {
    const w = mount(PlacePhoto, { props: { name: 'A', category: 'korean', photo: { url: 'https://x/a.jpg', source: '한국관광공사', license: 'kogl-1' }, size: 'lg' } });
    expect(w.get('figcaption').text()).toContain('공공누리 제1유형');
    await w.get('img').trigger('error');
    expect(w.get('img').attributes('src')).toBe(categoryImage('korean'));
    expect(w.find('figcaption').exists()).toBe(false);
  });
  it('날씨 요약: 미반영 경고, 강수 메시지', () => {
    expect(mount(WeatherSummary, { props: { weatherApplied: false } }).text()).toContain('날씨를 반영하지 못했어요');
    const w = mount(WeatherSummary, { props: { weather: { applied: true, precipType: 'snow', precipFrom: '12:00', precipPart: 'pm', message: '오후에 눈 예보가 있어 실내 위주로 짰어요' } } });
    expect(w.text()).toContain('❄');
    expect(w.text()).toContain('오후에 눈 예보');
  });
});

describe('카카오맵 로더', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetKakaoLoader();
  });
  it('키가 없으면 바로 실패(대체 안내)', async () => {
    vi.stubEnv('VITE_KAKAO_MAP_KEY', '');
    await expect(loadKakaoMaps()).rejects.toThrow('NO_KEY');
  });
});

describe('BarChart', () => {
  it('표로 보기 전환', async () => {
    const w = mount(BarChart, { props: { title: '일별', data: [{ label: '12/01', value: 3 }, { label: '12/02', value: 5 }], unit: '건' } });
    expect(w.find('svg').attributes('aria-label')).toContain('12/02 5건');
    await w.get('button').trigger('click');
    expect(w.findAll('tbody tr')).toHaveLength(2);
  });
});
