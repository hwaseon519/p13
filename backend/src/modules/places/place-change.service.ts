import { pool, exec, one, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getNumberSetting } from '../../db/settings.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { todayKst } from '../../lib/time.js';
import { assertG4 } from '../../gates/g4.js';
import { GateError } from '../../gates/GateError.js';
import { recordGate } from '../../gates/record.js';
import { notifyAffectedCourses, type PlaceChange } from './notify-affected.js';

export interface PlaceUpdateInput {
  changeReason: string;
  openTime?: string;
  closeTime?: string;
  breakStart?: string | null;
  breakEnd?: string | null;
  weeklyClosures?: number[];
  tempClosures?: string[];
  avgPrice?: number;
}

export interface UpdateResult {
  applied: PlaceChange[];
  /** 검수 대기로 기록하고 값은 적용하지 않은 변경 */
  pending: PlaceChange[];
}

const hhmm = (v: unknown) => (v == null ? null : String(v).slice(0, 5));
const list = (xs: (string | number)[]) => (xs.length ? [...new Set(xs)].sort().join(',') : null);

/**
 * FR-070~074: 매장 정보를 항목별로 기록하며 수정한다.
 * - G4(시간 순서, 가격 0 이상) 검증은 저장 전에 한다. 실패하면 아무것도 저장하지 않는다.
 * - 평균 가격이 `price.flag_up` 초과 인상 또는 `price.flag_down` 미만 인하이면 pending으로 기록하고 가격은 바꾸지 않는다.
 * - 적용된 변경은 활성 코스 소유자에게 알린다.
 */
export async function updatePlace(placeId: number, memberId: number, input: PlaceUpdateInput): Promise<UpdateResult> {
  const cur = await one(pool, 'SELECT * FROM place WHERE place_id = ?', [placeId]);
  if (!cur) throw new NotFoundError('매장을 찾을 수 없습니다');

  const touched = new Set<'openTime' | 'closeTime' | 'breakStart' | 'breakEnd' | 'avgPrice'>();
  for (const k of ['openTime', 'closeTime', 'breakStart', 'breakEnd', 'avgPrice'] as const) if (input[k] !== undefined) touched.add(k);
  const merged = {
    openTime: input.openTime !== undefined ? input.openTime : hhmm(cur.open_time),
    closeTime: input.closeTime !== undefined ? input.closeTime : hhmm(cur.close_time),
    breakStart: input.breakStart !== undefined ? input.breakStart : hhmm(cur.break_start),
    breakEnd: input.breakEnd !== undefined ? input.breakEnd : hhmm(cur.break_end),
    avgPrice: input.avgPrice !== undefined ? input.avgPrice : cur.avg_price == null ? null : Number(cur.avg_price),
  };
  await assertG4(merged, touched, { memberId, placeId });
  const today = todayKst();
  if (input.tempClosures?.some((d) => d < today)) {
    const reason = '임시휴무는 오늘 이후 날짜만 등록할 수 있습니다';
    const id = await recordGate({ gate: 'G4', entityType: 'place', entityId: placeId, memberId, reason });
    throw new GateError({ gate: 'G4', reason, releaseActor: 'store_admin', nextActions: ['fix_input'] }, { fields: { tempClosures: reason }, gateEventId: id });
  }

  const up = await getNumberSetting('price.flag_up');
  const down = await getNumberSetting('price.flag_down');

  const result = await withTransaction(async (c) => {
    await one(c, 'SELECT place_id FROM place WHERE place_id = ? FOR UPDATE', [placeId]);
    const applied: PlaceChange[] = [];
    const pending: PlaceChange[] = [];
    const log = async (field: string, oldV: string | null, newV: string | null, status: 'applied' | 'pending') => {
      const r = await exec(
        c,
        `INSERT INTO place_change_log (place_id, changed_by, change_reason, field_name, old_value, new_value, review_status) VALUES (?,?,?,?,?,?,?)`,
        [placeId, memberId, input.changeReason, field, oldV, newV, status],
      );
      (status === 'applied' ? applied : pending).push({ field, oldValue: oldV, newValue: newV, logId: r.insertId });
    };
    const col = async (column: string, field: string, oldV: string | null, newV: string | null) => {
      if (oldV === newV) return;
      await exec(c, `UPDATE place SET ${column} = ? WHERE place_id = ?`, [newV, placeId]);
      await log(field, oldV, newV, 'applied');
    };

    if (input.openTime !== undefined) await col('open_time', 'open_time', hhmm(cur.open_time), input.openTime);
    if (input.closeTime !== undefined) await col('close_time', 'close_time', hhmm(cur.close_time), input.closeTime);
    if (input.breakStart !== undefined) await col('break_start', 'break_start', hhmm(cur.break_start), input.breakStart);
    if (input.breakEnd !== undefined) await col('break_end', 'break_end', hhmm(cur.break_end), input.breakEnd);

    if (input.weeklyClosures) {
      const old = await query<{ day_of_week: number }>(c, 'SELECT day_of_week FROM place_weekly_closure WHERE place_id = ?', [placeId]);
      const oldV = list(old.map((r) => r.day_of_week));
      const newV = list(input.weeklyClosures);
      if (oldV !== newV) {
        await exec(c, 'DELETE FROM place_weekly_closure WHERE place_id = ?', [placeId]);
        for (const d of new Set(input.weeklyClosures)) await exec(c, 'INSERT INTO place_weekly_closure (place_id, day_of_week) VALUES (?,?)', [placeId, d]);
        await log('weekly_closures', oldV, newV, 'applied');
      }
    }

    if (input.tempClosures) {
      // 오늘 이후의 임시휴무를 등록한 목록으로 바꾼다. 지난 날짜는 이력으로 남긴다.
      const old = await query<{ closure_date: string }>(c, 'SELECT closure_date FROM place_temp_closure WHERE place_id = ? AND closure_date >= ?', [placeId, today]);
      const oldV = list(old.map((r) => String(r.closure_date).slice(0, 10)));
      const newV = list(input.tempClosures);
      if (oldV !== newV) {
        await exec(c, 'DELETE FROM place_temp_closure WHERE place_id = ? AND closure_date >= ?', [placeId, today]);
        for (const d of new Set(input.tempClosures)) await exec(c, 'INSERT INTO place_temp_closure (place_id, closure_date) VALUES (?,?)', [placeId, d]);
        await log('temp_closures', oldV, newV, 'applied');
      }
    }

    if (input.avgPrice !== undefined) {
      const oldP = cur.avg_price == null ? null : Number(cur.avg_price);
      const newP = input.avgPrice;
      if (oldP !== newP) {
        const rate = oldP ? Math.round(((newP - oldP) / oldP) * 1e9) / 1e9 : 0;
        const flagged = rate > up || rate < down;
        // 새 요청이 들어오면 이전 검수 대기는 대체된 것으로 닫는다
        await exec(
          c,
          `UPDATE place_change_log SET review_status = 'rejected', reviewed_at = CURRENT_TIMESTAMP, review_note = '새 가격 요청으로 대체됨'
            WHERE place_id = ? AND field_name = 'avg_price' AND review_status = 'pending'`,
          [placeId],
        );
        if (flagged) await log('avg_price', oldP == null ? null : String(oldP), String(newP), 'pending');
        else {
          await exec(c, 'UPDATE place SET avg_price = ? WHERE place_id = ?', [newP, placeId]);
          await log('avg_price', oldP == null ? null : String(oldP), String(newP), 'applied');
        }
      }
    }

    if (!applied.length && !pending.length) throw new ValidationError('변경된 항목이 없습니다', { _: '변경된 항목이 없습니다' });
    if (applied.length) await exec(c, 'UPDATE place SET updated_at = CURRENT_TIMESTAMP WHERE place_id = ?', [placeId]);
    return { applied, pending };
  });

  if (result.applied.length) await notifyAffectedCourses(placeId, result.applied);
  return result;
}
