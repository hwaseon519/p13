import cron from 'node-cron';
import { pool, query, exec } from '../db/pool.js';
import { nowKst } from '../modules/courses/context.js';
import { notifyAffectedCourses } from '../modules/places/notify-affected.js';
import { withJobLock } from './index.js';

/**
 * FR-077: 종료일 다음 날부터 기간 한정 행사를 추천 후보에서 뺀다(is_active=false).
 * 해당 장소를 포함한 활성 코스 소유자에게는 알린다. 비활성화한 장소 수를 돌려준다.
 */
export async function expireEvents(now: Date = new Date()): Promise<number> {
  const today = nowKst(now).date;
  const rows = await query<{ place_id: number }>(pool, 'SELECT place_id FROM place WHERE is_active = TRUE AND event_end IS NOT NULL AND event_end < ?', [today]);
  for (const r of rows) {
    const res = await exec(pool, 'UPDATE place SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE place_id = ? AND is_active = TRUE', [r.place_id]);
    if (res.affectedRows) await notifyAffectedCourses(r.place_id, [{ field: 'is_active', oldValue: '1', newValue: '0' }]);
  }
  return rows.length;
}

/** 매일 0시(KST) 행사 종료 처리. DB 잠금으로 한 인스턴스에서만 돈다 (R10). */
export function startEventExpiryJob(log = console.log): void {
  cron.schedule('0 0 * * *', () => void withJobLock('event-expiry', () => expireEvents()).then((n) => n && log(`[jobs] 종료된 행사 ${n}건 비활성화`)).catch(console.error), { timezone: 'Asia/Seoul' });
}
