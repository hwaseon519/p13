import { Router } from 'express';
import { z } from 'zod';
import { pool, query, exec } from '../../db/pool.js';
import { ah, validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { getAdapter } from '../../adapters/index.js';

export const notificationsRouter = Router();

function ownerWhere(req: any): [string, unknown[]] | null {
  if (req.member) return ['n.member_id = ?', [req.member.id]];
  if (req.guestTokenHash) return ['n.guest_token_hash = ?', [req.guestTokenHash]];
  return null;
}

notificationsRouter.get(
  '/notifications',
  ah(async (req, res) => {
    const w = ownerWhere(req);
    if (!w) return res.json([]);
    const unreadOnly = req.query.unreadOnly === 'true';
    const rows = await query(
      pool,
      `SELECT n.notification_id, n.type, n.title, n.body, n.disruption_id, n.read_at, n.created_at, c.course_code
         FROM notification n LEFT JOIN course c ON c.course_id = n.course_id
        WHERE ${w[0]} ${unreadOnly ? 'AND n.read_at IS NULL' : ''}
        ORDER BY n.notification_id DESC LIMIT 50`,
      w[1],
    );
    res.json(
      rows.map((r) => ({
        notificationId: r.notification_id,
        type: r.type,
        title: r.title,
        body: r.body,
        courseCode: r.course_code,
        disruptionId: r.disruption_id,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
    );
  }),
);

notificationsRouter.post(
  '/notifications/:id/read',
  ah(async (req, res) => {
    const w = ownerWhere(req);
    if (w) {
      const id = req.params.id === 'all' ? null : Number(req.params.id);
      await exec(
        pool,
        `UPDATE notification n SET n.read_at = CURRENT_TIMESTAMP WHERE ${w[0]} AND n.read_at IS NULL ${id ? 'AND n.notification_id = ?' : ''}`,
        id ? [...w[1], id] : w[1],
      );
    }
    res.status(204).end();
  }),
);

notificationsRouter.get('/push-subscriptions/key', (_req, res) => {
  const p = getAdapter('push');
  res.json({ enabled: p.enabled, publicKey: p.publicKey });
});

notificationsRouter.post(
  '/push-subscriptions',
  requireAuth,
  validate({
    body: z.object({
      endpoint: z.string().url().max(500),
      keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
    }),
  }),
  ah(async (req, res) => {
    const { endpoint, keys } = req.body;
    await exec(
      pool,
      `INSERT INTO push_subscription (member_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE member_id = VALUES(member_id), p256dh = VALUES(p256dh), auth = VALUES(auth)`,
      [req.member!.id, endpoint, keys.p256dh, keys.auth],
    );
    res.status(204).end();
  }),
);
