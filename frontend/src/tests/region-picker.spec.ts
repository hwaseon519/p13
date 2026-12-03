import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import RegionPicker from '@/components/RegionPicker.vue';
import type { Province, Region } from '@/api/types';

/** 2차 T020 (R2-2 · FR-222 / RG-24) */
const provinces: Province[] = [
  { regionCode: 'seoul', name: '서울특별시', shortName: '서울', openDistrictCount: 2 },
  { regionCode: 'busan', name: '부산광역시', shortName: '부산', openDistrictCount: 1 },
  { regionCode: 'jeju', name: '제주특별자치도', shortName: '제주', openDistrictCount: 0 },
];
const regions: Region[] = [
  { regionCode: 'seoul-mapo', name: '서울 마포구', parentCode: 'seoul', parentName: '서울특별시' },
  { regionCode: 'seoul-jongno', name: '서울 종로구', parentCode: 'seoul', parentName: '서울특별시' },
  { regionCode: 'busan-haeundae', name: '부산광역시 해운대구', parentCode: 'busan', parentName: '부산광역시' },
];
const mk = (modelValue = '') => mount(RegionPicker, { props: { modelValue, provinces, regions } });

describe('RegionPicker', () => {
  it('저장된 지역의 시·도를 복원하고 그 시·도의 공개 지역만 보인다', () => {
    const w = mk('busan-haeundae');
    expect((w.get('[data-testid="province"]').element as HTMLSelectElement).value).toBe('busan');
    const opts = w.get('[data-testid="district"]').findAll('option').map((o) => o.text());
    expect(opts).toEqual(['시·군·구를 선택하세요', '해운대구']);
  });

  it('시·도를 바꾸면 두 번째 선택을 비운다', async () => {
    const w = mk('busan-haeundae');
    await w.get('[data-testid="province"]').setValue('seoul');
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['']);
    expect(w.get('[data-testid="district"]').findAll('option')).toHaveLength(3);
  });

  it('공개 지역이 없는 시·도는 준비 중 안내와 blocked 이벤트', async () => {
    const w = mk();
    expect(w.get('[data-testid="province"]').text()).toContain('제주특별자치도 (준비 중)');
    await w.get('[data-testid="province"]').setValue('jeju');
    expect(w.get('[data-testid="not-ready"]').text()).toContain('아직 준비 중인 지역이에요');
    expect(w.emitted('blocked')!.at(-1)).toEqual([true]);
    expect((w.get('[data-testid="district"]').element as HTMLSelectElement).disabled).toBe(true);
  });

  it('기본 select라 키보드로 고를 수 있고 라벨이 연결된다', () => {
    const w = mk();
    for (const sel of w.findAll('select')) {
      const id = sel.attributes('id');
      expect(w.find(`label[for="${id}"]`).exists()).toBe(true);
    }
  });
});
