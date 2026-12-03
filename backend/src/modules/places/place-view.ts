import { pool, query } from '../../db/pool.js';
import { loadPlaces, placeSummary, staleCutoff } from '../courses/planner.js';
import { todayKst } from '../../lib/time.js';

/** contracts Place: 매장·지자체 화면용. 광고 표시 필드는 두지 않는다 (FR-078). */
export async function loadPlaceViews(ids: number[]) {
  if (!ids.length) return [];
  const places = await loadPlaces(ids);
  const cutoff = await staleCutoff();
  const weekly = await query<{ place_id: number; day_of_week: number }>(pool, 'SELECT place_id, day_of_week FROM place_weekly_closure WHERE place_id IN (?) ORDER BY day_of_week', [ids]);
  const temp = await query<{ place_id: number; closure_date: string }>(
    pool,
    'SELECT place_id, closure_date FROM place_temp_closure WHERE place_id IN (?) AND closure_date >= ? ORDER BY closure_date',
    [ids, todayKst()],
  );
  const pending = await query<{ place_id: number; new_value: string }>(
    pool,
    `SELECT place_id, new_value FROM place_change_log WHERE place_id IN (?) AND field_name = 'avg_price' AND review_status = 'pending' ORDER BY log_id`,
    [ids],
  );
  const raw = await query(pool, 'SELECT place_id, break_start, break_end FROM place WHERE place_id IN (?)', [ids]);
  return ids
    .map((id) => {
      const p = places.get(id);
      if (!p) return null;
      const r = raw.find((x) => x.place_id === id);
      const pend = pending.filter((x) => x.place_id === id).pop();
      return {
        ...placeSummary(p, cutoff),
        breakStart: r?.break_start ? String(r.break_start).slice(0, 5) : null,
        breakEnd: r?.break_end ? String(r.break_end).slice(0, 5) : null,
        weeklyClosures: weekly.filter((x) => x.place_id === id).map((x) => x.day_of_week),
        tempClosures: temp.filter((x) => x.place_id === id).map((x) => String(x.closure_date).slice(0, 10)),
        pendingPrice: pend ? Number(pend.new_value) : null,
        eventStart: p.eventStart ? String(p.eventStart).slice(0, 10) : null,
        eventEnd: p.eventEnd ? String(p.eventEnd).slice(0, 10) : null,
        isActive: p.isActive,
        phone: p.phone,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export const loadPlaceView = async (id: number) => (await loadPlaceViews([id]))[0] ?? null;
