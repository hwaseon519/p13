import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { ConflictError, ValidationError } from '../../lib/errors.js';
import { assertRegionAvailable } from '../../gates/g0.js';
import { courseRequestSchema, detailOf, ownedCourse } from './courses.routes.js';
import { assertModifiable } from './modify.guard.js';
import { loadCourseContext, loadCourseRow, type CourseContext } from './context.js';
import { listAlternatives } from './alternatives.service.js';
import { buildComparison, swapPlan } from './recalc.js';
import { closedPlaceIds, loadPlaces, regionScope } from './planner.js';
import { createNextVersion } from './version.service.js';
import { regenerateCourse, type RegenerateBody } from './regenerate.service.js';

export const modifyRouter = Router();

const spotParams = z.object({
  courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/),
  spotId: z.coerce.number().int().positive(),
});
const changeBody = z.object({
  placeId: z.number().int().positive('변경할 장소를 선택해 주세요'),
  acceptOverBudget: z.boolean().default(false),
  cancelReservation: z.boolean().default(false),
  reason: z.string().trim().max(200).optional(),
});

/** 변경할 장소가 이 코스의 후보로 쓸 수 있는지(같은 지역 또는 인근, 방문일 영업, 중복 아님) 확인한다 */
async function prepareChange(ctx: CourseContext, spotId: number, placeId: number) {
  const index = ctx.spots.findIndex((s) => s.spot_id === spotId);
  const place = (await loadPlaces([placeId])).get(placeId);
  if (!place || !place.isActive) throw new ValidationError('선택한 장소를 사용할 수 없습니다', { placeId: '사용할 수 없는 장소입니다' });
  if (ctx.spots[index].place_id === placeId) throw new ValidationError('현재 장소와 같습니다', { placeId: '현재 장소와 다른 장소를 선택해 주세요' });
  if (ctx.spots.some((s) => s.place_id === placeId)) throw new ValidationError('이미 코스에 있는 장소입니다', { placeId: '이미 코스에 포함된 장소입니다' });
  const scope = await regionScope(ctx.req.region_code, true);
  if (!scope.includes(place.regionCode)) throw new ValidationError('코스 지역 밖의 장소입니다', { placeId: '코스 지역 밖의 장소입니다' });
  if ((await closedPlaceIds([placeId], ctx.visitDate)).size) throw new ValidationError('방문일에 영업하지 않는 장소입니다', { placeId: '방문일에 영업하지 않는 장소입니다' });
  return { index, place, replan: await swapPlan(ctx, index, place) };
}

modifyRouter.get(
  '/courses/:courseCode/spots/:spotId/alternatives',
  validate({
    params: spotParams,
    query: z.object({ q: z.string().max(100).optional(), includeNearby: z.enum(['true', 'false']).optional(), category: z.string().max(20).optional(), indoorOnly: z.enum(['true', 'false']).optional() }),
  }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    await assertModifiable(c as any, req.params.spotId);
    const ctx = await loadCourseContext(c.course_id);
    const q = req.validQuery as { q?: string; includeNearby?: string; category?: string; indoorOnly?: string };
    res.json(await listAlternatives(ctx, req.params.spotId, { q: q.q, includeNearby: q.includeNearby === 'true', category: q.category, indoorOnly: q.indoorOnly === 'true' }));
  }),
);

modifyRouter.post(
  '/courses/:courseCode/spots/:spotId/change-preview',
  validate({ params: spotParams, body: changeBody }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    await assertModifiable(c as any, req.params.spotId);
    const ctx = await loadCourseContext(c.course_id);
    const p = await prepareChange(ctx, req.params.spotId, req.body.placeId);
    const cmp = await buildComparison(ctx, p.replan);
    res.json({ ...cmp, feasible: p.replan.plan.issues.length === 0, issues: p.replan.plan.issues });
  }),
);

modifyRouter.post(
  '/courses/:courseCode/spots/:spotId/change',
  validate({ params: spotParams, body: changeBody }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    await assertModifiable(c as any, req.params.spotId);
    const ctx = await loadCourseContext(c.course_id);
    const p = await prepareChange(ctx, req.params.spotId, req.body.placeId);
    const r = p.replan;
    if (r.plan.issues.length) throw new ConflictError('SCHEDULE_CONFLICT', `이 장소로 바꾸면 일정이 맞지 않습니다: ${r.plan.issues[0]}`, { issues: r.plan.issues });
    if (r.overBudgetBy > 0 && !req.body.acceptOverBudget) {
      throw new ConflictError('OVER_BUDGET', `예산을 ${r.overBudgetBy.toLocaleString('ko-KR')}원 넘습니다. 초과를 승인하거나 다른 장소를 선택해 주세요`, {
        overBudgetAmount: r.overBudgetBy,
        overBudgetBy: r.overBudgetBy,
      });
    }
    const from = ctx.spots[p.index].place_id ? ctx.places.get(ctx.spots[p.index].place_id!)?.name : '자유시간';
    const reason = `장소 변경: ${from} → ${p.place.name}${r.overBudgetBy > 0 ? ' (예산 초과 승인)' : ''}${req.body.reason ? ` · ${req.body.reason}` : ''}`;
    const created = await createNextVersion({
      baseCourseId: c.course_id,
      spots: r.spots,
      legs: r.legs,
      changeReason: reason,
      cancelReservations: req.body.cancelReservation,
    });
    res.json(await detailOf((await loadCourseRow(created.courseId))!, { memberId: req.member?.id ?? null }));
  }),
);

const regenerateBody = z.intersection(courseRequestSchema, z.object({ cancelReservation: z.boolean().default(false) }));

modifyRouter.post(
  '/courses/:courseCode/regenerate',
  validate({ params: z.object({ courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/) }), body: regenerateBody }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    await assertModifiable(c as any);
    const b = req.body as RegenerateBody & { cancelReservation: boolean };
    await assertRegionAvailable(b.regionCode, b.includeNearby, req.member?.id ?? null);
    const created = await regenerateCourse(c as any, b, { cancelReservation: b.cancelReservation });
    res.json(await detailOf((await loadCourseRow(created.courseId))!, { memberId: req.member?.id ?? null }));
  }),
);
