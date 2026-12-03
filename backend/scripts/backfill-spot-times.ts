/**
 * 2차 T034 (R2-5 · FR-251, data-model §2.3): 1차 코스의 방문 시각(course_spot.arrive/start/end_time)을 채운다.
 * - start_time IS NULL인 행만 바꾼다. 다른 컬럼은 건드리지 않는다. 두 번 실행해도 결과가 같다.
 * - 계산은 1차 화면이 쓰던 timePlan과 같다(저장된 순서·체류·구간 이동시간, 요청 시작 시각).
 * - 코스 100개씩 트랜잭션으로 처리한다. 접속 정보는 .env에서만 읽고 출력하지 않는다.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool, query } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';
import { persistSpotTimes } from '../src/modules/courses/context.js';

export async function backfillSpotTimes(log: (m: string) => void = console.log) {
  let processed = 0;
  let skipped = 0;
  let rows = 0;
  let lastId = 0;
  for (;;) {
    const batch = await query<{ course_id: number }>(
      pool,
      `SELECT DISTINCT course_id FROM course_spot WHERE start_time IS NULL AND course_id > ? ORDER BY course_id LIMIT 100`,
      [lastId],
    );
    if (!batch.length) break;
    await withTransaction(async (c) => {
      for (const b of batch) {
        try {
          rows += await persistSpotTimes(b.course_id, c, true);
          processed += 1;
        } catch (e) {
          skipped += 1;
          log(`건너뜀 course_id=${b.course_id}: ${(e as Error).message}`);
        }
      }
    });
    lastId = batch[batch.length - 1].course_id;
  }
  log(`보정 완료: 코스 ${processed}개 (spot ${rows}행), 건너뜀 ${skipped}개`);
  return { processed, skipped, rows };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  backfillSpotTimes()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
