import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { isOwner } from '../../middleware/guest.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { detailOf, ownedCourse } from '../courses/courses.routes.js';
import { loadCourseContext, loadCourseRow, nowKst } from '../courses/context.js';
import { assertModifiable } from '../courses/modify.guard.js';
import { getDisruption, listByCourseCode } from './disruptions.repo.js';
import { decideDisruption, disruptionView, expireDue, openDisruption } from './propose.service.js';

export const disruptionsRouter = Router();

const codeParam = z.object({ courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/) });

disruptionsRouter.get(
  '/courses/:courseCode/disruptions',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    await ownedCourse(req, req.params.courseCode);
    await expireDue(new Date(), req.params.courseCode);
    const rows = await listByCourseCode(req.params.courseCode);
    res.json(await Promise.all(rows.map(disruptionView)));
  }),
);

const reportBody = z.object({
  spotId: z.number().int().positive(),
  problemType: z.enum(['closed', 'unavailable', 'other']),
  detail: z.string().trim().max(500).optional(),
});

/** FR-056: 현장 문제를 직접 신고해 재구성을 요청한다 */
disruptionsRouter.post(
  '/courses/:courseCode/disruptions',
  validate({ params: codeParam, body: reportBody }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    await assertModifiable(c as any);
    const ctx = await loadCourseContext(c.course_id);
    const idx = ctx.spots.findIndex((s) => s.spot_id === req.body.spotId);
    if (idx < 0) throw new NotFoundError('구간을 찾을 수 없습니다');
    const spot = ctx.spots[idx];
    if (!spot.place_id) throw new ConflictError('NOT_REPORTABLE', '자유시간 구간은 신고할 수 없습니다');
    const t = nowKst();
    if (ctx.visitDate === t.date && ctx.plan.spots[idx].departMin <= t.minutes) throw new ConflictError('SPOT_ALREADY_PASSED', '이미 지난 구간입니다');
    const name = ctx.places.get(spot.place_id)?.name ?? '장소';
    const b = req.body as z.infer<typeof reportBody>;
    const label = { closed: '문을 닫았다고', unavailable: '이용하기 어렵다(대기 과다 등)고', other: '문제가 있다고' }[b.problemType];
    const reason = `${name}에 ${label} 신고했어요${b.detail ? `: ${b.detail}` : ''}`;
    const r = await openDisruption({ courseId: c.course_id, spotId: spot.spot_id, type: 'user_report', reason, reportedBy: req.member?.id ?? null });
    const d = (await getDisruption(r.disruptionId))!;
    res.status(r.created ? 201 : 200).json(await disruptionView(d));
  }),
);

/** 'approve'·'reject'·'skip'도 받는다 */
const decisionBody = z.object({
  decision: z.preprocess(
    (v) => ({ approve: 'approved', reject: 'rejected', skip: 'skipped' } as Record<string, string>)[v as string] ?? v,
    z.enum(['approved', 'rejected', 'skipped', 'freetime'], { errorMap: () => ({ message: '결정은 approved, rejected, skipped, freetime 중 하나입니다' }) }),
  ),
  cancelReservation: z.boolean().default(false),
});

disruptionsRouter.post(
  '/disruptions/:disruptionId/decision',
  validate({ params: z.object({ disruptionId: z.coerce.number().int().positive() }), body: decisionBody }),
  ah(async (req, res) => {
    const d = await getDisruption(req.params.disruptionId);
    if (!d || !isOwner(req, d)) throw new NotFoundError('변동을 찾을 수 없습니다');
    const out = await decideDisruption(d, req.body.decision, { cancelReservation: req.body.cancelReservation });
    res.json(await detailOf((await loadCourseRow(out.courseId))!));
  }),
);
