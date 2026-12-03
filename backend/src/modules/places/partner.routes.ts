import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../../db/pool.js';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission } from '../rbac/permissions.js';
import { NotFoundError } from '../../lib/errors.js';
import { assertCanManagePlace, managedPlaceIds } from './access.js';
import { loadPlaceView, loadPlaceViews } from './place-view.js';
import { updatePlace } from './place-change.service.js';

export const partnerRouter = Router();

const guard = requirePermission('place:manage_own');
const placeParam = z.object({ placeId: z.coerce.number().int().positive() });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간 형식은 HH:MM 입니다');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜 형식은 YYYY-MM-DD 입니다');

/** 가격 음수·시간 순서는 400이 아니라 G4(409)로 판정하므로 여기서는 형식만 본다 */
const updateBody = z.object({
  changeReason: z.string({ required_error: '변경 사유를 입력해 주세요' }).trim().min(1, '변경 사유를 입력해 주세요').max(500, '변경 사유는 500자 이하입니다'),
  openTime: hhmm.optional(),
  closeTime: hhmm.optional(),
  breakStart: hhmm.nullable().optional(),
  breakEnd: hhmm.nullable().optional(),
  weeklyClosures: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  tempClosures: z.array(date).max(15).optional(),
  avgPrice: z.number({ invalid_type_error: '평균 가격은 숫자로 입력해 주세요' }).finite().optional(),
});

partnerRouter.get(
  '/partner/places',
  guard,
  ah(async (req, res) => {
    res.json(await loadPlaceViews(await managedPlaceIds(req.member)));
  }),
);

partnerRouter.get(
  '/partner/places/:placeId',
  guard,
  validate({ params: placeParam }),
  ah(async (req, res) => {
    await assertCanManagePlace(req.member, req.params.placeId);
    const v = await loadPlaceView(req.params.placeId);
    if (!v) throw new NotFoundError('매장을 찾을 수 없습니다');
    res.json(v);
  }),
);

partnerRouter.patch(
  '/partner/places/:placeId',
  guard,
  validate({ params: placeParam, body: updateBody }),
  ah(async (req, res) => {
    await assertCanManagePlace(req.member, req.params.placeId);
    const r = await updatePlace(req.params.placeId, req.member!.id, req.body);
    res.json({ ...(await loadPlaceView(req.params.placeId)), review: { pending: r.pending.map((p) => ({ fieldName: p.field, newValue: p.newValue, reviewStatus: 'pending' })) } });
  }),
);

partnerRouter.get(
  '/partner/places/:placeId/change-logs',
  guard,
  validate({ params: placeParam }),
  ah(async (req, res) => {
    await assertCanManagePlace(req.member, req.params.placeId);
    const rows = await query(
      pool,
      `SELECT l.*, p.name AS place_name, m.role AS changed_by_role FROM place_change_log l JOIN place p ON p.place_id = l.place_id
         LEFT JOIN member m ON m.member_id = l.changed_by
        WHERE l.place_id = ? ORDER BY l.log_id DESC LIMIT 200`,
      [req.params.placeId],
    );
    res.json(
      rows.map((r) => ({
        logId: r.log_id,
        placeName: r.place_name,
        fieldName: r.field_name,
        oldValue: r.old_value,
        newValue: r.new_value,
        changeReason: r.change_reason,
        changedAt: r.changed_at,
        reviewStatus: r.review_status,
        reviewNote: r.review_note,
        // 2차 R2-12 (FR-326): 운영자가 바꾼 기록은 화면에 "운영자 수정"으로 표시한다.
        changedByRole: r.changed_by_role ?? null,
      })),
    );
  }),
);
