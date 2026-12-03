import { z } from 'zod';
import { pool, exec, one, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { CATEGORIES } from '../courses/catalog.js';
import { ConflictError, ForbiddenError, ValidationError } from '../../lib/errors.js';
import { g4Fields } from '../../gates/g4.js';
import type { AuthMember } from '../../middleware/auth.js';
import { findDuplicates } from './duplicate.js';
import { notifyAffectedCourses, type PlaceChange } from './notify-affected.js';
import { loadPlaceView, loadPlaceViews } from './place-view.js';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간 형식은 HH:MM 입니다');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜 형식은 YYYY-MM-DD 입니다');
const req = (label: string) => ({ required_error: `${label}을(를) 입력해 주세요`, invalid_type_error: `${label}을(를) 확인해 주세요` });

/** FR-075: 장소명, 위치, 업종, 실내외, 설명, 영업시간, 행사 기간. 위치는 주소와 좌표로 받는다. */
export const govPlaceSchema = z.object({
  name: z.string(req('장소명')).trim().min(1, '장소명을 입력해 주세요').max(100),
  address: z.string(req('주소')).trim().min(1, '주소를 입력해 주세요').max(300),
  latitude: z.number(req('위도')).min(-90).max(90),
  longitude: z.number(req('경도')).min(-180).max(180),
  category: z.string(req('업종')).refine((c) => c in CATEGORIES, '알 수 없는 업종입니다'),
  indoorOutdoor: z.enum(['indoor', 'outdoor', 'both'], { errorMap: () => ({ message: '실내/실외를 선택해 주세요' }) }),
  description: z.string().trim().max(2000).optional(),
  openTime: hhmm.optional(),
  closeTime: hhmm.optional(),
  eventStart: date.optional(),
  eventEnd: date.optional(),
  avgPrice: z.number().finite().optional(),
  phone: z.string().trim().max(20).optional(),
  regionCode: z.string().max(20).optional(),
  duplicateResolution: z.enum(['merge', 'separate']).optional(),
  mergeTargetPlaceId: z.number().int().positive().optional(),
});
export type GovPlaceInput = z.infer<typeof govPlaceSchema>;

export async function listGovPlaces(member: AuthMember) {
  if (!member.organizationId) return [];
  const rows = await query<{ place_id: number }>(pool, `SELECT place_id FROM place WHERE organization_id = ? AND source_type = 'government' ORDER BY place_id DESC`, [member.organizationId]);
  return loadPlaceViews(rows.map((r) => r.place_id));
}

function validateExtra(b: GovPlaceInput): void {
  const fields: Record<string, string> = {
    ...g4Fields({ openTime: b.openTime ?? null, closeTime: b.closeTime ?? null, avgPrice: b.avgPrice ?? null }, new Set(['openTime', 'closeTime', 'avgPrice'])),
  };
  if ((b.eventStart == null) !== (b.eventEnd == null)) fields[b.eventStart ? 'eventEnd' : 'eventStart'] = '행사 시작일과 종료일을 함께 입력해 주세요';
  else if (b.eventStart && b.eventEnd && b.eventStart > b.eventEnd) fields.eventEnd = '행사 종료일은 시작일보다 빠를 수 없습니다';
  if (Object.keys(fields).length) throw new ValidationError('입력값을 확인해 주세요', fields);
}

/**
 * FR-075, FR-076: 관광 정보를 등록한다. 같은 지역에서 이름과 위치가 같은 장소가 있으면 409 DUPLICATE_PLACE로
 * 기존 정보를 돌려주고, duplicateResolution(merge|separate)으로 다시 요청하면 처리한다.
 * 광고 표시 없이 일반 장소와 같은 기준으로 후보가 된다 (FR-078).
 * 반환: created=true면 새 장소(201), false면 기존 장소에 병합(200).
 */
export async function registerGovPlace(member: AuthMember, b: GovPlaceInput): Promise<{ created: boolean; placeId: number }> {
  if (!member.organizationId) throw new ForbiddenError('소속 기관이 없는 계정입니다');
  const org = await one(pool, 'SELECT organization_id, region_code FROM organization WHERE organization_id = ?', [member.organizationId]);
  if (!org) throw new ForbiddenError('소속 기관을 찾을 수 없습니다');
  validateExtra(b);
  const regionCode = b.regionCode ?? org.region_code;
  if (!regionCode) throw new ValidationError('지역을 입력해 주세요', { regionCode: '지역을 입력해 주세요' });
  const region = await one(pool, 'SELECT region_code FROM region WHERE region_code = ?', [regionCode]);
  if (!region) throw new ValidationError('존재하지 않는 지역입니다', { regionCode: '존재하지 않는 지역입니다' });

  const dups = await findDuplicates({ regionCode, name: b.name, lat: b.latitude, lng: b.longitude });
  if (dups.length && !b.duplicateResolution) {
    const views = await loadPlaceViews(dups);
    throw new ConflictError('DUPLICATE_PLACE', '같은 이름과 위치의 장소가 이미 있습니다. 병합하거나 별도로 등록해 주세요', {
      existing: views[0],
      candidates: views,
      nextActions: ['merge', 'separate'],
    });
  }

  if (dups.length && b.duplicateResolution === 'merge') {
    const target = b.mergeTargetPlaceId ?? (dups.length === 1 ? dups[0] : null);
    if (!target || !dups.includes(target)) throw new ValidationError('병합할 장소를 선택해 주세요', { mergeTargetPlaceId: '중복으로 확인된 장소 중에서 선택해 주세요' });
    await mergeInto(member, target, b);
    return { created: false, placeId: target };
  }

  const r = await exec(
    pool,
    `INSERT INTO place (name, category, region_code, organization_id, address, latitude, longitude, avg_price, open_time, close_time,
        avg_stay_minutes, indoor_outdoor, phone, description, source_type, registered_by, event_start, event_end, is_active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'government',?,?,?,TRUE)`,
    [
      b.name, b.category, regionCode, member.organizationId, b.address, b.latitude, b.longitude, b.avgPrice ?? 0,
      b.openTime ?? null, b.closeTime ?? null, CATEGORIES[b.category]?.defaultStay ?? null, b.indoorOutdoor, b.phone ?? null,
      b.description ?? null, member.id, b.eventStart ?? null, b.eventEnd ?? null,
    ],
  );
  return { created: true, placeId: r.insertId };
}

/** 병합: 기존 장소의 비어 있는 항목만 채운다. 기존 값(특히 매장이 직접 입력한 영업정보)은 덮어쓰지 않는다. 채운 항목은 이력에 남긴다. */
async function mergeInto(member: AuthMember, placeId: number, b: GovPlaceInput): Promise<void> {
  const changes = await withTransaction(async (c) => {
    const cur = await one(c, 'SELECT * FROM place WHERE place_id = ? FOR UPDATE', [placeId]);
    const out: PlaceChange[] = [];
    const fill = async (column: string, field: string, current: unknown, value: string | null | undefined) => {
      if (value == null || (current != null && current !== '')) return;
      await exec(c, `UPDATE place SET ${column} = ? WHERE place_id = ?`, [value, placeId]);
      const r = await exec(
        c,
        `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,?,?, 'applied')`,
        [placeId, member.id, '지자체 등록 정보 병합', field, null, value.slice(0, 200)],
      );
      out.push({ field, oldValue: null, newValue: value.slice(0, 200), logId: r.insertId });
    };
    await fill('description', 'description', cur!.description, b.description);
    await fill('open_time', 'open_time', cur!.open_time, b.openTime);
    await fill('close_time', 'close_time', cur!.close_time, b.closeTime);
    await fill('event_start', 'event_start', cur!.event_start, b.eventStart);
    await fill('event_end', 'event_end', cur!.event_end, b.eventEnd);
    await fill('phone', 'phone', cur!.phone, b.phone);
    if (out.length) await exec(c, 'UPDATE place SET updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [placeId]);
    return out;
  });
  const hoursOnly = changes.filter((x) => ['open_time', 'close_time', 'event_end'].includes(x.field));
  if (hoursOnly.length) await notifyAffectedCourses(placeId, hoursOnly);
}

export const govPlaceView = loadPlaceView;
