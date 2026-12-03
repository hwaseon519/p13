import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { clearDraft, readDraft, useDraft, writeDraft } from '@/composables/useDraft';

describe('useDraft', () => {
  beforeEach(() => sessionStorage.clear());

  it('저장된 값이 없으면 기본값을 쓴다', () => {
    const { form, restored } = useDraft('t', () => ({ a: 1, b: 'x' }));
    expect(form.value).toEqual({ a: 1, b: 'x' });
    expect(restored).toBe(false);
  });

  it('변경을 sessionStorage에 보존하고 다시 열면 복구한다', async () => {
    const first = useDraft('t', () => ({ a: 1, list: [] as string[] }));
    first.form.value.a = 5;
    first.form.value.list.push('korean');
    await nextTick();
    expect(readDraft('t')).toEqual({ a: 5, list: ['korean'] });

    const second = useDraft('t', () => ({ a: 1, list: [] as string[], extra: true }));
    expect(second.restored).toBe(true);
    expect(second.form.value).toEqual({ a: 5, list: ['korean'], extra: true }); // 새 필드는 기본값 유지
  });

  it('clear하면 지운다', () => {
    writeDraft('t', { a: 1 });
    clearDraft('t');
    expect(readDraft('t')).toBeNull();
  });

  it('깨진 JSON은 무시하고 기본값을 쓴다', () => {
    sessionStorage.setItem('draft:t', '{oops');
    expect(useDraft('t', () => ({ a: 2 })).form.value).toEqual({ a: 2 });
  });
});
