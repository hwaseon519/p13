/**
 * 서비스 테스트용 시드 데이터 생성기 (tasks T015).
 * 실행: cd backend && npx tsx src/db/seed.ts [--reset] [--allow-team-db]
 *
 * 식별 규칙(시드 행에만 손댄다)
 *  - 회원: 이메일이 @seed.harucourse.test
 *  - 장소: registered_by 가 시드 회원인 행 (source_type 은 partner/government/crawl/seed 로 구분)
 *  - 코스 요청·코스: 시드 회원 소유 또는 시드 비회원 토큰 해시(sha256('seed-guest-N'))
 *  - 연결 행(예약, 평가, 변동, 알림 등): 위 행에 매달린 것만
 *  - 게이트 이벤트: member_id 또는 resolved_by 가 시드 회원
 *  - 조직: 이름이 '(시드)'로 끝나는 고정 목록, 지역: 고정 코드 목록(다른 행이 참조하면 남긴다)
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PoolConnection } from 'mysql2/promise';
import { config } from '../config/env.js';
import { pool } from './pool.js';
import { hashPassword } from '../modules/auth/password.js';
import { sha256 } from '../lib/crypto.js';
import { ACTIVITY_CODES, CATEGORIES, FOOD_CODES, MOOD_LABELS, labelOf } from '../modules/courses/catalog.js';
import { addDays, dayOfWeek, todayKst, toHHMM, toMin } from '../lib/time.js';
import { ACCOUNTS, ORGS, REGIONS, SEED_DOMAIN, emailOf } from '../../seeds/base.js';
import { generatePlaces, type PlaceSeed } from '../../seeds/places.js';
import { EXTRA, FAIL_REASONS, SPOT_NEG, SPOT_NEU, SPOT_POS } from '../../seeds/pools.js';
import { budgetTotal, planCourse, replaceSpot, type Plan, type PlaceRt, type Req, type Transport } from '../../seeds/courses.js';
import { buildScenarios, type Scn } from '../../seeds/scenarios.js';
import { Rng, dtAt, dtFromMs, hhmmss } from '../../seeds/util.js';

const TEST_DB = 'harucourse_test';
const args = new Set(process.argv.slice(2));
const RESET = args.has('--reset');
const ALLOW_TEAM = args.has('--allow-team-db');
const GUEST_HASHES = [1, 2, 3].map((n) => sha256(`seed-guest-${n}`));
const dayMs = 86400_000;
const hourMs = 3600_000;

type Conn = PoolConnection;
type Counts = Record<string, number>;

function fail(msg: string): never {
  console.error(`[seed] 중단: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------- DB 도우미
async function ins(c: Conn, table: string, obj: Record<string, unknown>): Promise<number> {
  const [res] = await c.query<any>(`INSERT INTO ${table} SET ?`, [obj]);
  return res.insertId as number;
}
async function bulk(c: Conn, table: string, cols: string[], rows: unknown[][], chunk = 200): Promise<number> {
  for (let i = 0; i < rows.length; i += chunk) {
    await c.query(`INSERT INTO ${table} (${cols.map((x) => `\`${x}\``).join(',')}) VALUES ?`, [rows.slice(i, i + chunk)]);
  }
  return rows.length;
}
async function rowsOf<T = any>(c: Conn, sql: string, params: unknown[] = []): Promise<T[]> {
  const [r] = await c.query<any>(sql, params);
  return r as T[];
}
const inList = (a: (number | string)[], c?: Conn) => (a.length ? `(${a.map((v) => (typeof v === 'number' ? v : c!.escape(v))).join(',')})` : '(NULL)');

interface Scope {
  memberIds: number[];
  placeIds: number[];
  requestIds: number[];
  courseIds: number[];
}
async function loadScope(c: Conn): Promise<Scope> {
  const memberIds = (await rowsOf(c, 'SELECT member_id FROM member WHERE email LIKE ?', [`%@${SEED_DOMAIN}`])).map((r) => r.member_id);
  const placeIds = (await rowsOf(c, `SELECT place_id FROM place WHERE registered_by IN ${inList(memberIds)}`)).map((r) => r.place_id);
  const requestIds = (
    await rowsOf(c, `SELECT request_id FROM course_request WHERE member_id IN ${inList(memberIds)} OR guest_token_hash IN ${inList(GUEST_HASHES, c)}`)
  ).map((r) => r.request_id);
  const courseIds = (await rowsOf(c, `SELECT course_id FROM course WHERE request_id IN ${inList(requestIds)} OR member_id IN ${inList(memberIds)}`)).map((r) => r.course_id);
  return { memberIds, placeIds, requestIds, courseIds };
}

const SEED_REGION_CODES = REGIONS.map((r) => r.code);
const SEED_ORG_NAMES = ORGS.map((o) => o.name);

async function countSeed(c: Conn, s: Scope): Promise<Counts> {
  const M = inList(s.memberIds);
  const P = inList(s.placeIds);
  const R = inList(s.requestIds);
  const C = inList(s.courseIds);
  const spots = `(SELECT spot_id FROM course_spot WHERE course_id IN ${C})`;
  const q: [string, string][] = [
    ['region', `SELECT COUNT(*) n FROM region WHERE region_code IN ${inList(SEED_REGION_CODES, c)}`],
    ['region_adjacent', `SELECT COUNT(*) n FROM region_adjacent WHERE region_code IN ${inList(SEED_REGION_CODES, c)} AND adjacent_code IN ${inList(SEED_REGION_CODES, c)}`],
    ['organization', `SELECT COUNT(*) n FROM organization WHERE name IN ${inList(SEED_ORG_NAMES, c)}`],
    ['member', `SELECT COUNT(*) n FROM member WHERE member_id IN ${M}`],
    ['consent', `SELECT COUNT(*) n FROM consent WHERE member_id IN ${M}`],
    ['user_pref_weight', `SELECT COUNT(*) n FROM user_pref_weight WHERE member_id IN ${M}`],
    ['place', `SELECT COUNT(*) n FROM place WHERE place_id IN ${P}`],
    ['place_manager', `SELECT COUNT(*) n FROM place_manager WHERE member_id IN ${M} OR place_id IN ${P}`],
    ['place_weekly_closure', `SELECT COUNT(*) n FROM place_weekly_closure WHERE place_id IN ${P}`],
    ['place_temp_closure', `SELECT COUNT(*) n FROM place_temp_closure WHERE place_id IN ${P}`],
    ['place_change_log', `SELECT COUNT(*) n FROM place_change_log WHERE place_id IN ${P} OR changed_by IN ${M}`],
    ['course_request', `SELECT COUNT(*) n FROM course_request WHERE request_id IN ${R}`],
    ['request_preference', `SELECT COUNT(*) n FROM request_preference WHERE request_id IN ${R}`],
    ['course', `SELECT COUNT(*) n FROM course WHERE course_id IN ${C}`],
    ['course_spot', `SELECT COUNT(*) n FROM course_spot WHERE course_id IN ${C}`],
    ['course_leg', `SELECT COUNT(*) n FROM course_leg WHERE course_id IN ${C}`],
    ['reservation', `SELECT COUNT(*) n FROM reservation WHERE member_id IN ${M} OR place_id IN ${P} OR spot_id IN ${spots}`],
    ['spot_review', `SELECT COUNT(*) n FROM spot_review WHERE member_id IN ${M} OR course_id IN ${C} OR place_id IN ${P}`],
    ['course_review', `SELECT COUNT(*) n FROM course_review WHERE member_id IN ${M} OR course_id IN ${C}`],
    ['disruption', `SELECT COUNT(*) n FROM disruption WHERE course_id IN ${C} OR suggested_course_id IN ${C}`],
    ['gate_event', `SELECT COUNT(*) n FROM gate_event WHERE member_id IN ${M} OR resolved_by IN ${M}`],
    ['notification', `SELECT COUNT(*) n FROM notification WHERE member_id IN ${M} OR guest_token_hash IN ${inList(GUEST_HASHES, c)} OR course_id IN ${C}`],
  ];
  const out: Counts = {};
  for (const [name, sql] of q) out[name] = Number((await rowsOf(c, sql))[0].n);
  return out;
}

// ---------------------------------------------------------------- 초기화(--reset)
async function resetSeed(c: Conn, s: Scope): Promise<Counts> {
  const M = inList(s.memberIds);
  const P = inList(s.placeIds);
  const R = inList(s.requestIds);
  const C = inList(s.courseIds);
  const spots = `(SELECT spot_id FROM course_spot WHERE course_id IN ${C})`;
  const del: Counts = {};
  const run = async (name: string, sql: string) => {
    const [res] = await c.query<any>(sql);
    del[name] = (del[name] ?? 0) + (res.affectedRows as number);
  };
  await run('notification', `DELETE FROM notification WHERE member_id IN ${M} OR guest_token_hash IN ${inList(GUEST_HASHES, c)} OR course_id IN ${C}`);
  await run('disruption', `DELETE FROM disruption WHERE course_id IN ${C} OR suggested_course_id IN ${C}`);
  await run('gate_event', `DELETE FROM gate_event WHERE member_id IN ${M} OR resolved_by IN ${M}`);
  await run('reservation', `DELETE FROM reservation WHERE member_id IN ${M} OR spot_id IN ${spots}`);
  await run('spot_review', `DELETE FROM spot_review WHERE member_id IN ${M} OR course_id IN ${C}`);
  await run('course_review', `DELETE FROM course_review WHERE member_id IN ${M} OR course_id IN ${C}`);
  await run('course_leg', `DELETE FROM course_leg WHERE course_id IN ${C}`);
  await run('course_spot', `DELETE FROM course_spot WHERE course_id IN ${C}`);
  await c.query(`UPDATE course SET parent_course_id = NULL WHERE course_id IN ${C}`);
  await run('course', `DELETE FROM course WHERE course_id IN ${C}`);
  await run('request_preference', `DELETE FROM request_preference WHERE request_id IN ${R}`);
  await run('course_request', `DELETE FROM course_request WHERE request_id IN ${R}`);
  await run('place_change_log', `DELETE FROM place_change_log WHERE place_id IN ${P} OR changed_by IN ${M}`);
  await run('place_manager', `DELETE FROM place_manager WHERE member_id IN ${M} OR place_id IN ${P}`);
  await run('place_weekly_closure', `DELETE FROM place_weekly_closure WHERE place_id IN ${P}`);
  await run('place_temp_closure', `DELETE FROM place_temp_closure WHERE place_id IN ${P}`);
  await run('place', `DELETE FROM place WHERE place_id IN ${P}`);
  await run('user_pref_weight', `DELETE FROM user_pref_weight WHERE member_id IN ${M}`);
  await run('consent', `DELETE FROM consent WHERE member_id IN ${M}`);
  await run('refresh_token', `DELETE FROM refresh_token WHERE member_id IN ${M}`);
  await run('push_subscription', `DELETE FROM push_subscription WHERE member_id IN ${M}`);
  await run('member', `DELETE FROM member WHERE member_id IN ${M}`);
  // 조직·지역: 고정 목록이며 다른 행이 참조하지 않을 때만 지운다
  await run(
    'organization',
    `DELETE FROM organization WHERE name IN ${inList(SEED_ORG_NAMES, c)}
       AND NOT EXISTS (SELECT 1 FROM member m WHERE m.organization_id = organization.organization_id)
       AND NOT EXISTS (SELECT 1 FROM place p WHERE p.organization_id = organization.organization_id)`,
  );
  const codes = inList(SEED_REGION_CODES, c);
  await run('region_adjacent', `DELETE FROM region_adjacent WHERE region_code IN ${codes} AND adjacent_code IN ${codes}`);
  await run(
    'region',
    `DELETE FROM region WHERE region_code IN ${codes}
       AND NOT EXISTS (SELECT 1 FROM place p WHERE p.region_code = region.region_code)
       AND NOT EXISTS (SELECT 1 FROM course_request q WHERE q.region_code = region.region_code)
       AND NOT EXISTS (SELECT 1 FROM organization o WHERE o.region_code = region.region_code)
       AND NOT EXISTS (SELECT 1 FROM region_adjacent a WHERE a.region_code = region.region_code OR a.adjacent_code = region.region_code)
       AND NOT EXISTS (SELECT 1 FROM region x WHERE x.parent_code = region.region_code)`,
  );
  return del;
}

// ---------------------------------------------------------------- 생성
interface Member {
  id: number;
  key: string;
  role: string;
  nickname: string;
}
interface VerRec {
  no: number;
  status: string;
  plan: Plan | null;
  courseId: number;
  spotIds: number[];
  freeIdx: number | null;
  createdMs: number;
}
interface ScnRec {
  sc: Scn;
  ownerKey: string | null;
  guestHash: string | null;
  region: string;
  req: Req;
  requestId: number;
  code: string;
  versions: VerRec[];
  affectedIdx: number | null;
  pool: PlaceRt[];
}
interface ReviewRow {
  courseId: number;
  placeId: number;
  ownerKey: string;
  rating: number;
  comment: string | null;
  status: 'normal' | 'held' | 'rejected';
  createdMs: number;
  category: string;
  tag?: string;
}

const pad4 = (n: number) => String(n).padStart(4, '0');
const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const hhmm = (min: number) => toHHMM(min);
const gauss = (r: Rng) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.7;

async function build(c: Conn): Promise<void> {
  const password = process.env.SEED_PASSWORD;
  if (!password) fail('SEED_PASSWORD 환경 변수가 없습니다');
  const r = new Rng(20261120);
  const nowMs = Date.now();
  const today = todayKst();
  await c.query("SET time_zone = '+09:00'");
  const dateMs = (d: string) => Date.parse(`${d}T00:00:00+09:00`);
  const capNow = (ms: number) => Math.min(ms, nowMs - 10 * 60_000);

  // ---------------- 지역
  await c.query('INSERT IGNORE INTO region (region_code, name, short_name, parent_code) VALUES ?', [REGIONS.map((g) => [g.code, g.name, g.short, null])]);
  const adj: string[][] = [];
  for (const g of REGIONS) for (const a of g.adjacent) adj.push([g.code, a], [a, g.code]);
  const adjUniq = [...new Map(adj.map((x) => [x.join('|'), x])).values()];
  await c.query('INSERT IGNORE INTO region_adjacent (region_code, adjacent_code) VALUES ?', [adjUniq]);

  // ---------------- 조직
  const orgId: Record<string, number> = {};
  for (const o of ORGS) {
    const ex = await rowsOf(c, 'SELECT organization_id FROM organization WHERE name = ?', [o.name]);
    orgId[o.key] = ex.length ? ex[0].organization_id : await ins(c, 'organization', { name: o.name, type: o.type, region_code: o.region, created_at: dtFromMs(nowMs - 150 * dayMs) });
  }

  // ---------------- 회원
  const members: Record<string, Member> = {};
  for (let i = 0; i < ACCOUNTS.length; i += 8) {
    const batch = ACCOUNTS.slice(i, i + 8);
    const hashes = await Promise.all(batch.map(() => hashPassword(password!)));
    for (let j = 0; j < batch.length; j++) {
      const a = batch[j];
      const id = await ins(c, 'member', {
        email: emailOf(a.key),
        nickname: a.nickname,
        role: a.role,
        password_hash: hashes[j],
        status: a.status,
        organization_id: a.org ? orgId[a.org] : null,
        created_at: dtFromMs(nowMs - r.float(40, 200) * dayMs),
      });
      members[a.key] = { id, key: a.key, role: a.role, nickname: a.nickname };
    }
  }
  const mid = (k: string) => members[k].id;
  const USERS = ACCOUNTS.filter((a) => a.role === 'user' && a.status === 'active').map((a) => a.key);
  const HISTORY_USERS = USERS.slice(0, 24);

  // ---------------- 동의
  const consents: unknown[][] = [];
  for (const k of USERS) {
    const base = dtFromMs(nowMs - r.float(30, 150) * dayMs);
    consents.push([mid(k), 'location', '2026-11', base, null], [mid(k), 'preference', '2026-11', base, null]);
    if (r.chance(0.7)) consents.push([mid(k), 'companion', '2026-11', base, null]);
    if (r.chance(0.55)) consents.push([mid(k), 'push', '2026-11', base, r.chance(0.2) ? dtFromMs(nowMs - r.float(1, 20) * dayMs) : null]);
  }
  await bulk(c, 'consent', ['member_id', 'consent_type', 'version', 'agreed_at', 'withdrawn_at'], consents);

  // ---------------- 장소
  const seeds: PlaceSeed[] = generatePlaces(r, today, nowMs);
  await bulk(
    c,
    'place',
    ['name', 'category', 'region_code', 'organization_id', 'address', 'latitude', 'longitude', 'avg_price', 'open_time', 'close_time', 'break_start', 'break_end', 'avg_stay_minutes', 'indoor_outdoor', 'parking_available', 'booking_available', 'phone', 'description', 'mood_tags', 'source_type', 'registered_by', 'event_start', 'event_end', 'is_active', 'created_at', 'updated_at'],
    seeds.map((p) => [p.name, p.category, p.regionCode, p.org ? orgId[p.org] : null, p.address, p.lat, p.lng, p.avgPrice, p.open, p.close, p.breakStart, p.breakEnd, p.stay, p.indoorOutdoor, p.parking, p.booking, p.phone, p.description, p.mood, p.source, mid(p.owner), p.eventStart, p.eventEnd, p.isActive, p.createdAt, p.updatedAt]),
  );
  const idByName = new Map<string, number>();
  for (const row of await rowsOf(c, `SELECT place_id, name FROM place WHERE registered_by IN ${inList(Object.values(members).map((m) => m.id))}`)) idByName.set(row.name, row.place_id);
  const placeId = (p: PlaceSeed) => idByName.get(p.name)!;
  if (idByName.size !== seeds.length) throw new Error(`장소 수 불일치 ${idByName.size}/${seeds.length}`);

  await bulk(c, 'place_manager', ['member_id', 'place_id'], seeds.filter((p) => p.manager).map((p) => [mid(p.manager!), placeId(p)]));
  const weekly: unknown[][] = [];
  for (const p of seeds) for (const d of p.closureDays) weekly.push([placeId(p), d]);
  await bulk(c, 'place_weekly_closure', ['place_id', 'day_of_week'], weekly);

  const rt = new Map<number, PlaceRt>();
  for (const p of seeds) {
    rt.set(placeId(p), {
      id: placeId(p), name: p.name, category: p.category, slot: slotOf(p.category), regionCode: p.regionCode, lat: p.lat, lng: p.lng,
      price: p.avgPrice ?? 0, stay: p.stay, openMin: toMin(p.open), closeMin: toMin(p.close), bsMin: toMin(p.breakStart), beMin: toMin(p.breakEnd),
      io: p.indoorOutdoor, parking: p.parking, booking: p.booking, active: p.isActive, eventStart: p.eventStart, eventEnd: p.eventEnd,
      closureDays: p.closureDays, tempClosed: new Set(), quality: p.quality, source: p.source,
    });
  }
  const placesRt = [...rt.values()];
  const seedById = new Map(seeds.map((p) => [placeId(p), p]));

  // ---------------- 임시 휴무(오늘 포함 가까운 날짜)
  const tempRows: unknown[][] = [];
  const addTemp = (pid: number, date: string) => {
    const p = rt.get(pid)!;
    if (p.tempClosed.has(date)) return;
    p.tempClosed.add(date);
    tempRows.push([pid, date, dtFromMs(nowMs - r.float(1, 30) * hourMs)]);
  };
  const regionOk = new Set(REGIONS.filter((g) => g.places >= 30).map((g) => g.code));
  r.sample(placesRt.filter((p) => p.active && p.category !== 'festival' && regionOk.has(p.regionCode) && p.slot !== 'act'), 4).forEach((p, i) => addTemp(p.id, addDays(today, 1 + i * 2)));

  // ---------------- 가격 변경 이력
  const logRows: unknown[][] = [];
  const logCols = ['place_id', 'changed_by', 'change_reason', 'field_name', 'old_value', 'new_value', 'changed_at', 'review_status', 'reviewed_by', 'reviewed_at', 'review_note'];
  const managerOf = (p: PlaceSeed) => (p.manager ? p.manager : p.owner.startsWith('gov') ? p.owner : 'admin1');
  const partner = r.shuffle(seeds.filter((p) => p.source === 'partner' && (p.avgPrice ?? 0) >= 5000));
  const usedForLog = new Set<string>();
  const pendingDeltas = [0.4, -0.6, 0.55, -0.7, 0.45, 0.8];
  const reasonsUp = ['원재료 가격 상승으로 대표 메뉴 가격을 조정합니다.', '임대료와 인건비 인상으로 가격 개편', '프리미엄 재료로 메뉴 리뉴얼'];
  const reasonsDown = ['시즌 프로모션으로 가격을 인하합니다.', '신규 오픈 기념 할인가 적용', '경쟁 매장 대비 가격 재조정'];
  partner.slice(0, 6).forEach((p, i) => {
    const d = pendingDeltas[i];
    const nv = roundTo5(p.avgPrice! * (1 + d));
    usedForLog.add(p.name);
    logRows.push([placeId(p), mid(managerOf(p)), d > 0 ? r.pick(reasonsUp) : r.pick(reasonsDown), 'avg_price', String(p.avgPrice), String(nv), dtFromMs(nowMs - r.float(2, 40) * hourMs), 'pending', null, null, null]);
  });
  // 승인 2건(운영자 판정 후 반영), 반려 2건
  const approved = partner.slice(6, 8);
  const rejected = partner.slice(8, 10);
  const approvedUpdates: [number, number][] = [];
  approved.forEach((p, i) => {
    const d = i === 0 ? 0.35 : -0.55;
    const nv = roundTo5(p.avgPrice! * (1 + d));
    usedForLog.add(p.name);
    approvedUpdates.push([placeId(p), nv]);
    logRows.push([placeId(p), mid(managerOf(p)), d > 0 ? '재료비 인상 반영' : '메뉴 구성 변경에 따른 인하', 'avg_price', String(p.avgPrice), String(nv), dtFromMs(nowMs - r.float(3, 9) * dayMs), 'approved', mid('admin1'), dtFromMs(nowMs - r.float(1, 2.5) * dayMs), '매장 확인 전화 후 승인']);
  });
  rejected.forEach((p, i) => {
    const nv = i === 0 ? p.avgPrice! * 10 : roundTo5(p.avgPrice! * 0.1);
    usedForLog.add(p.name);
    logRows.push([placeId(p), mid(managerOf(p)), '가격 수정', 'avg_price', String(p.avgPrice), String(nv), dtFromMs(nowMs - r.float(4, 12) * dayMs), 'rejected', mid('admin2'), dtFromMs(nowMs - r.float(2, 3.5) * dayMs), '자릿수 입력 오류로 판단되어 반려']);
  });
  // 정상 적용 24건
  const appliedPool = r.shuffle(seeds.filter((p) => !p.stale && p.category !== 'festival' && !usedForLog.has(p.name)));
  let na = 0;
  const reasonApplied = ['원가 변동 반영', '메뉴 개편', '운영 시간 조정', '연락처 변경', '정기 정보 갱신', '계절 메뉴 반영'];
  for (const p of appliedPool) {
    if (na >= 24) break;
    const who = mid(managerOf(p));
    const at = dtFromMs(nowMs - r.float(2, 55) * dayMs);
    const k = na % 12;
    if (k < 7 && (p.avgPrice ?? 0) >= 3000) {
      const d = r.float(-0.25, 0.25);
      const old = roundTo5(p.avgPrice! / (1 + d));
      if (old === p.avgPrice || Math.abs(p.avgPrice! / old - 1) > 0.29) continue;
      logRows.push([placeId(p), who, r.pick(reasonApplied), 'avg_price', String(old), String(p.avgPrice), at, 'applied', null, null, null]);
    } else if (k < 10 && p.open && p.close && toMin(p.close)! <= 22 * 60) {
      logRows.push([placeId(p), who, '영업시간 조정', 'close_time', hhmm(toMin(p.close)! + 60), hhmm(toMin(p.close)!), at, 'applied', null, null, null]);
    } else if (p.phone) {
      logRows.push([placeId(p), who, '연락처 변경', 'phone', p.phone.replace(/-\d{4}$/, '-0000'), p.phone, at, 'applied', null, null, null]);
    } else continue;
    na++;
  }
  await bulk(c, 'place_change_log', logCols, logRows);
  for (const [pid, nv] of approvedUpdates) await c.query('UPDATE place SET avg_price = ?, updated_at = ? WHERE place_id = ?', [nv, dtFromMs(nowMs - 2 * dayMs), pid]), (rt.get(pid)!.price = nv);

  // ---------------- 코스 시나리오
  const scns = buildScenarios(today, (n) => r.int(0, n - 1));
  const completed = scns.filter((s) => s.kind === 'completed');
  completed.slice(0, 5).forEach((s, i) => Object.assign(s, { chain: 1, dayOffset: -(5 - i), special: 'burst', owner: 'user07' }));
  Object.assign(completed[6], { chain: 1, dayOffset: -6, special: 'all1', owner: 'user12' });
  Object.assign(completed[8], { chain: 1, dayOffset: -9, special: 'dup1', owner: 'user15' });
  Object.assign(completed[10], { chain: 1, dayOffset: -8, special: 'dup2', owner: 'user16' });
  let cycle = 0;
  const nextUser = () => HISTORY_USERS[cycle++ % HISTORY_USERS.length];
  const regPass = REGIONS.filter((g) => g.places >= 30);
  const regFail = REGIONS.filter((g) => g.places < 30);
  let failIdx = 0;
  const recs: ScnRec[] = [];
  let guestNo = 0;
  let tmpSeq = 0;
  const reviews: ReviewRow[] = [];
  const courseReviews: { courseId: number; ownerKey: string; sat: number; route: number; budget: number; revisit: boolean; status: string; createdMs: number; tag?: string }[] = [];

  for (const sc of scns) {
    const guest = !!sc.guest;
    const ownerKey = guest ? null : sc.owner ?? nextUser();
    const guestHash = guest ? GUEST_HASHES[guestNo++] : null;
    const region = sc.nearby ? regFail[failIdx++ % regFail.length] : r.weighted(regPass, () => 1);
    const regDef = region;
    const includeNearby = !!sc.nearby || (regDef.places >= 30 && r.chance(0.12));
    const pool = placesRt.filter((p) => p.regionCode === regDef.code || (includeNearby && regDef.adjacent.includes(p.regionCode)));
    // 요청
    const comp = r.pick(['alone', 'couple', 'couple', 'friends', 'family'] as const);
    const party = comp === 'alone' ? 1 : comp === 'couple' ? 2 : comp === 'friends' ? r.int(2, 4) : r.int(3, 5);
    const perPerson = r.chance(0.6);
    const date = addDays(today, sc.dayOffset);
    const timeFrom = r.pick([570, 600, 660, 720, 780]);
    const req: Req = {
      date,
      timeFrom,
      timeTo: Math.min(1320, timeFrom + r.pick([360, 420, 480, 540])),
      budgetType: perPerson ? 'per_person' : 'total',
      budgetAmount: perPerson ? r.pick([40000, 50000, 70000, 90000, 120000]) : party * r.pick([40000, 60000, 80000]),
      party,
      transport: r.pick(['walk', 'public_transit', 'public_transit', 'car'] as Transport[]),
      mood: r.chance(0.8) ? r.pick(Object.keys(MOOD_LABELS)) : null,
      ioPref: r.pick(['any', 'any', 'indoor', 'outdoor'] as const),
      prefs: new Set([...r.sample(FOOD_CODES as readonly string[], r.int(1, 2)), ...r.sample(ACTIVITY_CODES as readonly string[], r.int(1, 2))]),
    };
    const reqCreated = (() => {
      if (sc.kind === 'generating') return nowMs - 3 * 60_000;
      const base = sc.kind === 'completed' ? dateMs(date) - r.float(1, 7) * dayMs + r.float(9, 21) * hourMs : nowMs - r.float(0.3, 6) * dayMs;
      return capNow(Math.min(base, dateMs(date) - hourMs));
    })();

    let plan: Plan | null = null;
    const planFor = (opts: Parameters<typeof planCourse>[3], pred?: (p: Plan) => boolean): Plan => {
      for (let widen = 0; widen < 8; widen++) {
        for (let k = 0; k < 5; k++) {
          const p = planCourse(r, pool, req, opts);
          if (p && (!pred || pred(p))) return p;
        }
        if (widen % 2 === 0) req.timeTo = Math.min(1380, req.timeTo + 60);
        else req.budgetAmount = Math.round((req.budgetAmount * 1.3) / 1000) * 1000;
      }
      throw new Error(`일정 생성 실패: scenario ${sc.idx} ${sc.kind} ${regDef.code}`);
    };
    const dis = sc.dis;
    if (sc.kind !== 'generating' && sc.kind !== 'failed') {
      plan = planFor({ outdoorAct: dis?.needOutdoor }, dis?.needBooking ? (p) => p.spots.some((s) => s.p.booking && s.p.slot !== 'cafe') : undefined);
    }

    // 요청 행
    const requestId = await ins(c, 'course_request', {
      member_id: ownerKey ? mid(ownerKey) : null,
      guest_token_hash: guestHash,
      region_code: regDef.code,
      include_nearby: includeNearby,
      visit_date: date,
      time_from: hhmmss(req.timeFrom),
      time_to: hhmmss(req.timeTo),
      budget_type: req.budgetType,
      budget_amount: req.budgetAmount,
      companion_type: comp,
      party_size: party,
      mood: req.mood,
      indoor_outdoor_pref: req.ioPref,
      transport: req.transport,
      consented_at: dtFromMs(reqCreated),
      created_at: dtFromMs(reqCreated),
    });
    const prefRows: unknown[][] = [...req.prefs].map((code) => [requestId, (FOOD_CODES as readonly string[]).includes(code) ? 'food' : 'activity', code]);
    await bulk(c, 'request_preference', ['request_id', 'pref_category', 'pref_code'], prefRows);

    // 버전 체인
    const plans: (Plan | null)[] = [];
    const status: string[] = [];
    let freeIdx: number | null = null;
    let affectedIdx: number | null = null;
    const reasons: (string | null)[] = [];
    if (!plan) {
      plans.push(null);
      status.push(sc.kind);
      reasons.push(null);
    } else {
      plans.push(plan);
      let cur = plan;
      for (let v = 2; v <= sc.chain; v++) {
        const isDisV2 = !!dis && v === sc.chain;
        let next: Plan | null = null;
        let reason = r.pick(['마음에 들지 않는 장소를 다른 곳으로 바꿨어요.', '예산 초과 대안 중 더 저렴한 장소를 선택했어요.', '이동 시간이 길어 가까운 장소로 변경했어요.', '식사 장소를 바꿨어요.']);
        if (isDisV2) {
          const idxs = r.shuffle(cur.spots.map((_, i) => i));
          if (dis!.freeTime) {
            affectedIdx = idxs.find((i) => i > 0)!;
            freeIdx = affectedIdx;
            next = cur;
            reason = '사용자 신고로 해당 장소를 자유시간으로 전환';
          } else {
            const order = dis!.needOutdoor ? idxs.filter((i) => cur.spots[i].p.io !== 'indoor' && cur.spots[i].p.slot === 'act') : dis!.needBooking ? idxs.filter((i) => cur.spots[i].p.booking && cur.spots[i].p.slot !== 'cafe') : idxs;
            for (const i of order) {
              next = replaceSpot(r, cur, i, pool, req, dis!.needOutdoor ? (p) => p.io === 'indoor' : (p) => p.id !== cur.spots[i].p.id);
              if (next) {
                affectedIdx = i;
                break;
              }
            }
            if (!next) {
              affectedIdx = order[0] ?? 0;
              next = cur;
            }
            reason = dis!.type === 'weather' ? '비 예보로 야외 일정을 실내 대체안으로 재구성' : dis!.type === 'closure' ? '임시 휴무 장소를 대체 장소로 재구성' : dis!.type === 'booking' ? '예약 대기 장소를 대체 장소로 재구성' : '매장 영업시간 변경에 따라 재구성';
          }
        } else {
          for (const i of r.shuffle(cur.spots.map((_, k) => k))) {
            next = replaceSpot(r, cur, i, pool, req);
            if (next) break;
          }
          if (!next) {
            next = cur;
            reason = '일정 시간을 조정했어요.';
          }
        }
        plans.push(next);
        reasons.push(reason);
        cur = next;
      }
      // 변동이 v2 없이 단일 버전이면 v1의 한 장소를 영향 장소로 고른다
      if (dis && sc.chain === 1) {
        const cand = dis.needBooking ? plan.spots.map((s, i) => (s.p.booking && s.p.slot !== 'cafe' ? i : -1)).filter((i) => i >= 0) : plan.spots.map((_, i) => i);
        affectedIdx = r.pick(cand.length ? cand : [0]);
      }
      // 상태 열
      for (let v = 1; v <= sc.chain; v++) {
        const last = v === sc.chain;
        if (dis && dis.v2 && last && sc.chain > 1) status.push(dis.v2);
        else if (dis && dis.v2 === 'in_use' && v < sc.chain) status.push('archived');
        else if (dis && dis.v2 && v < sc.chain) status.push('in_use');
        else if (last) status.push(sc.kind);
        else status.push('archived');
        if (v === 1) reasons.unshift(null);
      }
      reasons.splice(sc.chain); // 길이 정리
    }
    // 변동 시나리오: v1은 변동 대상이므로 임시 휴무 등록
    if (dis?.tempClosure && plan && affectedIdx != null) addTemp(plan.spots[affectedIdx].p.id, date);

    // 버전 삽입
    let code = '';
    const versions: VerRec[] = [];
    let prevCreated = reqCreated;
    for (let v = 1; v <= plans.length; v++) {
      const pl = plans[v - 1];
      const st = status[v - 1];
      let created = v === 1 ? capNow(reqCreated + r.float(1, 20) * 60_000) : capNow(prevCreated + r.float(2, 20) * hourMs);
      if (sc.kind === 'completed') created = Math.min(created, dateMs(date) - hourMs);
      if (sc.kind === 'in_use' && v > 1) created = capNow(nowMs - r.float(20, 150) * 60_000);
      prevCreated = created;
      const rainFlag = !!dis && dis.type === 'weather' && v === plans.length && v > 1;
      const rainRand = !!pl && !dis && r.chance(0.2);
      const fr = st === 'failed' ? r.pick(FAIL_REASONS) : null;
      const id = await ins(c, 'course', {
        course_code: code || `SEEDTMP-${++tmpSeq}`,
        request_id: requestId,
        member_id: ownerKey ? mid(ownerKey) : null,
        version_no: v,
        status: st,
        parent_course_id: v > 1 ? versions[v - 2].courseId : null,
        change_reason: v > 1 ? reasons[v - 1] : null,
        failure_reason: fr,
        engine: r.chance(0.2) ? 'claude' : 'rule',
        weather_applied: rainFlag || rainRand,
        rain_expected: rainFlag || rainRand,
        rationale: pl ? rationale(regDef.short, req, pl) : null,
        created_at: dtFromMs(created),
        updated_at: st === 'generating' ? null : dtFromMs(capNow(created + r.float(1, 30) * 60_000)),
      });
      if (v === 1) {
        code = `C-${pad4(id)}`;
        await c.query('UPDATE course SET course_code = ? WHERE course_id = ?', [code, id]);
      }
      const rec: VerRec = { no: v, status: st, plan: pl, courseId: id, spotIds: [], freeIdx: v === plans.length && sc.chain > 1 ? freeIdx : null, createdMs: created };
      if (pl) {
        const fi = rec.freeIdx;
        await bulk(
          c,
          'course_spot',
          ['course_id', 'spot_type', 'place_id', 'visit_order', 'stay_minutes', 'estimated_cost', 'reservation_status'],
          pl.spots.map((s, i) => [id, i === fi ? 'free_time' : 'place', i === fi ? null : s.p.id, i + 1, i === fi ? 60 : s.stay, i === fi ? 0 : s.cost, 'none']),
        );
        rec.spotIds = (await rowsOf(c, 'SELECT spot_id FROM course_spot WHERE course_id = ? ORDER BY visit_order', [id])).map((x) => x.spot_id);
        await bulk(
          c,
          'course_leg',
          ['course_id', 'from_spot_id', 'to_spot_id', 'transport', 'travel_minutes', 'distance_km', 'is_estimated'],
          pl.legs.map((l, i) => {
            const zero = fi != null && (i === fi || i + 1 === fi);
            return [id, rec.spotIds[i], rec.spotIds[i + 1], l.transport, zero ? 0 : l.minutes, zero ? 0 : l.km, true];
          }),
        );
      }
      versions.push(rec);
    }
    recs.push({ sc, ownerKey, guestHash, region: regDef.code, req, requestId, code, versions, affectedIdx, pool });
  }

  // ---------------- 예약 20건
  type Cand = { rec: ScnRec; ver: VerRec; idx: number };
  const curVer = (rec: ScnRec) => rec.versions.find((v) => ['active', 'in_use', 'completed'].includes(v.status));
  const cands: Cand[] = [];
  for (const rec of recs) {
    if (!rec.ownerKey) continue;
    const ver = curVer(rec);
    if (!ver?.plan) continue;
    ver.plan.spots.forEach((s, idx) => {
      if (s.p.booking && idx !== ver.freeIdx && s.p.slot !== 'cafe') cands.push({ rec, ver, idx });
    });
  }
  const usedRec = new Set<number>();
  const usedSpot = new Set<number>();
  const take = (pred: (x: Cand) => boolean, n: number): Cand[] => {
    const out: Cand[] = [];
    // 1차: 코스당 1건, 2차: 부족하면 같은 코스의 다른 장소도 허용
    for (const strict of [true, false]) {
      for (const x of r.shuffle(cands)) {
        if (out.length >= n) break;
        const sid = x.ver.spotIds[x.idx];
        if (usedSpot.has(sid) || (strict && usedRec.has(x.rec.sc.idx)) || !pred(x)) continue;
        usedRec.add(x.rec.sc.idx);
        usedSpot.add(sid);
        out.push(x);
      }
    }
    return out;
  };
  const res: { x: Cand; status: string }[] = [];
  // 변동 시나리오와 연결된 예약(대기, 취소)
  const forcedWait = recs.find((x) => x.sc.dis?.type === 'booking' && x.sc.dis.decision === 'pending');
  const forcedCancel = recs.find((x) => x.sc.dis?.type === 'booking' && x.sc.dis.decision === 'expired');
  for (const [rec, st] of [[forcedWait, 'waiting'], [forcedCancel, 'cancelled']] as const) {
    if (!rec || !rec.ownerKey) continue; // 비회원은 예약 불가
    const ver = rec.versions[0];
    const x = cands.find((k) => k.rec === rec && k.ver === ver && k.idx === rec.affectedIdx) ?? cands.find((k) => k.rec === rec);
    if (x) {
      usedRec.add(rec.sc.idx);
      usedSpot.add(x.ver.spotIds[x.idx]);
      res.push({ x, status: st });
    }
  }
  const live = (x: Cand) => x.rec.sc.kind === 'active' || x.rec.sc.kind === 'in_use';
  const waitNeed = 4 - res.filter((z) => z.status === 'waiting').length;
  const cancelNeed = 4 - res.filter((z) => z.status === 'cancelled').length;
  for (const x of take(live, 9)) res.push({ x, status: 'confirmed' });
  for (const x of take(live, waitNeed)) res.push({ x, status: 'waiting' });
  for (const x of take(live, cancelNeed)) res.push({ x, status: 'cancelled' });
  for (const x of take((k) => k.rec.sc.kind === 'completed', 3)) res.push({ x, status: 'completed' });
  const reservationIds: { id: number; status: string; x: Cand }[] = [];
  let bookSeq = 1000;
  for (const { x, status } of res) {
    const sp = x.ver.plan!.spots[x.idx];
    const created = capNow(x.ver.createdMs + r.float(1, 12) * hourMs);
    const id = await ins(c, 'reservation', {
      spot_id: x.ver.spotIds[x.idx],
      place_id: sp.p.id,
      member_id: mid(x.rec.ownerKey!),
      reserved_time: dtAt(x.rec.req.date, sp.start),
      party_size: x.rec.req.party,
      status,
      external_booking_id: status === 'waiting' ? null : `SIM-${x.rec.req.date.replace(/-/g, '')}-${bookSeq++}`,
      commission_amount: null,
      settlement_target: status === 'confirmed' || status === 'completed',
      is_simulated: true,
      created_at: dtFromMs(created),
      updated_at: dtFromMs(capNow(created + r.float(1, 30) * 60_000)),
    });
    reservationIds.push({ id, status, x });
    const rs = status === 'confirmed' || status === 'completed' ? 'reserved' : status === 'waiting' ? 'waiting' : 'none';
    await c.query('UPDATE course_spot SET reservation_status = ? WHERE spot_id = ?', [rs, x.ver.spotIds[x.idx]]);
  }

  // ---------------- 변동 10건 (+ 연결 알림은 아래에서)
  const disIds: { id: number; rec: ScnRec; decision: string; spec: NonNullable<Scn['dis']>; reason: string; ownerKey: string | null; courseId: number }[] = [];
  for (const rec of recs.filter((x) => x.sc.dis)) {
    const spec = rec.sc.dis!;
    const v1 = rec.versions[0];
    const idx = rec.affectedIdx ?? 0;
    const spot = v1.plan!.spots[idx];
    const nm = spot.p.name;
    const v2 = rec.versions[1];
    let logId: number | null = null;
    if (spec.logChange) {
      const cur = spot.p.closeMin ?? 1260;
      logId = await ins(c, 'place_change_log', {
        place_id: spot.p.id,
        changed_by: mid(managerOf(seedById.get(spot.p.id)!)),
        change_reason: '영업시간 단축 운영',
        field_name: 'close_time',
        old_value: hhmm(Math.min(cur + 60, 1439)),
        new_value: hhmm(cur),
        changed_at: dtFromMs(nowMs - 3 * hourMs),
        review_status: 'applied',
      });
    }
    const reasonText: Record<string, string> = {
      weather: `오늘 ${hhmm(spot.start)} 무렵부터 강수 확률 80% 예보입니다. 야외 일정 「${nm}」을(를) 실내 대체안으로 바꿀 수 있어요.`,
      closure: `「${nm}」이(가) 임시 휴무로 등록되어 오늘 이용할 수 없습니다.`,
      traffic: `지하철 지연으로 「${nm}」 방향 이동 시간이 약 25분 늘어났습니다.`,
      booking: spec.decision === 'expired' ? `「${nm}」 예약이 취소되었습니다. 대체 제안 응답 시간이 지나 원래 코스를 유지합니다.` : `「${nm}」 예약이 만석으로 대기 중입니다. 대체 장소를 제안합니다.`,
      store_change: `매장이 「${nm}」의 영업시간을 변경했습니다. 마감이 ${hhmm(spot.p.closeMin ?? 1260)}로 앞당겨졌습니다.`,
      user_report: `사용자 신고: 「${nm}」이(가) ${spec.decision === 'pending' ? '현재 이용할 수 없다고 합니다 (unavailable).' : '문을 닫았다고 합니다 (closed).'}`,
    };
    const detected = capNow(spec.expired || spec.decision === 'expired' ? nowMs - r.float(26, 40) * hourMs : nowMs - r.float(20, 240) * 60_000);
    const decided = ['approved', 'rejected', 'freetime'].includes(spec.decision) ? capNow(detected + r.float(5, 30) * 60_000) : null;
    const id = await ins(c, 'disruption', {
      course_id: v1.courseId,
      disruption_type: spec.type,
      affected_spot_id: v1.spotIds[idx],
      reason: reasonText[spec.type],
      suggested_course_id: v2 ? v2.courseId : null,
      user_decision: spec.decision,
      source_log_id: logId,
      reported_by: spec.type === 'user_report' && rec.ownerKey ? mid(rec.ownerKey) : null,
      expires_at: spec.decision === 'expired' ? dtFromMs(nowMs - r.float(1, 5) * hourMs) : spec.decision === 'pending' ? dtFromMs(nowMs + r.float(1, 4) * hourMs) : null,
      detected_at: `${dtFromMs(detected)}.000`,
      notified_at: `${dtFromMs(detected + 20_000)}.000`,
      created_at: dtFromMs(detected),
      decided_at: decided ? dtFromMs(decided) : null,
    });
    disIds.push({ id, rec, decision: spec.decision, spec, reason: reasonText[spec.type], ownerKey: rec.ownerKey, courseId: v1.courseId });
  }
  if (tempRows.length) await bulk(c, 'place_temp_closure', ['place_id', 'closure_date', 'registered_at'], tempRows);

  // ---------------- 후기
  const used = new Set<string>();
  const comment = (slot: string, rating: number, name: string): string => {
    const pool = rating >= 4 ? SPOT_POS[slot] ?? SPOT_POS.act : rating === 3 ? SPOT_NEU : SPOT_NEG;
    for (let i = 0; i < 30; i++) {
      let t = r.pick(pool);
      if (i > 0 || r.chance(0.35)) t += ` ${r.pick(EXTRA)}`;
      if (i > 12) t = `${name}: ${t}`;
      if (!used.has(t)) {
        used.add(t);
        return t;
      }
    }
    const t = `${name} 방문 후기 ${used.size}`;
    used.add(t);
    return t;
  };
  const DUP = '정말 최고예요! 강력 추천합니다. 꼭 가보세요!!';
  used.add(DUP);
  const AD = '이 근처 가게 쿠폰 드립니다. 오픈채팅으로 연락 주세요.';
  let burstSeq = 0;
  const burstPlan: { st: ReviewRow['status']; rating: number; hoursAgo: number; ci: number; si: number }[] = [
    { st: 'normal', rating: 5, hoursAgo: 21, ci: 0, si: 0 },
    { st: 'normal', rating: 1, hoursAgo: 18, ci: 0, si: 1 },
    { st: 'held', rating: 5, hoursAgo: 15, ci: 1, si: 0 },
    { st: 'held', rating: 1, hoursAgo: 11, ci: 2, si: 0 },
    { st: 'held', rating: 5, hoursAgo: 7, ci: 3, si: 0 },
    { st: 'rejected', rating: 1, hoursAgo: 4, ci: 4, si: 0 },
    { st: 'normal', rating: 5, hoursAgo: 2, ci: 4, si: 1 },
  ];
  const burstRecs = recs.filter((x) => x.sc.special === 'burst');
  for (const rec of recs.filter((x) => x.sc.kind === 'completed' && x.ownerKey)) {
    const ver = curVer(rec)!;
    const plan = ver.plan!;
    const endMs = dateMs(rec.req.date) + plan.end * 60_000;
    const baseTime = () => capNow(endMs + r.float(20, 720) * 60_000);
    if (rec.sc.special === 'burst') {
      const ci = burstRecs.indexOf(rec);
      for (const b of burstPlan.filter((x) => x.ci === ci)) {
        const sp = plan.spots[b.si];
        reviews.push({ courseId: ver.courseId, placeId: sp.p.id, ownerKey: rec.ownerKey!, rating: b.rating, comment: comment(sp.p.slot, b.rating, sp.p.name), status: b.st, createdMs: capNow(Math.max(nowMs - b.hoursAgo * hourMs, endMs + 10 * 60_000)), category: sp.p.category, tag: `burst${burstSeq++}` });
      }
      const csat = [5, 1, 5, 1, 5][ci];
      courseReviews.push({ courseId: ver.courseId, ownerKey: rec.ownerKey!, sat: csat, route: csat === 5 ? 5 : 1, budget: csat === 5 ? 5 : 2, revisit: csat === 5, status: ci < 2 ? 'normal' : 'held', createdMs: capNow(nowMs - [21, 15, 11, 7, 2][ci] * hourMs + 5 * 60_000), tag: 'burst' });
      continue;
    }
    if (rec.sc.special === 'all1') {
      plan.spots.forEach((sp, i) => {
        reviews.push({ courseId: ver.courseId, placeId: sp.p.id, ownerKey: rec.ownerKey!, rating: 1, comment: i % 2 ? '기대 이하였어요.' + ` (${i + 1}번째)` : '다시는 안 갈 것 같아요.' + ` (${i + 1}번째)`, status: 'held', createdMs: baseTime(), category: sp.p.category, tag: 'all1' });
      });
      courseReviews.push({ courseId: ver.courseId, ownerKey: rec.ownerKey!, sat: 1, route: 2, budget: 1, revisit: false, status: 'held', createdMs: baseTime(), tag: 'all1' });
      continue;
    }
    let dupDone = false;
    plan.spots.forEach((sp, i) => {
      if (rec.sc.special !== 'dup1' && rec.sc.special !== 'dup2' && r.chance(0.05)) return; // 일부 장소는 평가하지 않음
      const latent = sp.p.quality + gauss(r) * 0.8;
      let rating = clamp(Math.round(latent), 1, 5);
      let cm: string | null = r.chance(0.78) ? comment(sp.p.slot, rating, sp.p.name) : null;
      let status: ReviewRow['status'] = 'normal';
      let tag: string | undefined;
      if ((rec.sc.special === 'dup1' || rec.sc.special === 'dup2') && !dupDone) {
        dupDone = true;
        rating = 5;
        cm = DUP;
        status = rec.sc.special === 'dup2' ? 'held' : 'normal';
        tag = rec.sc.special;
      }
      reviews.push({ courseId: ver.courseId, placeId: sp.p.id, ownerKey: rec.ownerKey!, rating, comment: cm, status, createdMs: rec.sc.special === 'dup2' ? capNow(endMs + 40 * hourMs > nowMs ? nowMs - 3 * hourMs : endMs + 40 * hourMs) : baseTime() + i * 60_000, category: sp.p.category, tag });
    });
    if (r.chance(0.82) || rec.sc.special) {
      const mine = reviews.filter((x) => x.courseId === ver.courseId);
      const avg = mine.length ? mine.reduce((a, b) => a + b.rating, 0) / mine.length : 3.5;
      const sat = clamp(Math.round(avg + gauss(r) * 0.4), 1, 5);
      const remain = 1 - plan.total / budgetTotal(rec.req);
      courseReviews.push({
        courseId: ver.courseId, ownerKey: rec.ownerKey!, sat, route: clamp(Math.round(sat + gauss(r) * 0.7), 1, 5),
        budget: clamp(Math.round(3 + remain * 4 + gauss(r) * 0.5), 1, 5), revisit: sat >= 4 ? r.chance(0.85) : r.chance(0.2),
        status: 'normal', createdMs: baseTime() + 10 * 60_000,
      });
    }
  }
  // 광고성 후기 2건은 반려
  const adCands = reviews.filter((x) => x.status === 'normal' && !x.tag && x.comment);
  for (const x of r.sample(adCands, 2)) {
    x.status = 'rejected';
    x.comment = AD;
    x.tag = 'ad';
  }
  await bulk(
    c,
    'spot_review',
    ['course_id', 'place_id', 'member_id', 'rating', 'comment', 'review_status', 'created_at'],
    reviews.map((x) => [x.courseId, x.placeId, mid(x.ownerKey), x.rating, x.comment, x.status, dtFromMs(x.createdMs)]),
  );
  await bulk(
    c,
    'course_review',
    ['course_id', 'member_id', 'satisfaction', 'route_satisfaction', 'budget_fit', 'revisit_intent', 'review_status', 'created_at'],
    courseReviews.map((x) => [x.courseId, mid(x.ownerKey), x.sat, x.route, x.budget, x.revisit, x.status, dtFromMs(x.createdMs)]),
  );
  const reviewIdOf = new Map<string, number>();
  for (const row of await rowsOf(c, `SELECT review_id, course_id, place_id, member_id FROM spot_review WHERE course_id IN ${inList(recs.flatMap((x) => x.versions.map((v) => v.courseId)))}`))
    reviewIdOf.set(`${row.course_id}:${row.place_id}:${row.member_id}`, row.review_id);
  const rid = (x: ReviewRow) => reviewIdOf.get(`${x.courseId}:${x.placeId}:${mid(x.ownerKey)}`)!;

  // ---------------- 취향 가중치
  const pref = new Map<string, Map<string, { cat: string; w: number }>>();
  const bump = (u: string, code: string, d: number) => {
    const m = pref.get(u) ?? new Map();
    const cat = (FOOD_CODES as readonly string[]).includes(code) ? 'food' : 'activity';
    const cur = m.get(code) ?? { cat, w: 1 };
    cur.w += d;
    m.set(code, cur);
    pref.set(u, m);
  };
  for (const rec of recs) if (rec.ownerKey) for (const code of rec.req.prefs) bump(rec.ownerKey, code, 0.25);
  for (const x of reviews) if (x.status === 'normal') bump(x.ownerKey, x.category, (x.rating - 3) * 0.3);
  const pw: unknown[][] = [];
  for (const [u, m] of pref) for (const [code, v] of m) pw.push([mid(u), v.cat, code, clamp(Math.round(v.w * 100) / 100, 0.2, 3), dtFromMs(nowMs - r.float(0.2, 5) * dayMs)]);
  await bulk(c, 'user_pref_weight', ['member_id', 'pref_category', 'pref_code', 'weight', 'updated_at'], pw);

  // ---------------- 알림
  const notes: unknown[][] = [];
  const noteCols = ['member_id', 'guest_token_hash', 'type', 'course_id', 'disruption_id', 'title', 'body', 'read_at', 'created_at'];
  const addNote = (rec: ScnRec, type: string, title: string, body: string, courseId: number, disruptionId: number | null, ms: number, read: boolean) => {
    const t = capNow(ms);
    notes.push([rec.ownerKey ? mid(rec.ownerKey) : null, rec.ownerKey ? null : rec.guestHash, type, courseId, disruptionId, title, body, read ? dtFromMs(Math.min(nowMs - 60_000, t + r.float(2, 90) * 60_000)) : null, `${dtFromMs(t)}.000`]);
  };
  for (const rec of recs) {
    const ver = rec.versions[rec.versions.length - 1];
    const cv = curVer(rec) ?? ver;
    if (rec.sc.kind === 'failed') addNote(rec, 'course_failed', '코스를 만들지 못했어요', `${rec.code} 생성에 실패했습니다. 입력한 조건은 그대로이니 다시 시도해 주세요.`, ver.courseId, null, ver.createdMs + 120_000, r.chance(0.3));
    else if (rec.sc.kind === 'generating') continue;
    else {
      addNote(rec, 'course_ready', '맞춤 하루코스가 완성되었어요', `${rec.code} · ${rec.req.date} ${REGIONS.find((g) => g.code === rec.region)!.short} 코스를 확인해 보세요.`, cv.courseId, null, cv.createdMs + 60_000, rec.sc.kind !== 'active' || r.chance(0.5));
      if (rec.sc.kind === 'completed' && !courseReviews.some((x) => x.courseId === cv.courseId) && r.chance(0.8))
        addNote(rec, 'review_request', '이용하신 코스는 어떠셨나요?', `${rec.code} 코스를 평가해 주시면 다음 추천에 반영돼요.`, cv.courseId, null, dateMs(rec.req.date) + 22 * hourMs, false);
    }
  }
  for (const rv of reservationIds) {
    const rec = rv.x.rec;
    const label = rv.status === 'confirmed' ? '예약이 확정되었어요 (시뮬레이션)' : rv.status === 'waiting' ? '예약 대기 중이에요 (시뮬레이션)' : rv.status === 'cancelled' ? '예약이 취소되었어요' : '예약 이용이 완료되었어요';
    addNote(rec, 'reservation', label, `${rv.x.ver.plan!.spots[rv.x.idx].p.name} ${rec.req.date} ${hhmm(rv.x.ver.plan!.spots[rv.x.idx].start)}, ${rec.req.party}명`, rv.x.ver.courseId, null, rv.x.ver.createdMs + 6 * hourMs, rv.status === 'completed' || r.chance(0.4));
  }
  const titleOf: Record<string, string> = { weather: '날씨 변동으로 코스 변경을 제안해요', closure: '방문 예정 장소가 휴무예요', traffic: '이동 시간이 늘어났어요', booking: '예약 상태가 바뀌었어요', store_change: '매장 정보가 변경되었어요', user_report: '신고가 접수되었어요' };
  for (const d of disIds) addNote(d.rec, 'disruption', titleOf[d.spec.type], d.reason, d.courseId, d.id, nowMs - r.float(15, 200) * 60_000, d.decision !== 'pending');
  await bulk(c, 'notification', noteCols, notes);

  // ---------------- 게이트 이벤트
  const gates: unknown[][] = [];
  const gcols = ['gate_code', 'related_entity_type', 'related_entity_id', 'member_id', 'status', 'trigger_reason', 'resolved_by', 'resolved_at', 'resolution_note', 'created_at'];
  const regionCounts = new Map((await rowsOf(c, 'SELECT region_code, active_place_count n FROM v_region_place_count')).map((x) => [x.region_code, Number(x.n)]));
  const g = (code: string, type: string, eid: number | null, member: string | null, st: 'triggered' | 'resolved' | 'rejected', reason: string, by: string | null, note: string | null, ago: number) => {
    const at = nowMs - ago * hourMs;
    gates.push([code, type, eid, member ? mid(member) : null, st, reason, st === 'triggered' ? null : by ? mid(by) : null, st === 'triggered' ? null : dtFromMs(at + r.float(5, 60) * 60_000), st === 'triggered' ? null : note, dtFromMs(at)]);
  };
  const shortNames = regFail.map((x) => x.short);
  regFail.forEach((x, i) => {
    const n = regionCounts.get(x.code) ?? 0;
    g('G0', 'region', null, HISTORY_USERS[i * 3 + 2], i === 2 ? 'triggered' : 'resolved', `${x.short} 활성 장소 ${n}곳으로 기준(30곳)에 미달합니다.`, null, '인근 지역 포함으로 진행', 24 * (i + 3));
  });
  g('G0', 'region', null, HISTORY_USERS[20], 'resolved', `${shortNames[0]} 활성 장소가 기준에 미달해 다른 지역을 선택했습니다.`, null, '지역 재선택', 24 * 9);
  const failedRecs = recs.filter((x) => x.sc.kind === 'failed' && x.ownerKey);
  failedRecs.forEach((x, i) => g('G1', 'course', x.versions[0].courseId, x.ownerKey, 'triggered', `코스 생성 실패: ${FAIL_REASONS[i % FAIL_REASONS.length]}`, null, null, 2 + i * 7));
  const retried = recs.filter((x) => x.sc.kind === 'active' && x.ownerKey).slice(0, 2);
  retried.forEach((x, i) => g('G1', 'course', x.versions[0].courseId, x.ownerKey, 'resolved', '날씨 정보 조회 실패로 생성이 중단되었습니다.', null, '재시도 후 정상 생성', 30 + i * 20));
  reservationIds.filter((x) => x.status === 'waiting' || x.status === 'cancelled').slice(0, 3).forEach((x, i) =>
    g('G2', 'reservation', x.id, x.x.rec.ownerKey, i === 0 ? 'triggered' : 'resolved', '예약 플랫폼(시뮬레이터) 연동 실패. 매장 연락처와 전화 예약을 안내했습니다.', null, '전화 예약으로 전환', 5 + i * 10));
  const held = (tag: string) => reviews.filter((x) => x.tag?.startsWith(tag));
  const burst = held('burst');
  burst.forEach((x, i) => {
    if (i < 2) return;
    const st = x.status === 'held' ? 'triggered' : x.status === 'rejected' ? 'rejected' : 'resolved';
    g('G3', 'spot_review', rid(x), x.ownerKey, st, '24시간 내 극단 별점(1 또는 5) 3회 이상 제출 (규칙 1)', st === 'rejected' ? 'admin2' : 'admin1', st === 'rejected' ? '반복 극단 별점으로 반려' : '검수 후 반영', 20 - i * 2);
  });
  const dup2 = held('dup2')[0];
  if (dup2) g('G3', 'spot_review', rid(dup2), dup2.ownerKey, 'triggered', '다른 평가와 동일한 후기 문구 (규칙 2)', null, null, 3);
  const all1 = held('all1')[0];
  if (all1) g('G3', 'course', all1.courseId, all1.ownerKey, 'triggered', '코스의 모든 평가 장소에 1점 (규칙 3)', null, null, 40);
  const storeSeeds = seeds.filter((p) => p.manager);
  const g4 = [
    ['store1', '종료 시간(10:00)이 시작 시간(18:00)보다 빠릅니다.', 'resolved'],
    ['store3', '평균 가격이 음수(-3000)입니다.', 'resolved'],
    ['store2', '브레이크타임 종료(14:00)가 시작(16:00)보다 빠릅니다.', 'triggered'],
  ] as const;
  g4.forEach(([who, reason, st], i) => {
    const p = storeSeeds.find((x) => x.manager === who)!;
    g('G4', 'place', placeId(p), who, st, reason, who, '올바른 값으로 재입력', 60 + i * 30);
  });
  await bulk(c, 'gate_event', gcols, gates);

  // ---------------- ACCOUNTS.md는 호출자가 쓴다 (장소 수 집계 반환)
  accountInfo.placeCounts = Object.fromEntries(['store1', 'store2', 'store3', 'store4', 'gov1', 'gov2'].map((k) => [k, seeds.filter((p) => p.owner === k).length]));
}

const accountInfo: { placeCounts: Record<string, number> } = { placeCounts: {} };
const roundTo5 = (n: number) => Math.max(500, Math.round(n / 500) * 500);

function rationale(region: string, req: Req, plan: Plan): string {
  const names = plan.spots.map((s) => s.p.name);
  const mood = req.mood ? MOOD_LABELS[req.mood] : '무난한';
  const travel = plan.legs.reduce((a, l) => a + l.minutes, 0);
  const tr = { walk: '도보', car: '자동차', public_transit: '대중교통' }[req.transport];
  return `${region}에서 ${mood} 분위기를 우선해 「${names[0]}」에서 시작하고 「${names[names.length - 1]}」로 마무리하는 ${plan.spots.length}곳 코스입니다. ${tr} 이동 합계 ${travel}분, 예상 비용 ${won(plan.total)}으로 예산 ${won(budgetTotal(req))} 안에 들어갑니다.`;
}

function slotOf(category: string) {
  return CATEGORIES[category]?.slot ?? 'act';
}

async function selfCheck(c: Conn, counts: Counts) {
  const q = async (sql: string) => Number((await rowsOf(c, sql))[0].n);
  const codes = inList(SEED_REGION_CODES, c);
  const min = Number((await rowsOf(c, "SELECT setting_value v FROM app_setting WHERE setting_key = 'g0.min_places'"))[0]?.v ?? 30);
  const checks: [string, number, number][] = [
    [`G0 통과 지역(활성 ${min}곳 이상) >= 5`, await q(`SELECT COUNT(*) n FROM v_region_place_count WHERE region_code IN ${codes} AND active_place_count >= ${min}`), 5],
    ['G0 미달 지역 >= 2', await q(`SELECT COUNT(*) n FROM v_region_place_count WHERE region_code IN ${codes} AND active_place_count < ${min}`), 2],
    ['장소 >= 200', counts.place, 200],
    ['예약 가능 장소 >= 40', await q(`SELECT COUNT(*) n FROM place p JOIN member m ON m.member_id = p.registered_by WHERE m.email LIKE '%@${SEED_DOMAIN}' AND p.booking_available = TRUE`), 40],
    ['정기 휴무 장소 >= 30', await q(`SELECT COUNT(DISTINCT w.place_id) n FROM place_weekly_closure w JOIN place p ON p.place_id = w.place_id JOIN member m ON m.member_id = p.registered_by WHERE m.email LIKE '%@${SEED_DOMAIN}'`), 30],
    ['예약 = 20', counts.reservation, 20],
    ['장소 후기 >= 150', counts.spot_review, 150],
    ['코스 후기 >= 30', counts.course_review, 30],
    ['변동 >= 10', counts.disruption, 10],
    ['검수 대기 가격 변경 >= 5', await q(`SELECT COUNT(*) n FROM place_change_log l JOIN member m ON m.member_id = l.changed_by WHERE m.email LIKE '%@${SEED_DOMAIN}' AND l.review_status = 'pending'`), 5],
    ['정상 적용 이력 >= 20', await q(`SELECT COUNT(*) n FROM place_change_log l JOIN member m ON m.member_id = l.changed_by WHERE m.email LIKE '%@${SEED_DOMAIN}' AND l.review_status = 'applied'`), 20],
    ['게이트 이벤트 >= 15', counts.gate_event, 15],
  ];
  console.log('\n[자체 점검]');
  for (const [name, v, need] of checks) console.log(`  ${v >= need ? 'OK  ' : 'WARN'} ${name} (실제 ${v})`);
}

// ---------------------------------------------------------------- 출력
function printSummary(counts: Counts) {
  const rows = Object.entries(counts);
  const w = Math.max(...rows.map(([k]) => k.length));
  console.log('\n[시드 행 수 요약]');
  for (const [k, n] of rows) console.log(`  ${k.padEnd(w)}  ${String(n).padStart(5)}`);
  console.log(`  ${'합계'.padEnd(w)}  ${String(rows.reduce((a, [, n]) => a + n, 0)).padStart(5)}`);
}

async function writeAccounts(file: string) {
  const roleKo: Record<string, string> = { admin: '운영자', store_admin: '제휴매장관리자', gov_admin: '지자체담당자', user: '일반 사용자' };
  const lines = [
    '# 시드 계정 목록',
    '',
    '`npx tsx src/db/seed.ts`가 만든 계정이다. 비밀번호는 `SEED_PASSWORD` 환경 변수(backend/.env)이며, 모든 계정이 같은 값을 argon2id로 해시해 쓴다. 저장소에는 비밀번호를 두지 않는다.',
    '',
    '| 이메일 | 역할 | 닉네임 | 상태 | 소속·담당 | 비고 |',
    '|---|---|---|---|---|---|',
  ];
  for (const a of ACCOUNTS) {
    const org = a.org ? ORGS.find((o) => o.key === a.org)!.name : '';
    const n = accountInfo.placeCounts[a.key];
    const scope = a.role === 'store_admin' || a.role === 'gov_admin' ? `${org}${n ? ` · 장소 ${n}곳` : ''}` : '';
    lines.push(`| ${emailOf(a.key)} | ${roleKo[a.role]} (${a.role}) | ${a.nickname} | ${a.status === 'active' ? '활성' : '비활성'} | ${scope} | ${a.note ?? ''} |`);
  }
  lines.push('', `총 ${ACCOUNTS.length}개 계정. 이메일 도메인 \`@${SEED_DOMAIN}\`가 시드 식별자이며 \`--reset\`은 이 도메인 회원과 그에 연결된 시드 행만 지운다.`, '');
  await writeFile(file, lines.join('\n'), 'utf8');
}

function printAccounts() {
  console.log('\n[계정 목록] (비밀번호: SEED_PASSWORD 환경 변수)');
  for (const a of ACCOUNTS) console.log(`  ${emailOf(a.key).padEnd(34)} ${a.role.padEnd(12)} ${a.nickname}${a.status === 'disabled' ? ' (비활성)' : ''}`);
}

async function main() {
  // 안전장치: 테스트 DB가 아니면 플래그 없이는 즉시 중단
  if (config.DB_NAME !== TEST_DB && !ALLOW_TEAM) fail(`DB_NAME=${config.DB_NAME} 은(는) ${TEST_DB} 가 아닙니다. 팀 DB에 시드하려면 --allow-team-db 를 지정하세요.`);
  if (!process.env.SEED_PASSWORD) fail('SEED_PASSWORD 환경 변수가 없습니다.');
  console.log(`[seed] 대상 DB: ${config.DB_HOST}:${config.DB_PORT}/${config.DB_NAME} ${config.DB_NAME === TEST_DB ? '(테스트 DB)' : '(팀 DB, --allow-team-db)'}${RESET ? ' --reset' : ''}`);
  const c = await pool.getConnection();
  try {
    await c.query("SET time_zone = '+09:00'");
    await c.beginTransaction();
    let scope = await loadScope(c);
    if (RESET) {
      const d = await resetSeed(c, scope);
      console.log('[seed] reset 삭제 행 수:', Object.entries(d).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(', ') || '없음');
      scope = await loadScope(c);
    } else if (scope.memberIds.length) {
      await c.rollback();
      console.log('[seed] 시드 데이터가 이미 있습니다. 변경 없이 종료합니다 (--reset으로 다시 만들 수 있습니다).');
      await c.beginTransaction();
      printSummary(await countSeed(c, scope));
      await c.rollback();
      printAccounts();
      return;
    }
    await build(c);
    await c.commit();
    scope = await loadScope(c);
    const counts = await countSeed(c, scope);
    printSummary(counts);
    await selfCheck(c, counts);
    printAccounts();
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seeds/ACCOUNTS.md');
    await writeAccounts(file);
    console.log(`\n[seed] 완료. 계정 표: ${file}`);
  } catch (e) {
    await c.rollback().catch(() => undefined);
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error('[seed] 실패:', e);
  process.exit(1);
});
