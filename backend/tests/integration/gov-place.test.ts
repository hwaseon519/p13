import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { pool, exec, query, one } from '../../src/db/pool.js';
import { app, loginAs, makePlace, makeRichRegion, resetDb, futureDate } from '../helpers.js';
import { createInUseCourse } from '../helpers-b.js';
import { loadCandidates } from '../../src/modules/courses/planner.js';
import { expireEvents } from '../../src/jobs/event-expiry.js';
import { findDuplicates, normalizeName } from '../../src/modules/places/duplicate.js';
import { clearSettingsCache } from '../../src/db/settings.js';

const API = '/api/v1';
let orgA = 0;
let orgB = 0;

const body = (over: Record<string, unknown> = {}) => ({
  name: '한강 봄꽃 축제',
  address: '서울시 테스트구 축제로 1',
  latitude: 37.5301,
  longitude: 127.0301,
  category: 'festival',
  indoorOutdoor: 'outdoor',
  description: '봄꽃 구경',
  openTime: '10:00',
  closeTime: '20:00',
  ...over,
});

beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
  orgA = (await exec(pool, "INSERT INTO organization (name, type, region_code) VALUES ('테스트구청','government','T01')")).insertId;
  orgB = (await exec(pool, "INSERT INTO organization (name, type, region_code) VALUES ('다른구청','government','T01')")).insertId;
});

describe('US7 지자체 관광 정보 등록', () => {
  it('필수 항목이 빠지면 400과 누락 필드, 권한이 없으면 403', async () => {
    const g = await loginAs('gov_admin', { organizationId: orgA });
    const r = await g.agent.post(`${API}/gov/places`).send({ description: '설명만' });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.fields).sort()).toEqual(['address', 'category', 'indoorOutdoor', 'latitude', 'longitude', 'name']);
    const bad = await g.agent.post(`${API}/gov/places`).send(body({ openTime: '20:00', closeTime: '10:00' }));
    expect(bad.status).toBe(400);
    expect(bad.body.fields.closeTime).toBeTruthy();
    expect((await g.agent.post(`${API}/gov/places`).send(body({ eventStart: '2030-04-10' }))).body.fields.eventEnd).toBeTruthy();
    expect((await g.agent.post(`${API}/gov/places`).send(body({ eventStart: '2030-04-10', eventEnd: '2030-04-01' }))).status).toBe(400);
    expect((await g.agent.post(`${API}/gov/places`).send(body({ category: 'nope' }))).status).toBe(400);
    const u = await loginAs('user');
    expect((await u.agent.post(`${API}/gov/places`).send(body())).status).toBe(403);
    const s = await loginAs('store_admin');
    expect((await s.agent.get(`${API}/gov/places`)).status).toBe(403);
    expect((await request(app).get(`${API}/gov/places`)).status).toBe(401);
    expect(await query(pool, `SELECT 1 FROM place WHERE source_type = 'government'`)).toHaveLength(0);
  });

  it('정상 등록은 source=government, 소속 기관 기록, 추천 후보에 포함, 광고 표시 없음', async () => {
    const g = await loginAs('gov_admin', { organizationId: orgA });
    const r = await g.agent.post(`${API}/gov/places`).send(body({ name: '구청 전망대', category: 'sightseeing', latitude: 37.58, longitude: 127.05, eventStart: futureDate(0), eventEnd: futureDate(10) }));
    expect(r.status).toBe(201);
    const row = await one(pool, 'SELECT * FROM place WHERE place_id = ?', [r.body.placeId]);
    expect(row).toMatchObject({ source_type: 'government', organization_id: orgA, registered_by: g.memberId, region_code: 'T01', is_active: 1 });
    const cands = await loadCandidates({ regionCodes: ['T01'], date: futureDate(3), timeFrom: 600, timeTo: 1200 });
    expect(cands.map((c) => c.placeId)).toContain(r.body.placeId);
    // 장소 응답과 코스 응답에 광고 필드가 없다 (FR-078)
    expect(Object.keys(r.body).filter((k) => /^(ads?|isAd|sponsored|advert\w*|promot\w*)$/i.test(k))).toEqual([]);
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const keys = JSON.stringify(c);
    expect(keys).not.toMatch(/"(ad|ads|isAd|sponsored|advertisement|promoted|promotion)"/i);
    expect(c.spots.every((s: any) => !('sourceType' in s.place) && !('source' in s.place))).toBe(true);
  });

  it('GET /gov/places는 소속 기관 등록분만 돌려준다', async () => {
    const a = await loginAs('gov_admin', { organizationId: orgA });
    const b = await loginAs('gov_admin', { organizationId: orgB });
    await b.agent.post(`${API}/gov/places`).send(body({ name: '다른구 공원', latitude: 37.61, longitude: 127.08 }));
    const la = (await a.agent.get(`${API}/gov/places`)).body;
    const lb = (await b.agent.get(`${API}/gov/places`)).body;
    expect(la.length).toBeGreaterThan(0);
    expect(la.every((p: any) => p.name !== '다른구 공원')).toBe(true);
    expect(lb.map((p: any) => p.name)).toEqual(['다른구 공원']);
    const none = await loginAs('gov_admin');
    expect((await none.agent.get(`${API}/gov/places`)).body).toEqual([]);
    expect((await none.agent.post(`${API}/gov/places`).send(body())).status).toBe(403);
  });

  it('중복(정규화 명칭 + 50m)은 409 DUPLICATE_PLACE, separate는 별도 등록, merge는 빈 항목만 채운다 (FR-076)', async () => {
    const g = await loginAs('gov_admin', { organizationId: orgA });
    const existing = await makePlace({ regionCode: 'T01', name: 'Blue Cafe!', category: 'cafe', lat: 37.7, lng: 127.1 });
    await exec(pool, 'UPDATE place SET description = NULL, phone = NULL WHERE place_id = ?', [existing]);
    const dupBody = body({ name: ' blue  cafe ', category: 'cafe', indoorOutdoor: 'indoor', latitude: 37.70020, longitude: 127.10020, description: '지자체 설명', openTime: '08:00', closeTime: '18:00' });
    const r = await g.agent.post(`${API}/gov/places`).send(dupBody);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('DUPLICATE_PLACE');
    expect(r.body.existing.placeId).toBe(existing);
    expect(r.body.nextActions).toEqual(['merge', 'separate']);
    expect(await query(pool, `SELECT 1 FROM place WHERE name LIKE '%blue%cafe%'`)).toHaveLength(1);

    // 50m 밖이면 중복이 아니다
    const far = await g.agent.post(`${API}/gov/places`).send({ ...dupBody, latitude: 37.7010, longitude: 127.1010 });
    expect(far.status).toBe(201);

    const merged = await g.agent.post(`${API}/gov/places`).send({ ...dupBody, duplicateResolution: 'merge', mergeTargetPlaceId: existing });
    expect(merged.status).toBe(200);
    expect(merged.body.placeId).toBe(existing);
    const row = await one(pool, 'SELECT description, open_time, close_time, organization_id FROM place WHERE place_id = ?', [existing]);
    expect(row!.description).toBe('지자체 설명');
    expect(String(row!.open_time)).toBe('09:00:00'); // 기존 영업시간은 덮어쓰지 않는다
    expect(row!.organization_id).toBeNull();
    const logs = await query(pool, 'SELECT field_name, changed_by FROM place_change_log WHERE place_id = ?', [existing]);
    expect(logs.map((l) => l.field_name)).toEqual(['description']);
    expect(logs[0].changed_by).toBe(g.memberId);

    const sep = await g.agent.post(`${API}/gov/places`).send({ ...dupBody, duplicateResolution: 'separate' });
    expect(sep.status).toBe(201);
    expect(sep.body.placeId).not.toBe(existing);
    // 병합 대상이 중복 목록에 없으면 400
    const wrong = await g.agent.post(`${API}/gov/places`).send({ ...dupBody, duplicateResolution: 'merge', mergeTargetPlaceId: 999999 });
    expect(wrong.status).toBe(400);
  });

  it('중복 거리 기준은 app_setting에서 조정한다', async () => {
    await makePlace({ regionCode: 'T01', name: '거리테스트', lat: 37.8, lng: 127.2 });
    const probe = { regionCode: 'T01', name: '거리 테스트', lat: 37.8008, lng: 127.2 }; // 약 89m
    expect(await findDuplicates(probe)).toHaveLength(0);
    await exec(pool, `UPDATE app_setting SET setting_value = '120' WHERE setting_key = 'place.duplicate_meters'`);
    clearSettingsCache();
    expect(await findDuplicates(probe)).toHaveLength(1);
    await exec(pool, `UPDATE app_setting SET setting_value = '50' WHERE setting_key = 'place.duplicate_meters'`);
    clearSettingsCache();
    expect(normalizeName('A-b c!가')).toBe('abc가');
  });

  it('행사 종료 작업: 종료일 다음 날 is_active=false, 활성 코스 알림, 후보 제외 (FR-077)', async () => {
    const u = await loginAs('user');
    const c = await createInUseCourse(u.agent, 'T01');
    const target = c.spots[0].place.placeId;
    const yesterday = futureDate(-1);
    // 종료일이 어제인 행사(오늘은 종료 다음 날)와 아직 진행 중인 행사
    await exec(pool, 'UPDATE place SET event_start = ?, event_end = ? WHERE place_id = ?', [futureDate(-5), yesterday, target]);
    const running = await makePlace({ regionCode: 'T01', eventStart: futureDate(-1), eventEnd: futureDate(0) });

    expect(await expireEvents()).toBeGreaterThanOrEqual(1);
    expect((await one(pool, 'SELECT is_active FROM place WHERE place_id = ?', [target]))!.is_active).toBe(0);
    expect((await one(pool, 'SELECT is_active FROM place WHERE place_id = ?', [running]))!.is_active).toBe(1);
    const notes = (await u.agent.get(`${API}/notifications`)).body;
    expect(notes.some((n: any) => n.type === 'store_change' && n.courseCode === c.courseCode && n.body.includes('영업 상태'))).toBe(true);
    const cands = await loadCandidates({ regionCodes: ['T01'], date: futureDate(3), timeFrom: 600, timeTo: 1200 });
    expect(cands.map((x) => x.placeId)).not.toContain(target);
    // 다시 실행해도 중복 처리하지 않는다
    expect(await expireEvents()).toBe(0);
  });
});
