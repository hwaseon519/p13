import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, guestAgent, makeRichRegion, waitCourse, validCourseBody } from '../helpers.js';
import { makeBusanHaeundae, makeSparseAndClosed } from '../helpers-v2.js';
import { pool, query } from '../../src/db/pool.js';
import { toMin } from '../../src/lib/time.js';

/** 2차 US1 전국 지역 (R2-2, FR-221~226) */
describe('2차 US1 전국 지역', () => {
  let busanIds: number[] = [];
  beforeAll(async () => {
    busanIds = await makeBusanHaeundae(36);
    await makeSparseAndClosed();
    await makeRichRegion('T01', 36); // 1차식 지역(parent 없음, 기본 district·공개)
  });

  it('GET /regions: 공개 district만, 1차 필드 유지 + parentName·shortName·level', async () => {
    const r = await request(app).get('/api/v1/regions');
    expect(r.status).toBe(200);
    const codes = r.body.map((x: any) => x.regionCode);
    expect(codes).toContain('busan-haeundae');
    expect(codes).toContain('busan-suyeong');
    expect(codes).toContain('T01'); // 1차 지역은 그대로 보인다 (RG-26)
    expect(codes).not.toContain('jeju-jeju'); // 비공개
    expect(codes).not.toContain('busan'); // 시·도
    const h = r.body.find((x: any) => x.regionCode === 'busan-haeundae');
    expect(h).toMatchObject({ name: '부산광역시 해운대구', parentCode: 'busan', parentName: '부산광역시', level: 'district', activePlaceCount: 36 });
    expect(typeof h.shortName).toBe('string');
    const f = await request(app).get('/api/v1/regions?parent=busan');
    expect(f.body.map((x: any) => x.regionCode).sort()).toEqual(['busan-haeundae', 'busan-suyeong']);
  });

  it('GET /regions/provinces: 17개 시·도와 공개 시·군·구 수', async () => {
    const r = await request(app).get('/api/v1/regions/provinces');
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(17);
    expect(r.body[0]).toMatchObject({ regionCode: 'seoul', name: '서울특별시' });
    expect(r.body.find((p: any) => p.regionCode === 'busan').openDistrictCount).toBe(2);
    expect(r.body.find((p: any) => p.regionCode === 'jeju').openDistrictCount).toBe(0); // 비공개만 있음 → 준비 중
  });

  it('시·도·비공개·없는 지역으로는 코스를 만들 수 없다 (G0 형식)', async () => {
    for (const code of ['busan', 'jeju-jeju', 'nowhere']) {
      const r = await guestAgent().post('/api/v1/courses').send(validCourseBody(code));
      expect(r.status).toBe(409);
      expect(r.body.gate).toBe('G0');
    }
    expect((await request(app).get('/api/v1/regions/jeju-jeju/availability')).status).toBe(404);
  });

  it('장소가 부족한 공개 지역은 1차와 같은 G0 차단', async () => {
    const a = await request(app).get('/api/v1/regions/busan-suyeong/availability');
    expect(a.status).toBe(200);
    expect(a.body.passed).toBe(false);
    expect(a.body.block.nextActions).toEqual(['include_nearby', 'change_region']);
    const r = await guestAgent().post('/api/v1/courses').send(validCourseBody('busan-suyeong'));
    expect(r.status).toBe(409);
    expect(r.body.gate).toBe('G0');
  });

  it('부산 해운대구 코스: 모든 장소가 그 지역, 예산·시간·영업시간 준수, 이동시간은 추정 표시', async () => {
    const g = guestAgent();
    const r = await g.post('/api/v1/courses').send(validCourseBody('busan-haeundae'));
    expect(r.status).toBe(202);
    const c = await waitCourse(g, r.body.courseCode);
    expect(c.status).toBe('active');
    expect(c.spots.length).toBeGreaterThanOrEqual(3);
    const placeIds = c.spots.filter((s: any) => s.place).map((s: any) => s.place.placeId ?? s.place.id);
    const rows = await query<{ region_code: string }>(pool, 'SELECT DISTINCT region_code FROM place WHERE place_id IN (?)', [placeIds]);
    expect(rows.map((x) => x.region_code)).toEqual(['busan-haeundae']);
    expect(placeIds.every((id: number) => busanIds.includes(id))).toBe(true);
    expect(c.budget.spent).toBeLessThanOrEqual(c.budget.total);
    for (const s of c.spots) if (s.place?.openTime) expect(toMin(s.place.openTime)! <= toMin('20:00')!).toBe(true);
    for (const l of c.legs) expect(l.isEstimated).toBe(true); // ROUTING_PROVIDER=estimate: 외부 교통 정보 없이도 생성 (FR-226)
  });
});
