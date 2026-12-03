import cron from 'node-cron';
import { exec, pool } from '../db/pool.js';
import { withTransaction } from '../db/tx.js';
import { cleanupStuckGenerating } from '../modules/courses/generate.service.js';
import { config } from '../config/env.js';
import { purgeOldAttempts } from '../modules/auth/lockout.js';
import { startDisruptionJobs } from './disruption-jobs.js';
import { startEventExpiryJob } from './event-expiry.js';
import { expireImportJobs } from '../modules/places/import.service.js';

/** R10: 인스턴스가 둘 이상이어도 한 곳에서만 돌도록 DB 잠금을 건다. */
export async function withJobLock<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query<any[]>('SELECT GET_LOCK(?, 0) AS got', [`harucourse:${name}`]);
    if (!rows[0]?.got) return undefined;
    try {
      return await fn();
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [`harucourse:${name}`]);
    }
  } finally {
    conn.release();
  }
}

/** 방문일 다음 날이 지난 이용 중 코스를 완료로 (spec Assumptions 이용 완료). */
export async function autoComplete(): Promise<number> {
  const r = await exec(
    pool,
    `UPDATE course c JOIN course_request cr ON cr.request_id = c.request_id
        SET c.status = 'completed', c.updated_at = CURRENT_TIMESTAMP
      WHERE c.status = 'in_use' AND cr.visit_date < DATE_SUB(CURRENT_DATE, INTERVAL 1 DAY)`,
  );
  return r.affectedRows;
}

/** 방문일 다음 날이 지난 비회원 데이터를 삭제한다 (spec Assumptions 비회원). 개인정보 값은 로그에 남기지 않는다. */
export async function purgeGuestData(): Promise<number> {
  return withTransaction(async (c) => {
    const [reqs] = await c.query<any[]>(
      `SELECT request_id FROM course_request WHERE member_id IS NULL AND visit_date < DATE_SUB(CURRENT_DATE, INTERVAL 1 DAY)`,
    );
    const ids = reqs.map((r) => r.request_id);
    if (!ids.length) return 0;
    const [courses] = await c.query<any[]>('SELECT course_id FROM course WHERE request_id IN (?)', [ids]);
    const cids = courses.map((r) => r.course_id);
    if (cids.length) {
      await c.query('UPDATE disruption SET suggested_course_id = NULL WHERE course_id IN (?)', [cids]);
      await c.query('DELETE FROM notification WHERE course_id IN (?)', [cids]);
      await c.query('DELETE FROM disruption WHERE course_id IN (?)', [cids]);
      await c.query('DELETE FROM course_leg WHERE course_id IN (?)', [cids]);
      await c.query('DELETE FROM course_spot WHERE course_id IN (?)', [cids]);
      await c.query('UPDATE course SET parent_course_id = NULL WHERE course_id IN (?)', [cids]);
      await c.query('DELETE FROM course WHERE course_id IN (?)', [cids]);
    }
    await c.query('DELETE FROM request_preference WHERE request_id IN (?)', [ids]);
    await c.query('DELETE FROM course_request WHERE request_id IN (?)', [ids]);
    return ids.length;
  });
}

export async function startJobs(log = console.log): Promise<void> {
  const cleaned = await cleanupStuckGenerating().catch(() => 0);
  if (cleaned) log(`[jobs] 멈춘 생성 ${cleaned}건을 failed로 정리`);
  if (!config.SCHEDULER_ENABLED) return log('[jobs] 스케줄러 비활성');
  cron.schedule('*/10 * * * *', () => void withJobLock('auto-complete', autoComplete).then((n) => n && log(`[jobs] 자동 완료 ${n}건`)).catch(console.error), { timezone: 'Asia/Seoul' });
  cron.schedule('30 3 * * *', () => void withJobLock('guest-purge', purgeGuestData).then((n) => n && log(`[jobs] 비회원 데이터 ${n}건 삭제`)).catch(console.error), { timezone: 'Asia/Seoul' });
  cron.schedule('*/5 * * * *', () => void cleanupStuckGenerating().catch(console.error), { timezone: 'Asia/Seoul' });
  cron.schedule('10 4 * * *', () => void purgeOldAttempts().catch(console.error), { timezone: 'Asia/Seoul' });
  // 2차 R2-12 (FR-329): 보존 시간이 지난 일괄 등록 미리보기를 만료시키고 행 내용을 비운다
  cron.schedule('20 * * * *', () => void withJobLock('import-expire', expireImportJobs).then((n) => n && log(`[jobs] 일괄 등록 미리보기 ${n}건 만료`)).catch(console.error), { timezone: 'Asia/Seoul' });
  await startDisruptionJobs(log);
  startEventExpiryJob(log);
  log('[jobs] 스케줄러 시작: 자동 완료, 비회원 삭제, 생성 정리, 변동 감시, 행사 종료, 일괄 등록 만료');
}
