import { pool, exec, query, type Db } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getAdapter } from '../../adapters/index.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { closedPlaceIds, loadPlaces } from '../courses/planner.js';
import { isVisitValid } from '../courses/timeline.js';
import { currentVersionOf, kstDateTime, loadCourseContext, nowKst, type CourseContext } from '../courses/context.js';
import { listAlternatives } from '../courses/alternatives.service.js';
import { assertModifiable } from '../courses/modify.guard.js';
import { buildComparison, freeTimePlan, replanOfCourse, skipPlan, swapPlan } from '../courses/recalc.js';
import { cancelExternal, createNextVersion, discardProposal, promoteProposed } from '../courses/version.service.js';
import { notifyCourseOwner } from '../notifications/notifications.service.js';
import {
  findExisting,
  getDisruption,
  insertDisruption,
  markNotified,
  rebase,
  setDecision,
  setSuggestion,
  type Decision,
  type DisruptionRow,
  type DisruptionType,
} from './disruptions.repo.js';
import { detectDisruptions, type DetectScope } from './detect.js';

export const TYPE_LABEL: Record<DisruptionType, string> = {
  weather: '날씨',
  closure: '영업 상태',
  traffic: '교통',
  booking: '예약',
  store_change: '매장 정보 변경',
  user_report: '직접 신고',
};

async function rainOn(regionCode: string, date: string): Promise<boolean> {
  try {
    const f = await getAdapter('weather').forecast(regionCode, date);
    return f.available && f.rain;
  } catch {
    return false;
  }
}

/** 매장 정보가 바뀌었을 때 그 장소가 방문일·방문 시각에 더 이상 맞지 않는지 */
async function stillValid(ctx: CourseContext, index: number): Promise<boolean> {
  const s = ctx.spots[index];
  if (!s.place_id) return true;
  const p = ctx.places.get(s.place_id);
  if (!p || !p.isActive) return false;
  if ((await closedPlaceIds([s.place_id], ctx.visitDate)).size) return false;
  return isVisitValid(p, ctx.plan.spots[index].startMin, s.stay_minutes);
}

/**
 * FR-052: 원래 조건(예산, 같은 시간대)에 맞는 대체 장소로 제안 버전(proposed)을 만든다.
 * 날씨가 나쁘면 실내만 후보로 한다 (BR-RT-01). 대체가 없으면 null (건너뛰기·자유시간만 제안).
 */
export async function proposeReplacement(ctx: CourseContext, index: number, type: DisruptionType): Promise<number | null> {
  const spot = ctx.spots[index];
  if (!spot?.place_id) return null;
  if (type === 'store_change' && (await stillValid(ctx, index))) return null;
  const indoorOnly = type === 'weather' || !!ctx.row.rain_expected || (await rainOn(ctx.req.region_code, ctx.visitDate));
  const alts = await listAlternatives(ctx, spot.spot_id, {});
  const from = ctx.places.get(spot.place_id)?.name ?? '장소';
  for (const item of alts.items) {
    if (item.overBudget) continue;
    if (indoorOnly && item.indoorOutdoor !== 'indoor') continue;
    const place = (await loadPlaces([item.placeId])).get(item.placeId);
    if (!place) continue;
    const r = await swapPlan(ctx, index, place);
    if (r.plan.issues.length || r.overBudgetBy > 0) continue;
    const created = await createNextVersion({
      baseCourseId: ctx.row.course_id,
      spots: r.spots,
      legs: r.legs,
      status: 'proposed',
      changeReason: `[제안] ${TYPE_LABEL[type]} 변동: ${from} → ${place.name}`,
    });
    return created.courseId;
  }
  return null;
}

export interface OpenArgs {
  courseId: number;
  spotId: number;
  type: DisruptionType;
  reason: string;
  reportedBy?: number | null;
  sourceLogId?: number | null;
}

/** 변동을 기록하고 대체안을 만든다. 같은 코스·장소·유형의 미결정 변동이 있으면 새로 만들지 않는다. */
export async function openDisruption(
  a: OpenArgs,
  /** 호출자의 트랜잭션 연결. 지정하면 이 연결로만 기록하고 대체안은 만들지 않는다(잠금 대기 방지). 커밋 뒤 ensureProposal을 호출한다. */
  db?: Db,
): Promise<{ disruptionId: number; created: boolean; proposedCourseId: number | null }> {
  const ctx = await loadCourseContext(a.courseId, db);
  const index = ctx.spots.findIndex((s) => s.spot_id === a.spotId);
  if (index < 0) throw new NotFoundError('구간을 찾을 수 없습니다');
  const placeId = ctx.spots[index].place_id;
  if (placeId) {
    const dup = await findExisting(ctx.row.course_code, placeId, a.type, true, db);
    if (dup) return { disruptionId: dup.disruption_id, created: false, proposedCourseId: dup.suggested_course_id };
  }
  // 만료: 해당 구간 시작 시각. 직접 신고는 현장에서 하므로 구간 종료 시각
  const t = ctx.plan.spots[index];
  const expiresAt = kstDateTime(ctx.visitDate, a.type === 'user_report' ? t.departMin : t.startMin);
  const id = await insertDisruption({ courseId: a.courseId, type: a.type, spotId: a.spotId, reason: a.reason, expiresAt, reportedBy: a.reportedBy, sourceLogId: a.sourceLogId }, db);
  if (db) return { disruptionId: id, created: true, proposedCourseId: null };
  const proposed = await proposeReplacement(ctx, index, a.type).catch((e) => {
    console.error('[disruption] 대체안 생성 실패', e);
    return null;
  });
  if (proposed) await setSuggestion(id, proposed);
  return { disruptionId: id, created: true, proposedCourseId: proposed };
}

/** 대체안이 아직 없는 미결정 변동에 대체안을 만든다. 트랜잭션 안에서 만든 변동의 후처리용(커밋 뒤 호출). */
export async function ensureProposal(disruptionId: number): Promise<number | null> {
  const d = await getDisruption(disruptionId);
  if (!d || d.user_decision !== 'pending' || d.suggested_course_id || !d.affected_spot_id) return d?.suggested_course_id ?? null;
  const ctx = await loadCourseContext(d.course_id);
  if (!['active', 'in_use'].includes(ctx.row.status)) return null;
  const idx = ctx.spots.findIndex((s) => s.spot_id === d.affected_spot_id);
  if (idx < 0) return null;
  const proposed = await proposeReplacement(ctx, idx, d.disruption_type);
  if (proposed) await setSuggestion(disruptionId, proposed);
  return proposed;
}

/** FR-051: 변동 유형, 영향 장소, 사유를 알림으로 보낸다. 감지 시각과 알림 시각을 남긴다 (SC-005). */
async function notifyDisruption(id: number): Promise<void> {
  const d = await getDisruption(id);
  if (!d) return;
  const place = d.affected_place_name ?? '일정';
  await notifyCourseOwner(d.course_id, {
    type: 'disruption',
    disruptionId: id,
    title: `[${TYPE_LABEL[d.disruption_type]}] ${place}에 변동이 있어요`,
    body: `${d.reason}\n${d.suggested_course_id ? '대체 코스를 확인하고 승인해 주세요.' : '건너뛰기나 자유시간 중에서 선택할 수 있어요.'}`,
  });
  await markNotified(id);
}

/** 감시 작업 1회: 감지 → 대체안 → 알림. 새로 만든 변동 id를 돌려준다. */
export async function runDisruptionWatch(scope: DetectScope, now: Date = new Date()): Promise<{ detected: number; created: number[] }> {
  const issues = await detectDisruptions(scope, now);
  const created: number[] = [];
  for (const i of issues) {
    try {
      const r = await openDisruption({ courseId: i.courseId, spotId: i.spotId, type: i.type, reason: i.reason });
      if (!r.created) continue;
      created.push(r.disruptionId);
      await notifyDisruption(r.disruptionId);
    } catch (e) {
      console.error('[disruption]', e);
    }
  }
  return { detected: issues.length, created };
}

/** 응답 형식 (contracts Disruption). 미결정 제안에는 원본과 대체안 비교를 붙인다 (FR-053). */
export async function disruptionView(d: DisruptionRow) {
  let comparison: unknown = null;
  if (d.user_decision === 'pending' && d.suggested_course_id) {
    try {
      const base = await loadCourseContext(d.course_id);
      const prop = await loadCourseContext(d.suggested_course_id);
      comparison = await buildComparison(base, replanOfCourse(base, prop));
    } catch (e) {
      console.error('[disruption] 비교 생성 실패', e);
    }
  }
  return {
    disruptionId: d.disruption_id,
    type: d.disruption_type,
    reason: d.reason,
    decision: d.user_decision,
    affectedSpotId: d.affected_spot_id,
    affectedPlaceName: d.affected_place_name,
    comparison,
    noAlternative: d.user_decision === 'pending' && !d.suggested_course_id,
    options: d.user_decision !== 'pending' ? [] : d.suggested_course_id ? ['approved', 'rejected', 'skipped', 'freetime'] : ['rejected', 'skipped', 'freetime'],
    expiresAt: d.expires_at,
    detectedAt: d.detected_at,
    notifiedAt: d.notified_at,
    createdAt: d.created_at,
  };
}

async function expireOne(d: DisruptionRow) {
  await setDecision(d.disruption_id, 'expired');
  await discardProposal(d.suggested_course_id);
}

/** 기간이 지난 미결정 변동을 expired로, 제안 버전을 보관 상태로 바꾼다. 원본 코스는 그대로 유지한다 (Edge Cases). */
export async function expireDue(now: Date = new Date(), courseCode?: string): Promise<number> {
  const rows = await query<{ disruption_id: number; suggested_course_id: number | null }>(
    pool,
    `SELECT d.disruption_id, d.suggested_course_id FROM disruption d JOIN course c ON c.course_id = d.course_id
      WHERE d.user_decision = 'pending' AND d.expires_at IS NOT NULL AND d.expires_at < ? ${courseCode ? 'AND c.course_code = ?' : ''}`,
    courseCode ? [nowKst(now).text, courseCode] : [nowKst(now).text],
  );
  for (const r of rows) {
    await exec(pool, `UPDATE disruption SET user_decision = 'expired', decided_at = CURRENT_TIMESTAMP WHERE disruption_id = ? AND user_decision = 'pending'`, [r.disruption_id]);
    await discardProposal(r.suggested_course_id);
  }
  return rows.length;
}

/** 기준 버전이 바뀐 변동을 현재 버전에 맞춰 다시 계산한다. 장소가 이미 빠졌으면 만료 처리. */
async function recompute(d: DisruptionRow, cur: { course_id: number }): Promise<never> {
  await discardProposal(d.suggested_course_id);
  const ctx = await loadCourseContext(cur.course_id);
  const idx = ctx.spots.findIndex((s) => s.place_id != null && s.place_id === d.affected_place_id);
  if (idx < 0) {
    await setDecision(d.disruption_id, 'expired');
    throw new ConflictError('STALE_PROPOSAL', '코스가 이미 바뀌어 이 제안은 더 이상 적용할 수 없습니다');
  }
  await rebase(d.disruption_id, cur.course_id, ctx.spots[idx].spot_id);
  const proposed = await proposeReplacement(ctx, idx, d.disruption_type).catch(() => null);
  if (proposed) await setSuggestion(d.disruption_id, proposed);
  const fresh = (await getDisruption(d.disruption_id))!;
  throw new ConflictError('STALE_PROPOSAL', '코스가 그 사이 바뀌어 제안을 다시 계산했습니다. 새 제안을 확인해 주세요', { disruption: await disruptionView(fresh) });
}

export type DecisionInput = 'approved' | 'rejected' | 'skipped' | 'freetime';

/**
 * FR-054: 사용자가 승인해야만 코스를 바꾼다. 거부·만료하면 원본을 유지하고 제안은 보관한다.
 * 제안의 기준 버전이 현재 버전이 아니면 409 후 다시 계산한다.
 */
export async function decideDisruption(d: DisruptionRow, decision: DecisionInput, opts: { cancelReservation?: boolean; now?: Date } = {}): Promise<{ courseId: number }> {
  if (d.user_decision !== 'pending') throw new ConflictError('ALREADY_DECIDED', '이미 결정한 변동입니다');
  if (d.expires_at && d.expires_at < nowKst(opts.now).text) {
    await expireOne(d);
    throw new ConflictError('PROPOSAL_EXPIRED', '제안 시간이 지나 원래 코스를 유지합니다');
  }
  const cur = await currentVersionOf(d.course_code);
  if (!cur) throw new NotFoundError('코스를 찾을 수 없습니다');
  if (decision === 'rejected') {
    await discardProposal(d.suggested_course_id);
    await setDecision(d.disruption_id, 'rejected');
    return { courseId: cur.course_id };
  }
  await assertModifiable(cur as any, null, opts.now);
  if (cur.course_id !== d.course_id) return recompute(d, cur);

  const cancel = !!opts.cancelReservation;
  if (decision === 'approved') {
    if (!d.suggested_course_id) throw new ConflictError('NO_PROPOSAL', '승인할 대체안이 없습니다. 건너뛰기나 자유시간을 선택해 주세요');
    const done = await withTransaction(async (c) => {
      const r = await promoteProposed(d.suggested_course_id!, { cancelReservations: cancel }, c);
      await setDecision(d.disruption_id, 'approved', c);
      return r;
    });
    await cancelExternal(done.externalIds);
    return { courseId: done.courseId };
  }

  const ctx = await loadCourseContext(cur.course_id);
  const idx = ctx.spots.findIndex((s) => s.spot_id === d.affected_spot_id);
  if (idx < 0) throw new ConflictError('NO_SPOT', '대상 구간을 찾을 수 없습니다');
  const name = ctx.places.get(ctx.spots[idx].place_id ?? 0)?.name ?? '구간';
  const r = decision === 'skipped' ? await skipPlan(ctx, idx) : await freeTimePlan(ctx, idx);
  const created = await withTransaction(async (c) => {
    const v = await createNextVersion(
      {
        baseCourseId: cur.course_id,
        spots: r.spots,
        legs: r.legs,
        changeReason: decision === 'skipped' ? `구간 건너뛰기: ${name}` : `자유시간으로 전환: ${name}`,
        cancelReservations: cancel,
      },
      c,
    );
    await setDecision(d.disruption_id, decision, c);
    return v;
  });
  await cancelExternal(created.externalIds);
  await discardProposal(d.suggested_course_id);
  return { courseId: created.courseId };
}

export type { Decision };
