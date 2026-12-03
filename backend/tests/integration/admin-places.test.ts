import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { makeBusanHaeundae } from '../helpers-v2.js';

/** 2차 US3 관리자 장소 관리 (R2-12 · FR-321~327 / RG-19, RG-20) */
const API = '/api/v1';
const base = (over: Record<string, unknown> = {}) => ({
  name: '광안리 노을 카페', category: 'cafe', regionCode: 'busan-haeundae', address: '부산 해운대구 테스트로 1',
  lat: 35.17, lng: 129.17, avgPrice: 7000, openTime: '10:00', closeTime: '21:00', indoorOutdoor: 'indoor', ...over,
});
beforeAll(async () => {
  await resetDb();
  await makeBusanHaeundae(36);
  await makeRichRegion('T01', 36);
});

describe('2차 US3 관리자 장소', () => {
  it('일반 회원·제휴매장관리자는 403, 1차 계정관리 검색(배열)은 계속 동작', async () => {
    for (const role of ['user', 'store_admin'] as const) {
      const a = (await loginAs(role)).agent;
      expect((await a.post(`${API}/admin/places`).send(base())).status).toBe(403);
      expect((await a.get(`${API}/admin/places`).query({ page: 1 })).status).toBe(403);
    }
    const ad = (await loginAs('admin')).agent;
    const legacy = await ad.get(`${API}/admin/places`).query({ q: '해운대' });
    expect(Array.isArray(legacy.body)).toBe(true);
    expect(legacy.body[0]).toEqual({ placeId: expect.any(Number), name: expect.stringContaining('해운대'), regionName: expect.any(String) });
  });

  it('소속 없는 장소 등록, 중복 후보 409 → forceSeparate 또는 mergeInto', async () => {
    const ad = (await loginAs('admin')).agent;
    const r = await ad.post(`${API}/admin/places`).send(base());
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: '광안리 노을 카페', sourceType: 'admin', organizationName: null, active: true });
    const dup = await ad.post(`${API}/admin/places`).send(base({ name: '광안리  노을카페!' }));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_PLACE');
    expect(dup.body.existing.placeId).toBe(r.body.placeId);
    const sep = await ad.post(`${API}/admin/places`).send(base({ name: '광안리 노을카페', forceSeparate: true }));
    expect(sep.status).toBe(201);
    expect(sep.body.placeId).not.toBe(r.body.placeId);
    const merged = await ad.post(`${API}/admin/places`).send(base({ phone: '051-111-2222', mergeInto: r.body.placeId }));
    expect(merged.status).toBe(200);
    expect(merged.body.phone).toBe('051-111-2222');
  });

  it('값 오류는 1차 G4 형식(409, 항목별 사유), 필수 누락은 400', async () => {
    const ad = (await loginAs('admin')).agent;
    const g4 = await ad.post(`${API}/admin/places`).send(base({ name: '시간오류', openTime: '22:00', closeTime: '10:00', avgPrice: -1 }));
    expect(g4.status).toBe(409);
    expect(g4.body.gate).toBe('G4');
    expect(Object.keys(g4.body.fields)).toEqual(expect.arrayContaining(['closeTime', 'avgPrice']));
    const miss = await ad.post(`${API}/admin/places`).send({ name: '주소없음', category: 'cafe', regionCode: 'busan-haeundae', lat: 35.1, lng: 129.1, indoorOutdoor: 'indoor' });
    expect(miss.status).toBe(400);
    expect(miss.body.fields.address).toBeTruthy();
    expect((await ad.post(`${API}/admin/places`).send(base({ regionCode: 'busan' }))).status).toBe(400); // 시·도는 불가
  });

  it('PATCH: 사유 필수, 바로 적용·변경 이력(운영자 역할)·제휴매장 이력 API에도 보임', async () => {
    const admin = await loginAs('admin');
    const p = (await admin.agent.post(`${API}/admin/places`).send(base({ name: '이력 확인 장소', lat: 35.18 }))).body;
    expect((await admin.agent.patch(`${API}/admin/places/${p.placeId}`).send({ avgPrice: 90000 })).status).toBe(400);
    const r = await admin.agent.patch(`${API}/admin/places/${p.placeId}`).send({ avgPrice: 90000, closeTime: '22:00', changeReason: '현장 확인' });
    expect(r.status).toBe(200);
    expect(r.body.avgPrice).toBe(90000); // 가격 급변도 운영자는 검수 없이 적용
    expect(r.body.changedFields).toEqual(expect.arrayContaining(['avg_price', 'close_time']));
    const logs = await query(pool, `SELECT review_status, changed_by FROM place_change_log WHERE place_id = ? AND field_name = 'avg_price'`, [p.placeId]);
    expect(logs).toEqual([{ review_status: 'applied', changed_by: admin.memberId }]);
    const store = await loginAs('store_admin');
    await exec(pool, 'INSERT INTO place_manager (member_id, place_id) VALUES (?,?)', [store.memberId, p.placeId]);
    const hist = (await store.agent.get(`${API}/partner/places/${p.placeId}/change-logs`)).body;
    expect(hist.some((h: any) => h.fieldName === 'avg_price' && h.changedByRole === 'admin')).toBe(true);
  });

  it('비활성화: 새 코스·대안 후보에서 빠지고 지난 코스는 그대로, 영향 코스에 알림', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const target = c.spots.find((s: any) => s.place).place.placeId;
    const ad = (await loginAs('admin')).agent;
    expect((await ad.put(`${API}/admin/places/${target}/active`).send({ active: false })).status).toBe(400);
    const r = await ad.put(`${API}/admin/places/${target}/active`).send({ active: false, changeReason: '폐업 확인' });
    expect(r.status).toBe(200);
    expect(r.body.active).toBe(false);
    expect(r.body.notifiedCourses).toBeGreaterThanOrEqual(1);
    const again = (await u.agent.get(`${API}/courses/${c.courseCode}`)).body;
    const spot = again.spots.find((s: any) => s.place?.placeId === target);
    expect(spot.place.active).toBe(false);
    const other = c.spots.find((s: any) => s.place && s.place.placeId !== target);
    const alts = (await u.agent.get(`${API}/courses/${c.courseCode}/spots/${other.spotId}/alternatives`)).body.items;
    expect(alts.map((a: any) => a.placeId)).not.toContain(target);
    const c2 = await createCourse(u.agent, 'T01');
    expect(c2.spots.map((s: any) => s.place?.placeId)).not.toContain(target);
    await ad.put(`${API}/admin/places/${target}/active`).send({ active: true, changeReason: '재개업' });
  });

  it('휴무 관리: 정기·임시 휴무 저장과 이력, 지난 날짜는 G4', async () => {
    const ad = (await loginAs('admin')).agent;
    const p = (await ad.post(`${API}/admin/places`).send(base({ name: '휴무 테스트', lat: 35.19 }))).body;
    const r = await ad.put(`${API}/admin/places/${p.placeId}/closures`).send({ weeklyDays: [1, 2], tempDates: ['2099-01-01'], changeReason: '휴무 등록' });
    expect(r.status).toBe(200);
    expect(r.body.weeklyClosures).toEqual([1, 2]);
    expect(r.body.tempClosures).toEqual(['2099-01-01']);
    const bad = await ad.put(`${API}/admin/places/${p.placeId}/closures`).send({ tempDates: ['2000-01-01'], changeReason: 'x' });
    expect(bad.status).toBe(409);
    expect(bad.body.gate).toBe('G4');
  });

  it('목록: 지역·업종·이름·활성 필터와 페이지', async () => {
    const ad = (await loginAs('admin')).agent;
    const r = await ad.get(`${API}/admin/places`).query({ page: 1, region: 'busan-haeundae', category: 'cafe', active: 'true' });
    expect(r.status).toBe(200);
    expect(r.body.total).toBeGreaterThan(0);
    expect(r.body.items.every((x: any) => x.regionCode === 'busan-haeundae' && x.category === 'cafe' && x.active)).toBe(true);
    expect(r.body.items.length).toBeLessThanOrEqual(20);
  });
});
