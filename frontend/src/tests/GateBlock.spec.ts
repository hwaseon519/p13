import { beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import GateBlock from '@/components/GateBlock.vue';
import type { GateInfo } from '@/api/types';

const info = (over: Partial<GateInfo> = {}): GateInfo => ({
  gate: 'G0',
  reason: '장소가 부족합니다',
  releaseActor: 'user',
  nextActions: ['인근 지역 포함', '다른 지역 선택'],
  ...over,
});
const slots = { release: '<button data-testid="release">해제</button>', actions: '<a data-testid="nav">돌아가기</a>' };
const mountGate = (i: GateInfo, currentActor?: 'user' | 'store_admin' | 'admin' | null) =>
  mount(GateBlock, { props: { info: i, currentActor }, slots, global: { plugins: [createPinia()] } });

describe('GateBlock', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('role=alert이고 사유·해제 주체·다음 행동을 함께 보여 준다', () => {
    const w = mountGate(info(), 'user');
    const root = w.find('section');
    expect(root.attributes('role')).toBe('alert');
    expect(w.get('[data-testid=gate-reason]').text()).toBe('장소가 부족합니다');
    expect(w.get('[data-testid=gate-actor]').text()).toContain('사용자');
    expect(w.text()).toContain('인근 지역 포함');
  });

  it('해제 주체가 현재 사용자면 해제 버튼을 렌더링한다', () => {
    const w = mountGate(info({ releaseActor: 'user' }), 'user');
    expect(w.find('[data-testid=release]').exists()).toBe(true);
  });

  it('해제 주체가 현재 사용자가 아니면 해제 버튼을 렌더링하지 않는다(FR-092)', () => {
    const w = mountGate(info({ gate: 'G3', releaseActor: 'admin' }), 'user');
    expect(w.find('[data-testid=release]').exists()).toBe(false);
    expect(w.get('[data-testid=gate-actor]').text()).toContain('운영자');
    expect(w.find('[data-testid=nav]').exists()).toBe(true); // 이동용 액션은 남는다
  });

  it('지자체담당자는 어떤 게이트도 직접 해제할 수 없다', () => {
    expect(mountGate(info(), null).find('[data-testid=release]').exists()).toBe(false);
  });

  it('G2는 매장 전화 링크를 보여 준다', () => {
    const w = mountGate(info({ gate: 'G2', contactPhone: '02-123-4567' }), 'user');
    expect(w.find('a[href="tel:02-123-4567"]').exists()).toBe(true);
  });
});
