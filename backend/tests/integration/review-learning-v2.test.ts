import { describe, it, expect, beforeAll } from 'vitest';
import { loginAs, makeRichRegion, makeRegion, makePlace, resetDb } from '../helpers.js';
import { grantConsent, makeCourseFixture, reviewBody, uniqueComment, weightOf } from '../helpers-a.js';
import { createCourse } from '../helpers-b.js';

/** 2차 US11 평가 반영 보이기 (R2-9 · FR-291~294 / RG-03, RG-18) */
const API = '/api/v1';
let region: string;
beforeAll(async () => {
  await resetDb();
  region = await makeRegion('RV2', '평가2구');
  await makeRichRegion('T01', 36);
});
const completed = (memberId: number, placeIds: number[]) => makeCourseFixture({ memberId, regionCode: region, placeIds, status: 'completed', completedDaysAgo: 1 });

describe('2차 US11', () => {
  it('동의 회원: 업종과 방향이 담긴 tasteChanges, 1차 가중치 규칙 그대로', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const pk = await makePlace({ regionCode: region, category: 'korean' });
    const pc = await makePlace({ regionCode: region, category: 'cafe' });
    const c = await completed(u.memberId, [pk, pc]);
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([pk, pc], [5, 1], () => uniqueComment()));
    expect(r.status).toBe(201);
    expect(r.body.learningConsent).toBe(true);
    const byCode = Object.fromEntries(r.body.tasteChanges.map((t: any) => [t.prefCode, t]));
    expect(byCode.korean).toMatchObject({ prefCategory: 'food', direction: 'up', label: '한식' });
    expect(byCode.korean.message).toContain('더 추천');
    expect(byCode.cafe).toMatchObject({ direction: 'down', label: '카페' });
    expect(await weightOf(u.memberId, 'korean')).toBe(1.4); // 1차: 1.0 + (5-3)×0.2
    expect(await weightOf(u.memberId, 'cafe')).toBe(0.6);
  });

  it('변화 없음(3점)이면 빈 배열', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const p = await makePlace({ regionCode: region, category: 'walk' });
    const c = await completed(u.memberId, [p]);
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([p], 3, () => uniqueComment()));
    expect(r.body.tasteChanges).toEqual([]);
    expect(r.body.learningConsent).toBe(true);
  });

  it('미동의 회원: learningConsent=false, 가중치 불변', async () => {
    const u = await loginAs('user');
    const p = await makePlace({ regionCode: region, category: 'japanese' });
    const c = await completed(u.memberId, [p]);
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([p], 5, () => uniqueComment()));
    expect(r.body).toMatchObject({ status: 'normal', learningConsent: false, tasteChanges: [] });
    expect(await weightOf(u.memberId, 'japanese')).toBeNull();
  });

  it('보류(G3) 평가는 변화를 보이지 않는다', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    for (const cat of ['chinese', 'western']) {
      const p = await makePlace({ regionCode: region, category: cat });
      const c = await completed(u.memberId, [p]);
      await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([p], 5, () => uniqueComment()));
    }
    const t = await makePlace({ regionCode: region, category: 'shopping' });
    const c = await completed(u.memberId, [t]);
    const r = await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([t], 5, () => uniqueComment()));
    expect(r.body.status).toBe('held');
    expect(r.body.tasteChanges).toEqual([]);
  });

  it('다음 코스 근거에 학습 반영 문장', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const p = await makePlace({ regionCode: region, category: 'cafe' });
    const c = await completed(u.memberId, [p]);
    await u.agent.post(`${API}/courses/${c.courseCode}/review`).send(reviewBody([p], 5, () => uniqueComment()));
    const next = await createCourse(u.agent, 'T01', { preferences: [] });
    const hasCafe = next.spots.some((s: any) => s.place?.category === 'cafe');
    if (hasCafe) expect(next.rationale.join(' ')).toContain('이전에 높게 평가한 카페');
    else expect(next.rationale.join(' ')).not.toContain('이전에 높게 평가한');
  });
});
