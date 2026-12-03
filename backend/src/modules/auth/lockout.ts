import { pool, one, exec } from '../../db/pool.js';
import { getNumberSetting } from '../../db/settings.js';
import { HttpError } from '../../lib/errors.js';

/** FR-001a: 같은 계정 또는 같은 접속지의 최근 실패가 기준 이상이면 제한한다. 기준은 app_setting에서 읽는다. */
export async function assertNotLocked(email: string, ip: string): Promise<void> {
  const [limit, minutes] = await Promise.all([getNumberSetting('auth.lock_fail_count'), getNumberSetting('auth.lock_minutes')]);
  const row = await one<{ n: number; last_at: Date | null; wait_s: number | null }>(
    pool,
    `SELECT COUNT(*) AS n, MAX(attempted_at) AS last_at,
            TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP(3), DATE_ADD(MAX(attempted_at), INTERVAL ? MINUTE)) AS wait_s
       FROM login_attempt
      WHERE success = FALSE AND attempted_at > DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL ? MINUTE)
        AND (account_key = ? OR ip = ?)`,
    [minutes, minutes, email, ip],
  );
  if (row && Number(row.n) >= limit && (row.wait_s ?? 0) > 0) {
    throw new HttpError(429, 'LOCKED', `로그인 실패가 ${limit}회 쌓여 ${minutes}분간 로그인이 제한됩니다. 잠시 후 다시 시도해 주세요`, {
      retryAfterSeconds: Number(row.wait_s),
    });
  }
}

export async function recordAttempt(email: string, ip: string, success: boolean): Promise<void> {
  await exec(pool, 'INSERT INTO login_attempt (account_key, ip, success) VALUES (?,?,?)', [email, ip.slice(0, 64), success]);
  if (success) await exec(pool, 'DELETE FROM login_attempt WHERE account_key = ? AND success = FALSE', [email]);
}

/** 오래된 시도 기록 삭제 (일 1회) */
export async function purgeOldAttempts(): Promise<number> {
  const r = await exec(pool, 'DELETE FROM login_attempt WHERE attempted_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 DAY)');
  return r.affectedRows;
}
