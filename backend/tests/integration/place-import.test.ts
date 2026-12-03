import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, one, query } from '../../src/db/pool.js';
import { loginAs, resetDb } from '../helpers.js';
import { makeBusanHaeundae, makeDistrict, govLogin } from '../helpers-v2.js';
import { expireImportJobs } from '../../src/modules/places/import.service.js';

/** 2차 US3 일괄 등록 (R2-12 · FR-328, FR-329) */
const API = '/api/v1';
const HEAD = '장소명,업종코드,지역코드,주소,위도,경도,평균가격,영업시작,영업종료,실내외,주차';
const row = (i: number, over: Partial<Record<string, string>> = {}) => {
  const v = { name: `일괄장소${i}`, cat: 'cafe', region: 'busan-haeundae', addr: `"부산 해운대구, 테스트로 ${i}"`, lat: String(35.165 + i * 0.001), lng: '129.16', price: '9000', open: '10:00', close: '21:00', io: 'indoor', park: 'Y', ...over };
  return [v.name, v.cat, v.region, v.addr, v.lat, v.lng, v.price, v.open, v.close, v.io, v.park].join(',');
};
const csv = (rows: string[]) => '﻿' + [HEAD, ...rows].join('\r\n');
const upload = (agent: any, body: string) => agent.post(`${API}/admin/places/import`).set('Content-Type', 'text/csv').send(body);

beforeAll(async () => {
  await resetDb();
  await makeBusanHaeundae(5);
});

describe('2차 일괄 등록', () => {
  it('양식: UTF-8 BOM, 한글 머리글과 예시 1행', async () => {
    const ad = (await loginAs('admin')).agent;
    const r = await ad.get(`${API}/admin/places/import/template`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    const text = (r.body as Buffer).toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0].startsWith('장소명,업종코드,지역코드,주소,위도,경도')).toBe(true);
  });

  it('정상 8·오류 2 미리보기 → 확정: 성공 8·실패 2, 변경 이력 8건, 따옴표 안 쉼표 처리', async () => {
    const ad = await loginAs('admin');
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => row(i));
    rows.push(row(9, { name: '' })); // 필수 누락
    rows.push(row(10, { lat: '37.56', lng: '126.97' })); // 지역 범위 밖(서울 좌표)
    const pv = await upload(ad.agent, csv(rows));
    expect(pv.status).toBe(201);
    expect(pv.body).toMatchObject({ status: 'previewed', totalRows: 10, validRows: 8, errorRows: 2 });
    const err = pv.body.rows.filter((r: any) => r.status === 'error');
    expect(err.map((r: any) => r.line)).toEqual([10, 11]);
    expect(err[0].messages.join(' ')).toContain('장소명');
    expect(err[1].messages.join(' ')).toContain('떨어져');
    const cm = await ad.agent.post(`${API}/admin/places/import/${pv.body.jobId}/commit`);
    expect(cm.status).toBe(200);
    expect(cm.body).toMatchObject({ status: 'committed', successRows: 8, failedRows: 2 });
    const placed = await query(pool, `SELECT place_id, address, source_type FROM place WHERE name LIKE '일괄장소%'`);
    expect(placed).toHaveLength(8);
    expect(placed[0].address).toContain(','); // 따옴표 안 쉼표
    expect(placed.every((p) => p.source_type === 'admin')).toBe(true);
    const logs = await one<{ n: number }>(pool, 'SELECT COUNT(*) n FROM place_change_log WHERE place_id IN (?)', [placed.map((p) => p.place_id)]);
    expect(Number(logs!.n)).toBe(8);
    // 이미 확정한 작업은 409
    expect((await ad.agent.post(`${API}/admin/places/import/${pv.body.jobId}/commit`)).status).toBe(409);
  });

  it('중복 후보는 경고와 대상 id', async () => {
    const ad = (await loginAs('admin')).agent;
    const existing = await one(pool, "SELECT place_id, latitude, longitude FROM place WHERE name = '해운대1'");
    const pv = await upload(ad, csv([row(1, { name: '해운대1', lat: String(existing!.latitude), lng: String(existing!.longitude) })]));
    expect(pv.body.rows[0]).toMatchObject({ status: 'warning', duplicateOf: existing!.place_id });
    expect(pv.body.warningRows).toBe(1);
  });

  it('지자체담당자: 관할 밖 행은 오류, 확정하면 government 출처', async () => {
    await makeDistrict('busan-suyeong', '부산광역시 수영구', 'busan', { lat: 35.1455, lng: 129.1131 });
    const gov = await govLogin('busan-haeundae');
    const pv = await upload(gov.agent, csv([row(31), row(32, { region: 'busan-suyeong', lat: '35.146', lng: '129.113' })]));
    expect(pv.body.rows.map((r: any) => r.status)).toEqual(['valid', 'error']);
    expect(pv.body.rows[1].messages.join(' ')).toContain('관할');
    await gov.agent.post(`${API}/admin/places/import/${pv.body.jobId}/commit`);
    const p = await one(pool, "SELECT source_type, organization_id FROM place WHERE name = '일괄장소31'");
    expect(p).toMatchObject({ source_type: 'government', organization_id: gov.organizationId });
    // 다른 사람의 작업은 확정할 수 없다
    const ad = (await loginAs('admin')).agent;
    const pv2 = await upload(gov.agent, csv([row(33)]));
    expect((await ad.post(`${API}/admin/places/import/${pv2.body.jobId}/commit`)).status).toBe(403);
  });

  it('만료 작업 409, 행 수 초과 413, 일반 회원 403', async () => {
    const ad = (await loginAs('admin')).agent;
    const pv = await upload(ad, csv([row(41)]));
    await exec(pool, 'UPDATE place_import_job SET created_at = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 25 HOUR) WHERE job_id = ?', [pv.body.jobId]);
    expect(await expireImportJobs()).toBeGreaterThanOrEqual(1);
    const ex = await ad.post(`${API}/admin/places/import/${pv.body.jobId}/commit`);
    expect(ex.status).toBe(409);
    expect((await one(pool, 'SELECT rows_json FROM place_import_job WHERE job_id = ?', [pv.body.jobId]))!.rows_json).toBe('[]');
    await exec(pool, "UPDATE app_setting SET setting_value = '3' WHERE setting_key = 'import.max_rows'");
    const { clearSettingsCache } = await import('../../src/db/settings.js');
    clearSettingsCache();
    const big = await upload(ad, csv([row(51), row(52), row(53), row(54)]));
    expect(big.status).toBe(413);
    await exec(pool, "UPDATE app_setting SET setting_value = '1000' WHERE setting_key = 'import.max_rows'");
    clearSettingsCache();
    expect((await upload((await loginAs('user')).agent, csv([row(61)]))).status).toBe(403);
  });
});
