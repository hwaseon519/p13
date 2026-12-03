import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, exec, query } from '../src/db/pool.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { clearSettingsCache } from '../src/db/settings.js';
import { clearMemberCache } from '../src/middleware/auth.js';
import type { Role } from '../src/modules/auth/tokens.js';

export const TEST_PASSWORD = 'Test-password-123';
export const app = createApp();

/** 모든 업무 테이블을 비운다. app_setting과 schema_migrations는 남긴다. */
export async function resetDb(): Promise<void> {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    const rows = await query<{ table_name: string }>(
      conn,
      `SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
          AND table_name NOT IN ('schema_migrations', 'app_setting')`,
    );
    for (const r of rows) await conn.query(`TRUNCATE TABLE \`${r.table_name ?? (r as any).TABLE_NAME}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
  clearSettingsCache();
  clearMemberCache();
}

let seq = 0;
export async function makeMember(role: Role = 'user', opts: { organizationId?: number | null; status?: string } = {}) {
  seq += 1;
  const email = `t${Date.now()}${seq}@test.local`;
  const r = await exec(pool, 'INSERT INTO member (email, nickname, role, password_hash, status, organization_id) VALUES (?,?,?,?,?,?)', [
    email,
    `테스터${seq}`,
    role,
    await hashPassword(TEST_PASSWORD),
    opts.status ?? 'active',
    opts.organizationId ?? null,
  ]);
  return { memberId: r.insertId, email };
}

/** 쿠키를 유지하는 에이전트로 로그인한다. */
export async function loginAs(role: Role = 'user', opts: { organizationId?: number | null } = {}) {
  const m = await makeMember(role, opts);
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email: m.email, password: TEST_PASSWORD });
  if (res.status !== 200) throw new Error(`로그인 실패 ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, ...m };
}

export const guestAgent = () => request.agent(app);

export async function makeRegion(code = 'T01', name = '테스트구', adjacent: string[] = []) {
  await exec(pool, 'INSERT INTO region (region_code, name, short_name) VALUES (?,?,?) ON DUPLICATE KEY UPDATE name = VALUES(name)', [code, name, name]);
  for (const a of adjacent) await exec(pool, 'INSERT IGNORE INTO region_adjacent (region_code, adjacent_code) VALUES (?,?),(?,?)', [code, a, a, code]);
  return code;
}

export interface PlaceFixture {
  name?: string;
  category?: string;
  regionCode: string;
  lat?: number;
  lng?: number;
  avgPrice?: number;
  open?: string;
  close?: string;
  indoorOutdoor?: 'indoor' | 'outdoor' | 'both';
  booking?: boolean;
  parking?: boolean;
  stay?: number;
  phone?: string;
  organizationId?: number | null;
  eventStart?: string | null;
  eventEnd?: string | null;
}
let pseq = 0;
export async function makePlace(f: PlaceFixture): Promise<number> {
  pseq += 1;
  const r = await exec(
    pool,
    `INSERT INTO place (name, category, region_code, address, latitude, longitude, avg_price, open_time, close_time, avg_stay_minutes,
        indoor_outdoor, parking_available, booking_available, phone, source_type, organization_id, event_start, event_end)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      f.name ?? `장소${pseq}`,
      f.category ?? 'korean',
      f.regionCode,
      '서울시 테스트로 1',
      f.lat ?? 37.5 + pseq * 0.001,
      f.lng ?? 127.0 + pseq * 0.001,
      f.avgPrice ?? 10000,
      f.open ?? '09:00',
      f.close ?? '22:00',
      f.stay ?? 60,
      f.indoorOutdoor ?? 'indoor',
      f.parking ?? true,
      f.booking ?? false,
      f.phone ?? '02-000-0000',
      'seed',
      f.organizationId ?? null,
      f.eventStart ?? null,
      f.eventEnd ?? null,
    ],
  );
  return r.insertId;
}

/** G0를 통과하는 지역과 업종이 섞인 장소 n곳 */
export async function makeRichRegion(code = 'T01', n = 36) {
  await makeRegion(code, '테스트구');
  const cats = ['korean', 'western', 'japanese', 'chinese', 'cafe', 'exhibition', 'sightseeing', 'shopping', 'walk', 'experience'];
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const cat = cats[i % cats.length];
    ids.push(
      await makePlace({
        regionCode: code,
        category: cat,
        avgPrice: ['walk', 'sightseeing'].includes(cat) ? 0 : 8000 + (i % 5) * 3000,
        indoorOutdoor: ['walk', 'sightseeing'].includes(cat) ? 'outdoor' : 'indoor',
        booking: i % 4 === 0,
        lat: 37.55 + (i % 6) * 0.002,
        lng: 127.0 + Math.floor(i / 6) * 0.002,
      }),
    );
  }
  return ids;
}

/** 코스 생성이 끝날 때까지 기다린다 (비동기 생성, R9). */
export async function waitCourse(agent: request.Agent, courseCode: string, timeoutMs = 10000) {
  const t0 = Date.now();
  for (;;) {
    const res = await agent.get(`/api/v1/courses/${courseCode}`);
    if (res.status === 200 && res.body.status !== 'generating') return res.body;
    if (Date.now() - t0 > timeoutMs) throw new Error(`코스 생성 대기 시간 초과 ${courseCode}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const futureDate = (days = 3) => new Date(Date.now() + 9 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

export const validCourseBody = (regionCode: string, over: Record<string, unknown> = {}) => ({
  regionCode,
  visitDate: futureDate(3),
  timeFrom: '10:00',
  timeTo: '20:00',
  budgetType: 'total',
  budgetAmount: 200000,
  partySize: 2,
  companionType: 'couple',
  preferences: [{ category: 'food', code: 'korean' }],
  indoorOutdoorPref: 'any',
  transport: 'public_transit',
  consented: true,
  ...over,
});
