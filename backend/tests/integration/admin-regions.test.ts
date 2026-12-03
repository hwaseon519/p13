import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { pool, query } from '../../src/db/pool.js';
import { app, loginAs, makePlace, resetDb, guestAgent, validCourseBody, waitCourse } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { makeBusanHaeundae, makeDistrict } from '../helpers-v2.js';

/** 2차 US10 추천 지역 관리 (R2-13 · FR-331~335 / RG-07, RG-08) */
const API = '/api/v1';
beforeAll(async () => {
  await resetDb();
  await makeBusanHaeundae(36);
});

describe('2차 US10', () => {
  it('운영자 외 403, 목록에 장소 수·업종별 수·기준 충족', async () => {
    expect((await (await loginAs('user')).agent.get(`${API}/admin/regions`)).status).toBe(403);
    expect((await (await loginAs('gov_admin')).agent.get(`${API}/admin/regions`)).status).toBe(403);
    const ad = (await loginAs('admin')).agent;
    const r = await ad.get(`${API}/admin/regions`);
    expect(r.status).toBe(200);
    const h = r.body.find((x: any) => x.regionCode === 'busan-haeundae');
    expect(h).toMatchObject({ level: 'district', isOpen: true, activePlaceCount: 36, meetsThreshold: true, parentCode: 'busan' });
    expect(Object.values(h.categoryCounts).reduce((a: number, b: any) => a + b, 0)).toBe(36);
    expect(r.body.filter((x: any) => x.level === 'province')).toHaveLength(17);
  });

  it('시·군·구 추가는 비공개, 미달 공개는 409 → 확인 후 성공, 기록 남김', async () => {
    const admin = await loginAs('admin');
    const created = await admin.agent.post(`${API}/admin/regions`).send({ regionCode: 'busan-suyeong', name: '부산광역시 수영구', shortName: '수영구', parentCode: 'busan', centerLat: 35.1455, centerLng: 129.1131 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ isOpen: false, activePlaceCount: 0, meetsThreshold: false });
    expect((await request(app).get(`${API}/regions`)).body.map((x: any) => x.regionCode)).not.toContain('busan-suyeong');
    expect((await admin.agent.post(`${API}/admin/regions`).send({ regionCode: 'busan-suyeong', name: 'x', shortName: 'x', parentCode: 'busan', centerLat: 35.1, centerLng: 129.1 })).status).toBe(409);
    expect((await admin.agent.post(`${API}/admin/regions`).send({ regionCode: 'busan-x', name: 'x', shortName: 'x', parentCode: 'busan-haeundae', centerLat: 35.1, centerLng: 129.1 })).status).toBe(400);
    const no = await admin.agent.put(`${API}/admin/regions/busan-suyeong/open`).send({ open: true });
    expect(no.status).toBe(409);
    expect(no.body.code).toBe('BELOW_THRESHOLD');
    const yes = await admin.agent.put(`${API}/admin/regions/busan-suyeong/open`).send({ open: true, confirmBelowThreshold: true });
    expect(yes.body.isOpen).toBe(true);
    expect((await request(app).get(`${API}/regions`)).body.map((x: any) => x.regionCode)).toContain('busan-suyeong');
    const logs = await query(pool, "SELECT field_name, changed_by FROM admin_audit_log WHERE entity_key = 'busan-suyeong' ORDER BY audit_id");
    expect(logs.map((l) => l.field_name)).toEqual(['created', 'is_open']);
    expect(logs[0].changed_by).toBe(admin.memberId);
  });

  it('비공개로 바꾸면 목록·생성에서 빠지지만 기존 코스는 조회된다', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'busan-haeundae');
    const ad = (await loginAs('admin')).agent;
    await ad.put(`${API}/admin/regions/busan-haeundae/open`).send({ open: false });
    expect((await request(app).get(`${API}/regions`)).body.map((x: any) => x.regionCode)).not.toContain('busan-haeundae');
    expect((await guestAgent().post(`${API}/courses`).send(validCourseBody('busan-haeundae'))).body.gate).toBe('G0');
    expect((await u.agent.get(`${API}/courses/${c.courseCode}`)).status).toBe(200);
    await ad.put(`${API}/admin/regions/busan-haeundae/open`).send({ open: true });
  });

  it('인근 지역은 양방향 저장되고 인근 포함 코스 후보에 쓰인다', async () => {
    await makeDistrict('busan-nam', '부산광역시 남구', 'busan', { lat: 35.1366, lng: 129.0843 });
    for (let i = 0; i < 3; i++) await makePlace({ regionCode: 'busan-nam', lat: 35.136 + i * 0.001, lng: 129.084 });
    const ad = (await loginAs('admin')).agent;
    const r = await ad.put(`${API}/admin/regions/busan-nam/adjacent`).send({ adjacentCodes: ['busan-haeundae', 'busan-nam'] });
    expect(r.body.adjacentCodes).toEqual(['busan-haeundae']);
    const back = (await ad.get(`${API}/admin/regions`)).body.find((x: any) => x.regionCode === 'busan-haeundae');
    expect(back.adjacentCodes).toContain('busan-nam');
    const a = await request(app).get(`${API}/regions/busan-nam/availability`).query({ includeNearby: 'true' });
    expect(a.body.passed).toBe(true); // 3 + 36 ≥ 30
    const g = guestAgent();
    const cr = await g.post(`${API}/courses`).send(validCourseBody('busan-nam', { includeNearby: true }));
    expect(cr.status).toBe(202);
    expect((await waitCourse(g, cr.body.courseCode)).status).toBe('active');
    const audit = await query(pool, "SELECT * FROM admin_audit_log WHERE entity_type = 'region_adjacent' AND entity_key = 'busan-nam'");
    expect(audit).toHaveLength(1);
    expect((await ad.put(`${API}/admin/regions/busan/adjacent`).send({ adjacentCodes: [] })).status).toBe(404);
  });
});
