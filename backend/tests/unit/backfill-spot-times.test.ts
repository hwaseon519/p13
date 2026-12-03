import { describe, it, expect, beforeAll } from 'vitest';
import { pool, exec, query } from '../../src/db/pool.js';
import { loginAs, makeRichRegion, resetDb } from '../helpers.js';
import { createCourse } from '../helpers-b.js';
import { backfillSpotTimes } from '../../scripts/backfill-spot-times.js';

/** 2차 T028 (R2-5 · FR-251 / data-model §2.3, RG-26): NULL 행만 채우고 다른 값은 그대로, 두 번 실행해도 같다 */
beforeAll(async () => {
  await resetDb();
  await makeRichRegion('T01', 36);
});

describe('backfill-spot-times', () => {
  it('NULL 행만 채우고 멱등이다', async () => {
    const u = await loginAs('user');
    const a = await createCourse(u.agent, 'T01');
    const b = await createCourse(u.agent, 'T01');
    const ids = a.spots.map((s: any) => s.spotId);
    const before = await query(pool, 'SELECT * FROM course_spot WHERE spot_id IN (?) ORDER BY spot_id', [ids]);
    await exec(pool, 'UPDATE course_spot SET arrive_time = NULL, start_time = NULL, end_time = NULL WHERE spot_id IN (?)', [ids]);
    // 다른 코스의 저장값은 일부러 다르게 둬서 덮어쓰지 않는지 본다
    await exec(pool, "UPDATE course_spot SET start_time = '09:09:00' WHERE spot_id = ?", [b.spots[0].spotId]);

    const r1 = await backfillSpotTimes(() => undefined);
    expect(r1.processed).toBe(1);
    const after = await query(pool, 'SELECT * FROM course_spot WHERE spot_id IN (?) ORDER BY spot_id', [ids]);
    expect(after).toEqual(before); // 시각 포함 모든 컬럼이 생성 때와 같다
    const untouched = await query(pool, 'SELECT start_time FROM course_spot WHERE spot_id = ?', [b.spots[0].spotId]);
    expect(String(untouched[0].start_time)).toBe('09:09:00');

    const r2 = await backfillSpotTimes(() => undefined);
    expect(r2.processed).toBe(0);
    expect(await query(pool, 'SELECT * FROM course_spot WHERE spot_id IN (?) ORDER BY spot_id', [ids])).toEqual(before);
  });
});
