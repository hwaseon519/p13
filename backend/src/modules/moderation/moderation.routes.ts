import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission } from '../rbac/permissions.js';
import { decideHeldReview, decidePriceChange, listHeldReviews, listPriceChanges } from './moderation.service.js';

export const moderationRouter = Router();

const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject'], { message: '판정은 approve 또는 reject 입니다' }),
  note: z.string().trim().max(500, '메모는 500자 이하입니다').optional(),
});
const idParam = (k: string) => z.object({ [k]: z.coerce.number().int().positive() });

moderationRouter.get(
  '/admin/moderation/reviews',
  requirePermission('moderation:review'),
  ah(async (_req, res) => {
    res.json(await listHeldReviews());
  }),
);

moderationRouter.post(
  '/admin/moderation/reviews/:gateEventId/decision',
  requirePermission('moderation:review'),
  validate({ params: idParam('gateEventId'), body: decisionSchema }),
  ah(async (req, res) => {
    await decideHeldReview(req.member!.id, Number(req.params.gateEventId), req.body.decision, req.body.note ?? null);
    res.status(204).end();
  }),
);

moderationRouter.get(
  '/admin/moderation/price-changes',
  requirePermission('moderation:price'),
  ah(async (_req, res) => {
    res.json(await listPriceChanges());
  }),
);

moderationRouter.post(
  '/admin/moderation/price-changes/:logId/decision',
  requirePermission('moderation:price'),
  validate({ params: idParam('logId'), body: decisionSchema }),
  ah(async (req, res) => {
    await decidePriceChange(req.member!.id, Number(req.params.logId), req.body.decision, req.body.note ?? null);
    res.status(204).end();
  }),
);
