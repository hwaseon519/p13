import { Router } from 'express';
import { z } from 'zod';
import { pool, one, query, exec } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { ah, validate } from '../../middleware/validate.js';
import { ensureGuestToken, isOwner } from '../../middleware/guest.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { hasConsent } from '../auth/consent.js';
import { assertRegionAvailable } from '../../gates/g0.js';
import { todayKst, toMin } from '../../lib/time.js';
import { insertCourseRow, insertRequest, resetForRetry, runGeneration, type NewRequest } from './generate.service.js';
import { loadPlaces, placeSummary, staleCutoff, budgetTotalOf, requestById, closedPlaceIds, spotTimesOf } from './planner.js';
import { loadCourseContext, nowKst } from './context.js';
import { deleteBlockedReason, isDeleted, remove as removeCourse, save as saveCourse, stateFor, unsave as unsaveCourse } from './library.service.js';
import { FOOD_CODES, ACTIVITY_CODES } from './catalog.js';

export const coursesRouter = Router();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간 형식은 HH:MM 입니다');
export const courseRequestSchema = z
  .object({
    regionCode: z.string().min(1),
    includeNearby: z.boolean().default(false),
    visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜 형식은 YYYY-MM-DD 입니다'),
    timeFrom: hhmm,
    timeTo: hhmm,
    budgetType: z.enum(['total', 'per_person']),
    budgetAmount: z.number().int().positive('예산은 0보다 커야 합니다'),
    companionType: z.enum(['alone', 'couple', 'friends', 'family', 'kids']).optional(),
    partySize: z.number().int().positive('인원은 1명 이상이어야 합니다').max(50),
    preferences: z
      .array(z.object({ category: z.enum(['food', 'activity']), code: z.string() }))
      .max(20)
      .default([]),
    mood: z.enum(['quiet', 'lively', 'sentimental', 'romantic', 'active', 'relaxed']).optional(),
    indoorOutdoorPref: z.enum(['any', 'indoor', 'outdoor']).default('any'),
    transport: z.enum(['walk', 'car', 'public_transit']),
    consented: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.visitDate < todayKst()) ctx.addIssue({ code: 'custom', path: ['visitDate'], message: '방문일은 오늘 이후여야 합니다' });
    if (toMin(v.timeFrom)! >= toMin(v.timeTo)!) ctx.addIssue({ code: 'custom', path: ['timeTo'], message: '종료 시간은 시작 시간보다 늦어야 합니다' });
    if (!v.consented) ctx.addIssue({ code: 'custom', path: ['consented'], message: '개인정보 수집에 동의해 주세요' });
    for (const [i, p] of v.preferences.entries()) {
      const ok = (p.category === 'food' ? FOOD_CODES : ACTIVITY_CODES).includes(p.code as never);
      if (!ok) ctx.addIssue({ code: 'custom', path: ['preferences', i], message: '알 수 없는 취향 코드입니다' });
    }
  });

const codeParam = z.object({ courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/) });

export async function currentCourse(courseCode: string) {
  return one(
    pool,
    `SELECT c.*, cr.guest_token_hash, cr.visit_date, cr.region_code, r.name AS region_name
       FROM v_current_course c
       JOIN course_request cr ON cr.request_id = c.request_id
       JOIN region r ON r.region_code = cr.region_code
      WHERE c.course_code = ?`,
    [courseCode],
  );
}

/** 소유자만 볼 수 있다 (FR-004). 존재 여부를 드러내지 않도록 404로 응답한다. */
export async function ownedCourse(req: any, courseCode: string) {
  const c = await currentCourse(courseCode);
  if (!c || !isOwner(req, c as any)) throw new NotFoundError('코스를 찾을 수 없습니다');
  return c;
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ?? null);
const dateOnly = (d: unknown) => (d instanceof Date ? new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10) : String(d).slice(0, 10));

export async function summaryOf(c: any) {
  const s = await one(pool, 'SELECT total_estimated_cost FROM v_course_summary WHERE course_id = ?', [c.course_id]);
  return {
    courseCode: c.course_code,
    versionNo: c.version_no,
    status: c.status,
    visitDate: dateOnly(c.visit_date),
    regionName: c.region_name,
    totalCost: Number(s?.total_estimated_cost ?? 0),
    changeReason: c.change_reason ?? null,
    createdAt: iso(c.created_at),
  };
}

/** 2차 R2-8 (FR-284): "오후 2시부터 비 예보 · 실내 위주로 짰어요" 같은 한 줄 요약 */
const PRECIP_LABEL: Record<string, string> = { rain: '비', snow: '눈', mixed: '비 또는 눈' };
function clockKo(hhmm: string | null): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}시${m ? ` ${m}분` : ''}`;
}
export function weatherSummaryOf(c: any) {
  const applied = !!c.weather_applied;
  const precipType: string | null = c.precip_type ?? (applied ? (c.rain_expected ? 'rain' : 'none') : null);
  const precipFrom: string | null = c.precip_from ? String(c.precip_from).slice(0, 5) : null;
  const precipPart: string | null = c.precip_part ?? null;
  let message: string;
  if (!applied) message = '날씨 정보를 가져오지 못해 날씨는 반영하지 않았어요';
  else if (!precipType || precipType === 'none') message = '방문일에 비·눈 예보가 없어요';
  else {
    const when = precipFrom ? `${clockKo(precipFrom)}부터 ` : precipPart === 'am' ? '오전에 ' : precipPart === 'pm' ? '오후에 ' : '';
    message = `${when}${PRECIP_LABEL[precipType] ?? '비'} 예보 · 실내 위주로 짰어요`;
  }
  return { applied, precipType, precipFrom, precipPart, message };
}

/** 2차 R2-4 (FR-244): 1차 modify.guard 판정과 같은 규칙으로 장소별 변경 가능 여부를 계산한다. */
function changeabilityOf(c: any, startMin: number, now = nowKst()) {
  if (c.status === 'completed') return { changeable: false, changeBlockedReason: '이용이 끝난 코스는 바꿀 수 없어요' };
  if (!['active', 'in_use'].includes(c.status)) return { changeable: false, changeBlockedReason: '확인 가능한 코스만 바꿀 수 있어요' };
  const visit = dateOnly(c.visit_date);
  if (visit < now.date) return { changeable: false, changeBlockedReason: '방문일이 지난 코스는 바꿀 수 없어요' };
  if (visit === now.date && startMin <= now.minutes) return { changeable: false, changeBlockedReason: '이미 지난 구간이에요' };
  return { changeable: true, changeBlockedReason: null };
}

const hm = (v: unknown) => (v == null ? null : String(v).slice(0, 5));

export async function detailOf(c: any, viewer?: { memberId?: number | null }) {
  const base = await summaryOf(c);
  const req = await requestById(c.request_id);
  const spots = await query(pool, 'SELECT * FROM course_spot WHERE course_id = ? ORDER BY visit_order', [c.course_id]);
  const legs = await query(pool, 'SELECT * FROM course_leg WHERE course_id = ? ORDER BY leg_id', [c.course_id]);
  const places = await loadPlaces(spots.map((s) => s.place_id).filter(Boolean));
  const cutoff = await staleCutoff();
  const closed = new Set<number>(
    (
      await query<{ place_id: number }>(
        pool,
        `SELECT p.place_id FROM place p WHERE p.place_id IN (?) AND (p.is_active = FALSE OR EXISTS (SELECT 1 FROM place_temp_closure t WHERE t.place_id = p.place_id AND t.closure_date = ?))`,
        [spots.map((s) => s.place_id).filter(Boolean).concat([0]), dateOnly(c.visit_date)],
      )
    ).map((r) => r.place_id),
  );
  // 2차 R2-6 (FR-263): 방문일에 정기·임시 휴무인 장소
  const closedOnVisit = await closedPlaceIds(spots.map((s) => s.place_id).filter(Boolean), dateOnly(c.visit_date));
  const total = budgetTotalOf(req);
  const pending = await one<{ n: number }>(pool, `SELECT COUNT(*) n FROM disruption WHERE course_id = ? AND user_decision = 'pending'`, [c.course_id]);
  const step = c.status === 'generating' || c.status === 'failed' ? 2 : c.status === 'active' ? 2 : 5;
  const reason: string | null = c.failure_reason ?? null;
  const kind = reason?.match(/^\[(\w+)\]/)?.[1];

  // 2차 R2-5 (FR-251): 저장된 시각을 쓰고, 1차식 행(NULL)은 1차와 같은 계산값으로 채운다.
  const timesEstimated = spots.some((s) => s.start_time == null);
  const computed = spots.length ? spotTimesOf((await loadCourseContext(c.course_id)).plan) : [];
  const partySize = Math.max(1, Number(req.party_size ?? 1));
  const perPerson = req.budget_type === 'per_person';
  const now = nowKst();
  let cumulative = 0;
  const outSpots = spots.map((s, i) => {
    const p = s.place_id ? places.get(s.place_id) : null;
    const t = computed[i];
    const startTime = hm(s.start_time) ?? t?.startTime ?? null;
    const arriveTime = hm(s.arrive_time) ?? t?.arriveTime ?? null;
    const endTime = hm(s.end_time) ?? t?.endTime ?? null;
    cumulative += Number(s.estimated_cost);
    const ch = changeabilityOf(c, startTime ? toMin(startTime)! : 0, now);
    return {
      spotId: s.spot_id,
      spotType: s.spot_type,
      visitOrder: s.visit_order,
      stayMinutes: s.stay_minutes,
      estimatedCost: Number(s.estimated_cost),
      reservationStatus: s.reservation_status,
      place: p ? { ...placeSummary(p, cutoff), closedOnVisitDate: closedOnVisit.has(p.placeId) } : null,
      weatherWarning: !!(c.rain_expected && p && p.indoorOutdoor === 'outdoor'),
      closed: s.place_id ? closed.has(s.place_id) : false,
      arriveTime,
      startTime,
      endTime,
      waitMinutes: arriveTime && startTime ? toMin(startTime)! - toMin(arriveTime)! : 0,
      cumulativeCost: cumulative,
      remainingBudget: total - cumulative,
      ...ch,
    };
  });

  let library: Record<string, unknown> = {};
  if (viewer?.memberId && c.member_id === viewer.memberId) {
    const st = (await stateFor(viewer.memberId, [c.course_code])).get(c.course_code);
    const blocked = await deleteBlockedReason(c);
    library = {
      saved: !!st?.saved,
      savedAt: st?.savedAt ?? null,
      deletable: !blocked,
      deleteBlockedReason: blocked ? blocked.reason : null,
      deleteHowTo: blocked ? blocked.howTo : null,
    };
  }

  return {
    ...base,
    engine: c.engine,
    weatherApplied: !!c.weather_applied,
    rainExpected: !!c.rain_expected,
    weather: weatherSummaryOf(c),
    rationale: c.rationale ? String(c.rationale).split('\n') : [],
    currentStep: step,
    budget: { total, spent: base.totalCost, remaining: total - base.totalCost, exceeded: base.totalCost > total },
    // 2차 R2-3 (FR-233): 1인당 예산일 때만 1인 금액을 함께 보낸다 (원 단위 반올림).
    perPersonCost: perPerson ? Math.round(base.totalCost / partySize) : null,
    perPersonRemaining: perPerson ? Math.round((total - base.totalCost) / partySize) : null,
    timesEstimated,
    // 2차 R2-5 (FR-253): 지도에 찍을 방문 순서와 좌표. 좌표가 없는 장소는 빠지고 missingMapPoints로 알린다.
    mapPoints: outSpots
      .filter((s) => s.place && Number.isFinite(s.place.lat) && Number.isFinite(s.place.lng) && (s.place.lat !== 0 || s.place.lng !== 0))
      .map((s) => ({ spotId: s.spotId, order: s.visitOrder, name: s.place!.name, lat: s.place!.lat, lng: s.place!.lng })),
    missingMapPoints: outSpots.filter((s) => s.spotType === 'place' && (!s.place || !Number.isFinite(s.place.lat))).length,
    ...library,
    request: {
      regionCode: req.region_code,
      visitDate: dateOnly(req.visit_date),
      timeFrom: String(req.time_from).slice(0, 5),
      timeTo: String(req.time_to).slice(0, 5),
      budgetType: req.budget_type,
      budgetAmount: Number(req.budget_amount),
      partySize: req.party_size,
      companionType: req.companion_type,
      mood: req.mood,
      indoorOutdoorPref: req.indoor_outdoor_pref,
      transport: req.transport,
      includeNearby: !!req.include_nearby,
    },
    spots: outSpots,
    legs: legs.map((l) => ({
      fromSpotId: l.from_spot_id,
      toSpotId: l.to_spot_id,
      transport: l.transport,
      travelMinutes: l.travel_minutes,
      distanceKm: Number(l.distance_km),
      isEstimated: !!l.is_estimated,
    })),
    block:
      c.status === 'failed'
        ? {
            gate: 'G1',
            reason: (reason ?? '코스 생성에 실패했습니다').replace(/^\[\w+\]\s*/, ''),
            releaseActor: 'user',
            nextActions: kind === 'budget' || kind === 'no_candidate' ? ['change_conditions'] : ['retry', 'change_conditions'],
          }
        : null,
    pendingDisruptionCount: Number(pending?.n ?? 0),
  };
}

coursesRouter.get(
  '/courses',
  ah(async (req, res) => {
    const where = req.member ? 'c.member_id = ?' : req.guestTokenHash ? 'cr.guest_token_hash = ? AND c.member_id IS NULL' : null;
    if (!where) return res.json([]);
    const st = typeof req.query.status === 'string' ? req.query.status : null;
    // 2차 R2-7 (FR-273, FR-274): 삭제한 코스는 항상 빼고, ?saved=true면 저장한 코스만 최근 저장순으로.
    const savedOnly = req.query.saved === 'true' && !!req.member;
    const rows = await query(
      pool,
      `SELECT c.*, cr.visit_date, r.name AS region_name, mcs.saved_at
         FROM v_current_course c
         JOIN course_request cr ON cr.request_id = c.request_id
         JOIN region r ON r.region_code = cr.region_code
         LEFT JOIN member_course_state mcs ON mcs.member_id = c.member_id AND mcs.course_code = c.course_code
        WHERE ${where} ${st ? 'AND c.status = ?' : ''} AND mcs.deleted_at IS NULL ${savedOnly ? 'AND mcs.saved_at IS NOT NULL' : ''}
        ORDER BY ${savedOnly ? 'mcs.saved_at DESC,' : ''} c.created_at DESC, c.course_id DESC LIMIT 100`,
      [req.member ? req.member.id : req.guestTokenHash, ...(st ? [st] : [])],
    );
    const counts = rows.length
      ? await query<{ course_id: number; n: number }>(pool, `SELECT course_id, COUNT(*) AS n FROM course_spot WHERE spot_type = 'place' AND course_id IN (?) GROUP BY course_id`, [rows.map((r) => r.course_id)])
      : [];
    const nOf = new Map(counts.map((x) => [x.course_id, Number(x.n)]));
    res.json(
      await Promise.all(
        rows.map(async (r) => {
          const s = await summaryOf(r);
          return { ...s, saved: r.saved_at != null, savedAt: iso(r.saved_at), placeCount: nOf.get(r.course_id) ?? 0 };
        }),
      ),
    );
  }),
);

coursesRouter.post(
  '/courses',
  validate({ body: courseRequestSchema }),
  ah(async (req, res) => {
    const b = req.body as z.infer<typeof courseRequestSchema>;
    const memberId: number | null = req.member?.id ?? null;
    if (req.member && req.member.role !== 'user') throw new ValidationError('코스는 일반 사용자 또는 비회원만 만들 수 있습니다');
    await assertRegionAvailable(b.regionCode, b.includeNearby, memberId);
    const guest = memberId ? null : ensureGuestToken(req, res, b.visitDate);
    // FR-003: 회원은 동의한 항목만 저장한다. 비회원은 이번 요청의 동의로 저장한다.
    const storePrefs = memberId ? await hasConsent(memberId, 'preference') : true;
    const storeCompanion = memberId ? await hasConsent(memberId, 'companion') : true;
    const nr: NewRequest = {
      memberId,
      guestTokenHash: guest,
      regionCode: b.regionCode,
      includeNearby: b.includeNearby,
      visitDate: b.visitDate,
      timeFrom: b.timeFrom,
      timeTo: b.timeTo,
      budgetType: b.budgetType,
      budgetAmount: b.budgetAmount,
      companionType: b.companionType ?? null,
      partySize: b.partySize,
      preferences: b.preferences,
      mood: b.mood ?? null,
      indoorOutdoorPref: b.indoorOutdoorPref,
      transport: b.transport,
      storePrefs,
      storeCompanion,
    };
    const created = await withTransaction(async (c) => {
      const requestId = await insertRequest(c, nr);
      return insertCourseRow(c, requestId, memberId);
    });
    // 202 후 프로세스 안에서 비동기 실행 (R9)
    setImmediate(() => void runGeneration(created.courseId, b.preferences));
    const c = await currentCourse(created.courseCode);
    res.status(202).json(await summaryOf(c));
  }),
);

coursesRouter.get(
  '/courses/:courseCode',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    // 2차 R2-7 (FR-274): 삭제(숨김)한 코스는 본인에게도 없는 코스처럼 보인다.
    if (req.member && (await isDeleted(req.member.id, c.course_code))) throw new NotFoundError('코스를 찾을 수 없습니다');
    res.json(await detailOf(c, { memberId: req.member?.id ?? null }));
  }),
);

/** 2차 R2-7 (FR-271, FR-272): 저장·저장 취소. 회원만, 멱등. */
async function libraryCourse(req: any, code: string) {
  if (!req.member) throw new UnauthorizedError('코스를 저장하려면 로그인해 주세요');
  const c = await currentCourse(code);
  if (!c) throw new NotFoundError('코스를 찾을 수 없습니다');
  if (c.member_id !== req.member.id) throw new ForbiddenError('내 코스만 저장하거나 삭제할 수 있습니다');
  if (await isDeleted(req.member.id, c.course_code)) throw new NotFoundError('코스를 찾을 수 없습니다');
  return c;
}
coursesRouter.put(
  '/courses/:courseCode/save',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await libraryCourse(req, req.params.courseCode);
    await saveCourse(req.member!.id, c.course_code);
    const st = (await stateFor(req.member!.id, [c.course_code])).get(c.course_code);
    res.json({ courseCode: c.course_code, saved: true, savedAt: st?.savedAt ?? null });
  }),
);
coursesRouter.delete(
  '/courses/:courseCode/save',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await libraryCourse(req, req.params.courseCode);
    await unsaveCourse(req.member!.id, c.course_code);
    res.json({ courseCode: c.course_code, saved: false, savedAt: null });
  }),
);
/** 2차 R2-7 (FR-274, FR-275): 내 목록에서 삭제(숨김). 이용 중이거나 예약이 남으면 409와 해결 방법. */
coursesRouter.post(
  '/courses/:courseCode/delete',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await libraryCourse(req, req.params.courseCode);
    await removeCourse(req.member!.id, c as any);
    res.status(204).end();
  }),
);

coursesRouter.get(
  '/courses/:courseCode/versions',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const cur = await ownedCourse(req, req.params.courseCode);
    const rows = await query(
      pool,
      `SELECT c.*, cr.visit_date, r.name AS region_name FROM course c
         JOIN course_request cr ON cr.request_id = c.request_id JOIN region r ON r.region_code = cr.region_code
        WHERE c.course_code = ? AND c.status <> 'proposed' AND c.discarded_at IS NULL ORDER BY c.version_no DESC`,
      [cur.course_code],
    );
    res.json(await Promise.all(rows.map(summaryOf)));
  }),
);

coursesRouter.post(
  '/courses/:courseCode/retry',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    if (c.status !== 'failed') throw new ConflictError('NOT_RETRYABLE', '실패한 코스만 다시 시도할 수 있습니다');
    await resetForRetry(c.course_id);
    setImmediate(() => void runGeneration(c.course_id));
    res.status(202).json(await summaryOf({ ...c, status: 'generating' }));
  }),
);

coursesRouter.post(
  '/courses/:courseCode/confirm',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    if (c.status !== 'active') throw new ConflictError('NOT_CONFIRMABLE', '확인 가능한 코스만 확정할 수 있습니다');
    await exec(pool, `UPDATE course SET status = 'in_use', updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [c.course_id]);
    res.json(await detailOf(await ownedCourse(req, req.params.courseCode), { memberId: req.member?.id ?? null }));
  }),
);

coursesRouter.post(
  '/courses/:courseCode/complete',
  validate({ params: codeParam }),
  ah(async (req, res) => {
    const c = await ownedCourse(req, req.params.courseCode);
    if (c.status !== 'in_use') throw new ConflictError('NOT_COMPLETABLE', '이용 중인 코스만 완료할 수 있습니다');
    await exec(pool, `UPDATE course SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [c.course_id]);
    res.json(await detailOf(await ownedCourse(req, req.params.courseCode)));
  }),
);
