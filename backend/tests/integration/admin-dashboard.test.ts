import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb } from '../helpers.js';
import { makeCourseFixture } from '../helpers-a.js';
import { createCourse } from '../helpers-b.js';
import { todayKst, addDays } from '../../src/lib/time.js';

/** 2차 US12 관리자 대시보드 (R2-11 · FR-311~317) */
const API = '/api/v1';
let placeIds: number[] = [];
beforeAll(async () => {
  await resetDb();
  placeIds = await makeRichRegion('T01', 36);
});

describe('2차 US12', () => {
  it('운영자 외 403, 기간 오류 400', async () => {
    for (const role of ['user', 'store_admin', 'gov_admin'] as const) expect((await (await loginAs(role)).agent.get(`${API}/admin/dashboard`)).status).toBe(403);
    const ad = (await loginAs('admin')).agent;
    expect((await ad.get(`${API}/admin/dashboard`).query({ from: '2026-02-01', to: '2026-01-01' })).status).toBe(400);
    expect((await ad.get(`${API}/admin/dashboard`).query({ from: '2024-01-01', to: '2026-01-01' })).status).toBe(400);
  });

  it('카드·일별·지역별·인기 장소가 직접 집계와 일치, 개인정보 없음', async () => {
    const u = await loginAs('user');
    const c1 = await createCourse(u.agent, 'T01');
    await createCourse(u.agent, 'T01');
    const withdrawn = await loginAs('user');
    await exec(pool, "UPDATE member SET status = 'withdrawn' WHERE member_id = ?", [withdrawn.memberId]);
    // 정상 평가 1건, 보류 1건
    const f = await makeCourseFixture({ memberId: u.memberId, regionCode: 'T01', placeIds: placeIds.slice(0, 2), status: 'completed' });
    await exec(pool, "INSERT INTO course_review (course_id, member_id, satisfaction, route_satisfaction, budget_fit, revisit_intent, review_status) VALUES (?,?,4,3,4,TRUE,'normal')", [f.courseId, u.memberId]);
    const f2 = await makeCourseFixture({ memberId: u.memberId, regionCode: 'T01', placeIds: placeIds.slice(2, 3), status: 'completed' });
    await exec(pool, "INSERT INTO course_review (course_id, member_id, satisfaction, route_satisfaction, budget_fit, revisit_intent, review_status) VALUES (?,?,1,1,1,FALSE,'held')", [f2.courseId, u.memberId]);

    const ad = await loginAs('admin');
    const r = await ad.agent.get(`${API}/admin/dashboard`);
    expect(r.status).toBe(200);
    const today = todayKst();
    expect(r.body.period).toEqual({ from: addDays(today, -29), to: today });
    expect(r.body.dailyCourses).toHaveLength(30);
    const members = await one(pool, "SELECT COUNT(*) n FROM member WHERE status <> 'withdrawn'");
    expect(r.body.cards.totalMembers).toBe(Number(members!.n));
    expect(r.body.cards.newMembers).toBe(Number(members!.n));
    const courses = await one(pool, "SELECT COUNT(*) n FROM course WHERE version_no = 1 AND status NOT IN ('failed','generating')");
    expect(r.body.cards.courseCount).toBe(Number(courses!.n));
    expect(r.body.cards.avgSatisfaction).toBe(4);
    expect(r.body.cards.avgRouteSatisfaction).toBe(3);
    expect(r.body.dailyCourses.at(-1)).toEqual({ date: today, count: Number(courses!.n) });
    expect(r.body.regionCourses[0]).toMatchObject({ regionCode: 'T01', count: Number(courses!.n) });
    expect(r.body.topPlaces.length).toBeLessThanOrEqual(10);
    expect(r.body.topPlaces[0]).toMatchObject({ placeId: expect.any(Number), includedCount: expect.any(Number) });
    // 직접 집계(현재 버전의 장소, 기간 내 1버전 코스)와 순서·횟수가 같아야 한다. 동률이면 place_id 순.
    const direct = await query<{ place_id: number; n: number }>(
      pool,
      `SELECT s.place_id, COUNT(*) n FROM course c JOIN v_current_course cur ON cur.course_code = c.course_code
         JOIN course_spot s ON s.course_id = cur.course_id AND s.place_id IS NOT NULL
        WHERE c.version_no = 1 AND c.status NOT IN ('failed','generating')
        GROUP BY s.place_id ORDER BY n DESC, s.place_id LIMIT 10`,
    );
    expect(r.body.topPlaces.map((p: any) => [p.placeId, p.includedCount])).toEqual(direct.map((d) => [d.place_id, Number(d.n)]));
    // 새로 만든 코스의 장소가 실제로 집계에 들어간다
    const c1Place = c1.spots.find((s: any) => s.place)!.place.placeId;
    const c1Count = await one(pool, 'SELECT COUNT(*) n FROM course_spot s JOIN v_current_course cur ON cur.course_id = s.course_id WHERE s.place_id = ?', [c1Place]);
    expect(Number(c1Count!.n)).toBeGreaterThan(0);
    const listed = r.body.topPlaces.find((p: any) => p.placeId === c1Place);
    if (listed) expect(listed.includedCount).toBe(Number(c1Count!.n));
    else expect(Number(c1Count!.n)).toBeLessThanOrEqual(r.body.topPlaces.at(-1).includedCount);
    const body = JSON.stringify(r.body);
    expect(body).not.toContain('@test.local');
    expect(body).not.toContain('테스터');
    expect(r.body.empty).toBe(false);
  });

  it('데이터 없는 기간은 empty=true', async () => {
    const ad = (await loginAs('admin')).agent;
    const r = await ad.get(`${API}/admin/dashboard`).query({ from: '2020-01-01', to: '2020-01-07' });
    expect(r.body.empty).toBe(true);
    expect(r.body.dailyCourses).toHaveLength(7);
    expect(r.body.topPlaces).toEqual([]);
  });
});
