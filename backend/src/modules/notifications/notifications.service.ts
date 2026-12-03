import { pool, exec, query, type Db } from '../../db/pool.js';
import { getAdapter } from '../../adapters/index.js';

export interface NotifyArgs {
  memberId?: number | null;
  guestTokenHash?: string | null;
  type: string;
  courseId?: number | null;
  disruptionId?: number | null;
  title: string;
  body?: string;
  url?: string;
}

/** FR-051: 알림 저장(배지용)과 회원 Web Push. 비회원은 화면을 연 동안 배지로만 받는다 (FR-002). */
export async function notify(a: NotifyArgs, db: Db = pool): Promise<number> {
  const res = await exec(
    db,
    `INSERT INTO notification (member_id, guest_token_hash, type, course_id, disruption_id, title, body)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [a.memberId ?? null, a.memberId ? null : a.guestTokenHash ?? null, a.type, a.courseId ?? null, a.disruptionId ?? null, a.title.slice(0, 200), a.body?.slice(0, 1000) ?? null],
  );
  if (a.memberId) void sendPush(a.memberId, { title: a.title, body: a.body ?? '', url: a.url });
  return res.insertId;
}

async function sendPush(memberId: number, msg: { title: string; body: string; url?: string }) {
  const push = getAdapter('push');
  if (!push.enabled) return;
  try {
    const subs = await query(pool, 'SELECT subscription_id, endpoint, p256dh, auth FROM push_subscription WHERE member_id = ?', [memberId]);
    for (const s of subs) {
      const r = await push.send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, msg);
      if (r === 'gone') await exec(pool, 'DELETE FROM push_subscription WHERE subscription_id = ?', [s.subscription_id]);
    }
  } catch (e) {
    console.error('[push]', e);
  }
}

/** 코스 소유자(회원 또는 비회원)에게 알린다 */
export async function notifyCourseOwner(courseId: number, a: Omit<NotifyArgs, 'memberId' | 'guestTokenHash' | 'courseId'>, db: Db = pool) {
  const [o] = await query(
    db,
    `SELECT cr.member_id, cr.guest_token_hash, c.course_code FROM course c JOIN course_request cr ON cr.request_id = c.request_id WHERE c.course_id = ?`,
    [courseId],
  );
  if (!o) return null;
  return notify({ ...a, memberId: o.member_id, guestTokenHash: o.guest_token_hash, courseId, url: a.url ?? `/courses/${o.course_code}` }, db);
}
