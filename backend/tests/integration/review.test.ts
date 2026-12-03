import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeRegion, makePlace } from '../helpers.js';
import { gateEventsOf, grantConsent, makeCourseFixture, placeRating, reviewBody, uniqueComment, weightOf } from '../helpers-a.js';
import { pool, one } from '../../src/db/pool.js';

let region: string;
let pKorean: number;
let pKorean2: number;
let pCafe: number;
let pWalk: number;
beforeAll(async () => {
  region = await makeRegion('RV1', '평가구');
  pKorean = await makePlace({ regionCode: region, category: 'korean' });
  pKorean2 = await makePlace({ regionCode: region, category: 'korean' });
  pCafe = await makePlace({ regionCode: region, category: 'cafe' });
  pWalk = await makePlace({ regionCode: region, category: 'walk' });
});

const completed = (memberId: number, placeIds: number[], over: Record<string, unknown> = {}) =>
  makeCourseFixture({ memberId, regionCode: region, placeIds, status: 'completed', completedDaysAgo: 1, ...over });

describe('US4 평가 제출 조건', () => {
  it('비회원 401, 매장관리자 403, 소유자가 아니면 404 (FR-002, FR-004)', async () => {
    const u = await loginAs('user');
    const c = await completed(u.memberId, [pKorean]);
    const url = `/api/v1/courses/${c.courseCode}/review`;
    expect((await request(app).get(url)).status).toBe(401);
    expect((await request(app).post(url).send(reviewBody([pKorean], 4))).status).toBe(401);
    expect((await (await loginAs('store_admin')).agent.post(url).send(reviewBody([pKorean], 4))).status).toBe(403);
    const stranger = await loginAs('user');
    expect((await stranger.agent.get(url)).status).toBe(404);
    expect((await stranger.agent.post(url).send(reviewBody([pKorean], 4))).status).toBe(404);
  });

  it('완료 전 코스는 409, 기한(30일)이 지나면 409 (FR-062)', async () => {
    const u = await loginAs('user');
    const inUse = await makeCourseFixture({ memberId: u.memberId, regionCode: region, placeIds: [pKorean], status: 'in_use' });
    const r1 = await u.agent.post(`/api/v1/courses/${inUse.courseCode}/review`).send(reviewBody([pKorean], 4, () => uniqueComment()));
    expect(r1.status).toBe(409);
    expect(r1.body.code).toBe('COURSE_NOT_COMPLETED');
    expect((await u.agent.get(`/api/v1/courses/${inUse.courseCode}/review`)).status).toBe(409);

    const old = await completed(u.memberId, [pKorean], { completedDaysAgo: 31 });
    const r2 = await u.agent.post(`/api/v1/courses/${old.courseCode}/review`).send(reviewBody([pKorean], 4, () => uniqueComment()));
    expect(r2.status).toBe(409);
    expect(r2.body.code).toBe('REVIEW_WINDOW_CLOSED');
    expect((await u.agent.get(`/api/v1/courses/${old.courseCode}/review`)).status).toBe(409);

    const edge = await completed(u.memberId, [pKorean], { completedDaysAgo: 29 });
    expect((await u.agent.post(`/api/v1/courses/${edge.courseCode}/review`).send(reviewBody([pKorean], 4, () => uniqueComment()))).status).toBe(201);
  });

  it('입력 검증: 별점 범위, 코스에 없는 장소, 중복 장소, 빈 목록', async () => {
    const u = await loginAs('user');
    const c = await completed(u.memberId, [pKorean, pCafe]);
    const url = `/api/v1/courses/${c.courseCode}/review`;
    expect((await u.agent.post(url).send(reviewBody([pKorean], 6))).status).toBe(400);
    expect((await u.agent.post(url).send(reviewBody([pKorean], 0))).status).toBe(400);
    expect((await u.agent.post(url).send(reviewBody([pKorean], 3, undefined, { budgetFit: 9 }))).status).toBe(400);
    expect((await u.agent.post(url).send({ ...reviewBody([pKorean], 3), spotReviews: [] })).status).toBe(400);
    expect((await u.agent.post(url).send(reviewBody([pWalk], 3))).status).toBe(400);
    expect((await u.agent.post(url).send(reviewBody([pKorean, pKorean], 3))).status).toBe(400);
  });

  it('GET: 방문 순서 장소 목록과 기한, 제출 후에는 결과 (FR-060)', async () => {
    const u = await loginAs('user');
    const c = await completed(u.memberId, [pCafe, pKorean]);
    const url = `/api/v1/courses/${c.courseCode}/review`;
    const form = await u.agent.get(url);
    expect(form.status).toBe(200);
    expect(form.body.spots.map((s: any) => s.place.placeId)).toEqual([pCafe, pKorean]);
    expect(form.body.result).toBeNull();
    expect(new Date(form.body.deadline).getTime()).toBeGreaterThan(Date.now());
    await u.agent.post(url).send(reviewBody([pCafe], 4, () => uniqueComment()));
    expect((await u.agent.get(url)).body.result).toMatchObject({ status: 'normal' });
  });
});

describe('US4 정상 평가의 반영', () => {
  it('일부 장소 제외 제출, v_place_rating·user_pref_weight 갱신, 중복 제출 409 (FR-061, FR-064)', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const c = await completed(u.memberId, [pCafe, pKorean, pWalk]);
    const before = await placeRating(pCafe);
    const res = await u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([pCafe, pKorean], [4, 2], () => uniqueComment()));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'normal', block: null });
    expect(Number((await one(pool, 'SELECT COUNT(*) n FROM spot_review WHERE course_id = ?', [c.courseId]))!.n)).toBe(2); // 산책은 제외
    expect(Number((await placeRating(pCafe))!.review_count)).toBe((before ? Number(before.review_count) : 0) + 1);
    expect(await placeRating(pWalk)).toBeUndefined();
    // 4점 → +0.2, 2점 → -0.2
    expect(await weightOf(u.memberId, 'cafe')).toBeCloseTo(1.2, 2);
    expect(await weightOf(u.memberId, 'korean')).toBeCloseTo(0.8, 2);
    expect(await weightOf(u.memberId, 'walk')).toBeNull();
    const dup = await u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([pCafe], 4, () => uniqueComment()));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('REVIEW_DUPLICATE');
  });

  it('취향 동의가 없으면 가중치를 저장하지 않는다 (FR-003)', async () => {
    const u = await loginAs('user');
    const c = await completed(u.memberId, [pCafe]);
    const res = await u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([pCafe], 4, () => uniqueComment()));
    expect(res.body.status).toBe('normal');
    expect(await weightOf(u.memberId, 'cafe')).toBeNull();
  });

  it('명시 선호와 실제 평가의 차이가 반복되면 실제 평가 기준으로 보정 (FR-065)', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const prefs = [{ category: 'food' as const, code: 'korean' }];
    const c1 = await completed(u.memberId, [pKorean], { prefCodes: prefs });
    const c2 = await completed(u.memberId, [pKorean2], { prefCodes: prefs });
    await u.agent.post(`/api/v1/courses/${c1.courseCode}/review`).send(reviewBody([pKorean], 2, () => uniqueComment()));
    expect(await weightOf(u.memberId, 'korean')).toBeCloseTo(0.8, 2); // 1회로는 아직 보정 전
    await u.agent.post(`/api/v1/courses/${c2.courseCode}/review`).send(reviewBody([pKorean2], 2, () => uniqueComment()));
    expect(await weightOf(u.memberId, 'korean')).toBeLessThanOrEqual(0.5);

    // 반대 방향: 선호하지 않았지만 높게 평가가 반복되면 올린다
    const c3 = await completed(u.memberId, [pCafe]);
    const c4 = await completed(u.memberId, [pCafe], {});
    await u.agent.post(`/api/v1/courses/${c3.courseCode}/review`).send(reviewBody([pCafe], 4, () => uniqueComment()));
    await u.agent.post(`/api/v1/courses/${c4.courseCode}/review`).send(reviewBody([pCafe], 4, () => uniqueComment()));
    expect(await weightOf(u.memberId, 'cafe')).toBeGreaterThanOrEqual(1.5);
  });
});

describe('US4 G3 보류 (시나리오 10)', () => {
  it('극단 별점을 반복 제출하면 보류, G3 기록, 평점·가중치 불변, 해제 수단 없음 (FR-063, FR-092)', async () => {
    const u = await loginAs('user');
    await grantConsent(u.memberId, 'preference');
    const target = await makePlace({ regionCode: region, category: 'japanese' });
    const submit = async (placeId: number, rating: number, comment = uniqueComment()) => {
      const c = await completed(u.memberId, [placeId]);
      return u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([placeId], rating, () => comment));
    };
    const p1 = await makePlace({ regionCode: region, category: 'chinese' });
    const p2 = await makePlace({ regionCode: region, category: 'western' });
    expect((await submit(p1, 5)).body.status).toBe('normal');
    expect((await submit(p2, 5)).body.status).toBe('normal');
    const weightBefore = await weightOf(u.memberId, 'japanese');

    const held = await submit(target, 5);
    expect(held.status).toBe(201);
    expect(held.body.status).toBe('held');
    expect(held.body.block).toMatchObject({ gate: 'G3', releaseActor: 'admin' });
    expect(held.body.block.reason).toContain('검수 중');
    expect(held.body.block.reason).not.toContain('극단'); // 사유는 운영자에게만
    expect(JSON.stringify(held.body)).not.toMatch(/resolve|release_button/);
    expect(await placeRating(target)).toBeUndefined();
    expect(await weightOf(u.memberId, 'japanese')).toBe(weightBefore);
    expect((await one(pool, `SELECT review_status s FROM spot_review WHERE place_id = ? AND member_id = ?`, [target, u.memberId]))!.s).toBe('held');
    expect((await one(pool, `SELECT review_status s FROM course_review WHERE member_id = ? ORDER BY course_review_id DESC LIMIT 1`, [u.memberId]))!.s).toBe('held');

    const ev = await gateEventsOf(u.memberId, 'G3');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ status: 'triggered', related_entity_type: 'course_review' });
    expect(ev[0].trigger_reason).toContain('극단 별점 반복');
  });

  it('전 장소 1점과 동일 문구는 사유가 모두 기록된다', async () => {
    const u = await loginAs('user');
    const other = await loginAs('user');
    const text = uniqueComment('같은문구');
    const c0 = await completed(other.memberId, [pWalk]);
    await other.agent.post(`/api/v1/courses/${c0.courseCode}/review`).send(reviewBody([pWalk], 3, () => text));
    const c = await completed(u.memberId, [pKorean, pCafe]);
    const r = await u.agent.post(`/api/v1/courses/${c.courseCode}/review`).send(reviewBody([pKorean, pCafe], 1, () => text));
    expect(r.body.status).toBe('held');
    const ev = await gateEventsOf(u.memberId, 'G3');
    expect(ev[0].trigger_reason).toContain('전 장소 1점');
    expect(ev[0].trigger_reason).toContain('동일 후기 문구');
    expect(ev[0].trigger_reason).toContain(' | ');
  });
});

