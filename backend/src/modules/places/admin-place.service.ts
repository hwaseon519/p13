/**
 * 2차 R2-12 (FR-321~327): 운영자의 장소 등록·수정·비활성화·휴무 관리.
 * - 소속 없는 장소(source_type='admin')를 등록할 수 있다. 중복 판정은 1차 FR-076 규칙(findDuplicates).
 * - 운영자 수정은 검수 없이 바로 적용하고(applied) place_change_log에 항목별로 남긴다.
 * - 영업시간·휴무·가격·운영 여부가 바뀌면 1차 영향 코스 알림을 그대로 쓴다.
 * - 삭제는 비활성화(is_active=FALSE)다. 지난 코스와 평가는 그대로 남는다.
 */
import { pool, exec, one, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { GateError } from '../../gates/GateError.js';
import { recordGate } from '../../gates/record.js';
import { todayKst } from '../../lib/time.js';
import { CATEGORIES } from '../courses/catalog.js';
import { findDuplicates } from './duplicate.js';
import { loadPlaceView, loadPlaceViews } from './place-view.js';
import { notifyAffectedCourses, type PlaceChange } from './notify-affected.js';
import { COLUMN_OF, placeValueFields, type AdminPlaceInput, type AdminPlacePatch } from './place-validate.js';

const NOTIFY_FIELDS = new Set(['open_time', 'close_time', 'break_start', 'break_end', 'avg_price', 'weekly_closures', 'temp_closures', 'is_active', 'event_end']);
const hm = (v: unknown) => (v == null ? null : String(v).slice(0, 5));

/** 값 오류는 1차와 같은 G4 형식(409, gate G4, 항목별 fields)으로 돌려준다 */
async function throwFields(fields: Record<string, string>, memberId: number, placeId: number | null) {
  const first = Object.values(fields)[0];
  if (!first) return;
  const id = await recordGate({ gate: 'G4', entityType: 'place', entityId: placeId, memberId, reason: first });
  throw new GateError({ gate: 'G4', reason: first, releaseActor: 'admin', nextActions: ['fix_input'] } as any, { fields, gateEventId: id });
}

export async function assertDistrict(regionCode: string) {
  const r = await one(pool, "SELECT region_code FROM region WHERE region_code = ? AND level = 'district'", [regionCode]);
  if (!r) throw new ValidationError('시·군·구 지역을 선택해 주세요', { regionCode: '시·군·구 지역을 선택해 주세요' });
}

export async function insertPlace(c: any, b: Omit<AdminPlaceInput, 'mergeInto' | 'forceSeparate'>, memberId: number, sourceType: 'admin' | 'government' | 'tourapi', organizationId: number | null = null) {
  const r = await exec(
    c,
    `INSERT INTO place (name, category, region_code, organization_id, address, latitude, longitude, avg_price, open_time, close_time,
        break_start, break_end, avg_stay_minutes, indoor_outdoor, parking_available, booking_available, phone, description, mood_tags,
        photo_url, photo_source, photo_license, source_type, registered_by, is_active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,TRUE)`,
    [
      b.name, b.category, b.regionCode, organizationId, b.address, b.lat, b.lng, b.avgPrice ?? 0, b.openTime ?? null, b.closeTime ?? null,
      b.breakStart ?? null, b.breakEnd ?? null, b.avgStayMinutes ?? CATEGORIES[b.category]?.defaultStay ?? null, b.indoorOutdoor,
      b.parkingAvailable ?? null, b.bookingAvailable ?? null, b.phone ?? null, b.description ?? null, b.moodTags ?? null,
      b.photoUrl ?? null, b.photoUrl ? b.photoSource ?? null : null, b.photoUrl ? b.photoLicense ?? null : null, sourceType, memberId,
    ],
  );
  await exec(
    c,
    `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,NULL,?, 'applied')`,
    [r.insertId, memberId, sourceType === 'admin' ? '운영자 등록' : '일괄 등록', 'created', b.name.slice(0, 200)],
  );
  return r.insertId as number;
}

export async function createAdminPlace(memberId: number, b: AdminPlaceInput): Promise<{ created: boolean; placeId: number }> {
  await assertDistrict(b.regionCode);
  const touched = new Set(Object.keys(b).filter((k) => (b as any)[k] != null));
  await throwFields(placeValueFields(b, touched), memberId, null);

  const dups = await findDuplicates({ regionCode: b.regionCode, name: b.name, lat: b.lat, lng: b.lng });
  if (dups.length && !b.forceSeparate && !b.mergeInto) {
    const views = await loadPlaceViews(dups);
    throw new ConflictError('DUPLICATE_PLACE', '같은 이름과 위치의 장소가 이미 있습니다. 병합하거나 별도로 등록해 주세요', {
      existing: views[0],
      candidates: views,
      nextActions: ['merge', 'separate'],
    });
  }
  if (b.mergeInto) {
    if (!dups.includes(b.mergeInto)) throw new ValidationError('병합할 장소를 선택해 주세요', { mergeInto: '중복으로 확인된 장소 중에서 선택해 주세요' });
    // 병합: 비어 있는 항목만 채운다 (1차 지자체 병합과 같은 원칙)
    const cur = await one(pool, 'SELECT * FROM place WHERE place_id = ?', [b.mergeInto]);
    const fill: AdminPlacePatch = { changeReason: '운영자 등록 정보 병합' };
    for (const k of ['description', 'openTime', 'closeTime', 'breakStart', 'breakEnd', 'phone', 'moodTags', 'photoUrl', 'photoSource', 'photoLicense'] as const) {
      const col = COLUMN_OF[k];
      if ((cur![col] == null || cur![col] === '') && b[k] != null) (fill as any)[k] = b[k];
    }
    if (Object.keys(fill).length > 1) await updateAdminPlace(memberId, b.mergeInto, fill, { allowEmpty: true });
    return { created: false, placeId: b.mergeInto };
  }
  const placeId = await withTransaction((c) => insertPlace(c, b, memberId, 'admin'));
  return { created: true, placeId };
}

export async function updateAdminPlace(memberId: number, placeId: number, b: AdminPlacePatch, opts: { allowEmpty?: boolean } = {}) {
  const cur = await one(pool, 'SELECT * FROM place WHERE place_id = ?', [placeId]);
  if (!cur) throw new NotFoundError('장소를 찾을 수 없습니다');
  if (b.regionCode) await assertDistrict(b.regionCode);
  const touched = new Set(Object.keys(b).filter((k) => k !== 'changeReason' && (b as any)[k] !== undefined));
  const curVal = (k: string) => {
    const v = cur[COLUMN_OF[k]];
    if (['openTime', 'closeTime', 'breakStart', 'breakEnd'].includes(k)) return hm(v);
    if (['lat', 'lng', 'avgPrice', 'avgStayMinutes'].includes(k)) return v == null ? null : Number(v);
    if (['parkingAvailable', 'bookingAvailable'].includes(k)) return v == null ? null : !!v;
    return v ?? null;
  };
  const merged: any = {};
  for (const k of Object.keys(COLUMN_OF)) merged[k] = (b as any)[k] !== undefined ? (b as any)[k] : curVal(k);
  await throwFields(placeValueFields(merged, touched), memberId, placeId);

  const changes = await withTransaction(async (c) => {
    await one(c, 'SELECT place_id FROM place WHERE place_id = ? FOR UPDATE', [placeId]);
    const out: PlaceChange[] = [];
    for (const k of touched) {
      const oldV = curVal(k);
      const newV = (b as any)[k] ?? null;
      if (oldV === newV || String(oldV ?? '') === String(newV ?? '')) continue;
      const col = COLUMN_OF[k];
      await exec(c, `UPDATE place SET ${col} = ? WHERE place_id = ?`, [newV, placeId]);
      const sOld = oldV == null ? null : String(oldV).slice(0, 200);
      const sNew = newV == null ? null : String(newV).slice(0, 200);
      const r = await exec(
        c,
        `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,?,?, 'applied')`,
        [placeId, memberId, b.changeReason, col, sOld, sNew],
      );
      out.push({ field: col, oldValue: sOld, newValue: sNew, logId: r.insertId });
    }
    if (!out.length && !opts.allowEmpty) throw new ValidationError('변경된 항목이 없습니다', { _: '변경된 항목이 없습니다' });
    if (out.length) await exec(c, 'UPDATE place SET updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [placeId]);
    return out;
  });
  const notified = await notifyAffectedCourses(placeId, changes.filter((x) => NOTIFY_FIELDS.has(x.field)));
  return { changes, notifiedCourses: notified };
}

export async function setPlaceActive(memberId: number, placeId: number, active: boolean, changeReason: string) {
  const cur = await one(pool, 'SELECT is_active FROM place WHERE place_id = ?', [placeId]);
  if (!cur) throw new NotFoundError('장소를 찾을 수 없습니다');
  if (!!cur.is_active === active) return { changes: [], notifiedCourses: 0 };
  const change = await withTransaction(async (c) => {
    await exec(c, 'UPDATE place SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [active, placeId]);
    const r = await exec(
      c,
      `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?, 'is_active', ?, ?, 'applied')`,
      [placeId, memberId, changeReason, cur.is_active ? '1' : '0', active ? '1' : '0'],
    );
    return { field: 'is_active', oldValue: cur.is_active ? '1' : '0', newValue: active ? '1' : '0', logId: r.insertId };
  });
  const notified = await notifyAffectedCourses(placeId, [change]);
  return { changes: [change], notifiedCourses: notified };
}

const list = (xs: (string | number)[]) => (xs.length ? [...new Set(xs)].sort().join(',') : null);

export async function setPlaceClosures(memberId: number, placeId: number, b: { weeklyDays?: number[]; tempDates?: string[]; changeReason: string }) {
  const cur = await one(pool, 'SELECT place_id FROM place WHERE place_id = ?', [placeId]);
  if (!cur) throw new NotFoundError('장소를 찾을 수 없습니다');
  const today = todayKst();
  if (b.tempDates?.some((d) => d < today)) await throwFields({ tempDates: '임시휴무는 오늘 이후 날짜만 등록할 수 있습니다' }, memberId, placeId);
  const changes = await withTransaction(async (c) => {
    const out: PlaceChange[] = [];
    const log = async (field: string, oldV: string | null, newV: string | null) => {
      const r = await exec(
        c,
        `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,?,?, 'applied')`,
        [placeId, memberId, b.changeReason, field, oldV, newV],
      );
      out.push({ field, oldValue: oldV, newValue: newV, logId: r.insertId });
    };
    if (b.weeklyDays) {
      const old = await query<{ day_of_week: number }>(c, 'SELECT day_of_week FROM place_weekly_closure WHERE place_id = ?', [placeId]);
      const oldV = list(old.map((r) => r.day_of_week));
      const newV = list(b.weeklyDays);
      if (oldV !== newV) {
        await exec(c, 'DELETE FROM place_weekly_closure WHERE place_id = ?', [placeId]);
        for (const d of new Set(b.weeklyDays)) await exec(c, 'INSERT INTO place_weekly_closure (place_id, day_of_week) VALUES (?,?)', [placeId, d]);
        await log('weekly_closures', oldV, newV);
      }
    }
    if (b.tempDates) {
      const old = await query<{ closure_date: string }>(c, 'SELECT closure_date FROM place_temp_closure WHERE place_id = ? AND closure_date >= ?', [placeId, today]);
      const oldV = list(old.map((r) => String(r.closure_date).slice(0, 10)));
      const newV = list(b.tempDates);
      if (oldV !== newV) {
        await exec(c, 'DELETE FROM place_temp_closure WHERE place_id = ? AND closure_date >= ?', [placeId, today]);
        for (const d of new Set(b.tempDates)) await exec(c, 'INSERT INTO place_temp_closure (place_id, closure_date) VALUES (?,?)', [placeId, d]);
        await log('temp_closures', oldV, newV);
      }
    }
    if (out.length) await exec(c, 'UPDATE place SET updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [placeId]);
    return out;
  });
  const notified = await notifyAffectedCourses(placeId, changes);
  return { changes, notifiedCourses: notified };
}

/** 관리자 목록: 지역·업종·이름·활성 필터, 20개씩 */
export async function searchAdminPlaces(f: { region?: string; category?: string; q?: string; active?: boolean; page: number }) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.region) where.push('p.region_code = ?') && args.push(f.region);
  if (f.category) where.push('p.category = ?') && args.push(f.category);
  if (f.q) where.push('p.name LIKE ?') && args.push(`%${f.q}%`);
  if (f.active !== undefined) where.push('p.is_active = ?') && args.push(f.active);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await one<{ n: number }>(pool, `SELECT COUNT(*) AS n FROM place p ${w}`, args);
  const rows = await query<{ place_id: number }>(pool, `SELECT p.place_id FROM place p ${w} ORDER BY p.place_id DESC LIMIT 20 OFFSET ?`, [...args, (f.page - 1) * 20]);
  return { items: await adminPlaceViews(rows.map((r) => r.place_id)), total: Number(total?.n ?? 0), page: f.page, pageSize: 20 };
}

export async function adminPlaceViews(ids: number[]) {
  if (!ids.length) return [];
  const views = await loadPlaceViews(ids);
  const extra = await query(
    pool,
    `SELECT p.place_id, p.source_type, p.region_code, r.name AS region_name, o.name AS org_name, p.avg_stay_minutes, p.mood_tags,
            p.photo_url, p.photo_source, p.photo_license, p.updated_at
       FROM place p JOIN region r ON r.region_code = p.region_code LEFT JOIN organization o ON o.organization_id = p.organization_id
      WHERE p.place_id IN (?)`,
    [ids],
  );
  return views.map((v) => {
    const e = extra.find((x) => x.place_id === v.placeId);
    return {
      ...v,
      regionCode: e?.region_code,
      regionName: e?.region_name,
      sourceType: e?.source_type,
      organizationName: e?.org_name ?? null,
      avgStayMinutes: e?.avg_stay_minutes ?? null,
      moodTags: e?.mood_tags ?? null,
      photoUrl: e?.photo_url ?? null,
      photoSource: e?.photo_source ?? null,
      photoLicense: e?.photo_license ?? null,
      updatedAt: e?.updated_at ?? null,
      active: v.isActive,
    };
  });
}
export const adminPlaceView = async (id: number) => (await adminPlaceViews([id]))[0] ?? null;
export { loadPlaceView };
