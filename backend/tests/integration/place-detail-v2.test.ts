import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { makeBusanHaeundae } from '../helpers-v2.js';

/** 2차 US4 장소 정보 (R2-6 · FR-261~263) */
const API = '/api/v1';
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
  await makeBusanHaeundae(3);
});

describe('2차 US4', () => {
  it('코스 상세 place: 사진·전화·브레이크·정기 휴무·방문일 휴무·운영 여부', async () => {
    const u = await loginAs('user');
    const c = await createCourse(u.agent, 'T01');
    const pid = c.spots.find((s: any) => s.place).place.placeId;
    await exec(pool, "UPDATE place SET photo_url = 'https://example.org/a.jpg', photo_source = '한국관광공사', photo_license = 'kogl-1', break_start = '15:00', break_end = '16:00' WHERE place_id = ?", [pid]);
    await exec(pool, 'INSERT INTO place_weekly_closure (place_id, day_of_week) VALUES (?, ?)', [pid, (new Date(`${c.visitDate}T12:00:00+09:00`).getUTCDay() + 1) % 7]);
    const d = (await u.agent.get(`${API}/courses/${c.courseCode}`)).body;
    const p = d.spots.find((s: any) => s.place?.placeId === pid).place;
    expect(p.photo).toEqual({ url: 'https://example.org/a.jpg', source: '한국관광공사', license: 'kogl-1' });
    expect(p).toMatchObject({ breakStart: '15:00', breakEnd: '16:00', active: true, closedOnVisitDate: false, phone: expect.any(String) });
    expect(p.weeklyClosedDays).toHaveLength(1);
    const other = d.spots.find((s: any) => s.place && s.place.placeId !== pid).place;
    expect(other.photo).toBeNull();
  });

  it('관리자 입력: http 사진·출처 없는 사진·모르는 이용 유형은 거부', async () => {
    const ad = (await loginAs('admin')).agent;
    const b = { name: '사진검사', category: 'cafe', regionCode: 'busan-haeundae', address: '부산', lat: 35.17, lng: 129.17, indoorOutdoor: 'indoor' };
    const http = await ad.post(`${API}/admin/places`).send({ ...b, photoUrl: 'http://x.org/a.jpg', photoSource: 's', photoLicense: 'owner' });
    expect(http.status).toBe(409);
    expect(http.body.fields.photoUrl).toContain('https');
    const nosrc = await ad.post(`${API}/admin/places`).send({ ...b, photoUrl: 'https://x.org/a.jpg', photoLicense: 'owner' });
    expect(nosrc.body.fields.photoSource).toBeTruthy();
    const lic = await ad.post(`${API}/admin/places`).send({ ...b, photoUrl: 'https://x.org/a.jpg', photoSource: 's', photoLicense: 'free' });
    expect(lic.body.fields.photoLicense).toBeTruthy();
    const ok = await ad.post(`${API}/admin/places`).send({ ...b, photoUrl: 'https://x.org/a.jpg', photoSource: '매장 제공', photoLicense: 'owner' });
    expect(ok.status).toBe(201);
    expect(ok.body.photoUrl).toBe('https://x.org/a.jpg');
  });
});
