import type { PoolConnection } from 'mysql2/promise';
import { pool, exec, query, one } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getAdapter } from '../../adapters/index.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import type { PlanLeg, PlanSpot } from './planner.js';
import { persistSpotTimes } from './context.js';

/** data-model §5: 코스 새 버전 생성 규칙. 모든 단계는 한 트랜잭션에서 처리한다 (A6). */

export type VersionStatus = 'active' | 'in_use' | 'proposed';

export interface CreateVersionArgs {
  /** 이 버전에서 파생하는 현재 버전 */
  baseCourseId: number;
  spots: PlanSpot[];
  legs: PlanLeg[];
  /** 생략하면 기준 버전의 상태를 이어받는다. proposed는 승인 전 제안이며 기준 버전을 건드리지 않는다. */
  status?: VersionStatus;
  changeReason: string;
  /** 사라지는 장소의 활성 예약 취소를 사용자가 확인했는지 */
  cancelReservations?: boolean;
  /** 조건을 다시 정한 경우의 새 요청 */
  requestId?: number;
  engine?: 'rule' | 'claude';
  weatherApplied?: boolean;
  rainExpected?: boolean;
  rationale?: string | null;
  /** 2차 R2-8: 새로 조회한 강수 형태·시작 시각·시간대. 생략하면 기준 버전 값을 이어받는다. */
  precip?: { type: string | null; from: string | null; part: string | null };
}

export interface CreatedVersion {
  courseId: number;
  versionNo: number;
  status: string;
  cancelledReservationIds: number[];
}

/** 제안(proposed)은 이력 번호를 쓰지 않도록 이 값 이상의 임시 번호를 받는다. 승인되면 다음 실제 번호로 바뀐다. */
export const PROPOSAL_VERSION_BASE = 10000;

const ACTIVE_RESERVATION = ['pending', 'waiting', 'confirmed'];

async function lockCourse(conn: PoolConnection, courseId: number) {
  const r = await one(conn, 'SELECT * FROM course WHERE course_id = ? FOR UPDATE', [courseId]);
  if (!r) throw new NotFoundError('코스를 찾을 수 없습니다');
  return r;
}

function assertBaseCurrent(base: any) {
  if (!['active', 'in_use'].includes(base.status)) {
    throw new ConflictError('STALE_VERSION', '이미 다른 버전으로 바뀐 코스입니다. 화면을 새로 고쳐 주세요');
  }
}

/**
 * 기준 버전의 활성 예약을 새 버전의 같은 장소 spot으로 옮긴다.
 * 사라지는 장소에 활성 예약이 있으면 취소 확인이 있을 때만 진행한다 (없으면 409 RESERVATION_CANCEL_REQUIRED).
 * 취소한 예약의 외부 예약 번호를 돌려준다. 외부 취소는 커밋 뒤에 호출자가 처리한다.
 */
async function moveReservations(
  conn: PoolConnection,
  baseId: number,
  newId: number,
  cancel: boolean,
): Promise<{ cancelledIds: number[]; externalIds: string[] }> {
  const reservations = await query(
    conn,
    `SELECT r.reservation_id, r.place_id, r.status, r.reserved_time, r.external_booking_id, p.name AS place_name
       FROM reservation r
       JOIN course_spot s ON s.spot_id = r.spot_id
       JOIN place p ON p.place_id = r.place_id
      WHERE s.course_id = ? AND r.status IN (?)`,
    [baseId, ACTIVE_RESERVATION],
  );
  if (!reservations.length) return { cancelledIds: [], externalIds: [] };
  const newSpots = await query<{ spot_id: number; place_id: number | null }>(conn, 'SELECT spot_id, place_id FROM course_spot WHERE course_id = ?', [newId]);
  const kept: { r: any; spotId: number }[] = [];
  const gone: any[] = [];
  for (const r of reservations) {
    const ns = newSpots.find((s) => s.place_id === r.place_id);
    if (ns) kept.push({ r, spotId: ns.spot_id });
    else gone.push(r);
  }
  if (gone.length && !cancel) {
    throw new ConflictError('RESERVATION_CANCEL_REQUIRED', '바뀌는 장소에 예약이 있습니다. 예약 취소를 확인해 주세요', {
      reservations: gone.map((r) => ({
        reservationId: r.reservation_id,
        placeId: r.place_id,
        placeName: r.place_name,
        status: r.status,
        reservedTime: r.reserved_time,
      })),
    });
  }
  for (const k of kept) {
    await exec(conn, 'UPDATE reservation SET spot_id = ?, updated_at = CURRENT_TIMESTAMP WHERE reservation_id = ?', [k.spotId, k.r.reservation_id]);
    await exec(conn, 'UPDATE course_spot SET reservation_status = ? WHERE spot_id = ?', [k.r.status === 'waiting' ? 'waiting' : 'reserved', k.spotId]);
  }
  for (const g of gone) {
    await exec(conn, `UPDATE reservation SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE reservation_id = ?`, [g.reservation_id]);
  }
  return { cancelledIds: gone.map((g) => g.reservation_id), externalIds: gone.map((g) => g.external_booking_id).filter(Boolean) };
}

async function cancelExternal(ids: string[]): Promise<void> {
  const booking = getAdapter('booking');
  for (const id of ids) await booking.cancel(id).catch(() => undefined);
}

async function nextRealNo(conn: PoolConnection, code: string): Promise<number> {
  const max = await one<{ m: number | null }>(conn, 'SELECT MAX(version_no) AS m FROM course WHERE course_code = ? AND version_no < ?', [code, PROPOSAL_VERSION_BASE]);
  return Number(max?.m ?? 0) + 1;
}
async function nextProposalNo(conn: PoolConnection, code: string): Promise<number> {
  const max = await one<{ m: number | null }>(conn, 'SELECT MAX(version_no) AS m FROM course WHERE course_code = ? AND version_no >= ?', [code, PROPOSAL_VERSION_BASE]);
  return Number(max?.m ?? PROPOSAL_VERSION_BASE - 1) + 1;
}

async function insertVersion(conn: PoolConnection, base: any, a: CreateVersionArgs, status: string): Promise<{ courseId: number; versionNo: number }> {
  const versionNo = status === 'proposed' ? await nextProposalNo(conn, base.course_code) : await nextRealNo(conn, base.course_code);
  const res = await exec(
    conn,
    `INSERT INTO course (course_code, request_id, member_id, version_no, status, parent_course_id, change_reason, engine,
                         weather_applied, rain_expected, rationale, precip_type, precip_from, precip_part)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      base.course_code,
      a.requestId ?? base.request_id,
      base.member_id,
      versionNo,
      status,
      base.course_id,
      a.changeReason.slice(0, 500),
      a.engine ?? base.engine,
      a.weatherApplied ?? base.weather_applied,
      a.rainExpected ?? base.rain_expected,
      a.rationale === undefined ? base.rationale : a.rationale,
      // 2차 R2-8 (FR-284): 새 버전도 같은 날씨 요약을 이어 받는다
      a.precip ? a.precip.type : base.precip_type ?? null,
      a.precip ? a.precip.from : base.precip_from ?? null,
      a.precip ? a.precip.part : base.precip_part ?? null,
    ],
  );
  const courseId = res.insertId;
  const ids: number[] = [];
  for (let i = 0; i < a.spots.length; i++) {
    const s = a.spots[i];
    const r = await exec(
      conn,
      'INSERT INTO course_spot (course_id, spot_type, place_id, visit_order, stay_minutes, estimated_cost) VALUES (?,?,?,?,?,?)',
      [courseId, s.spotType, s.placeId, i + 1, s.stayMinutes, s.estimatedCost],
    );
    ids.push(r.insertId);
  }
  for (const l of a.legs) {
    await exec(
      conn,
      'INSERT INTO course_leg (course_id, from_spot_id, to_spot_id, transport, travel_minutes, distance_km, is_estimated) VALUES (?,?,?,?,?,?,?)',
      [courseId, ids[l.fromIndex], ids[l.toIndex], l.transport, l.travelMinutes, l.distanceKm, l.isEstimated],
    );
  }
  // 2차 R2-4·R2-5 (FR-243, FR-256): 새 버전의 방문 시각도 저장한다.
  await persistSpotTimes(courseId, conn);
  return { courseId, versionNo };
}

async function createInTx(conn: PoolConnection, a: CreateVersionArgs): Promise<CreatedVersion & { externalIds: string[] }> {
  const base = await lockCourse(conn, a.baseCourseId);
  assertBaseCurrent(base);
  const status = a.status ?? base.status;
  const created = await insertVersion(conn, base, a, status);
  if (status === 'proposed') return { ...created, status, cancelledReservationIds: [], externalIds: [] };
  const moved = await moveReservations(conn, base.course_id, created.courseId, !!a.cancelReservations);
  await exec(conn, `UPDATE course SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [base.course_id]);
  return { ...created, status, cancelledReservationIds: moved.cancelledIds, externalIds: moved.externalIds };
}

/** 새 버전을 만들고 이전 버전을 archived로 바꾼다. conn을 주면 호출자의 트랜잭션 안에서 처리하고, 외부 예약 취소는 호출자가 한다. */
export async function createNextVersion(a: CreateVersionArgs, conn?: PoolConnection): Promise<CreatedVersion & { externalIds: string[] }> {
  if (conn) return createInTx(conn, a);
  const r = await withTransaction((c) => createInTx(c, a));
  await cancelExternal(r.externalIds);
  return r;
}

async function promoteInTx(conn: PoolConnection, proposedId: number, cancel: boolean) {
  const proposed = await lockCourse(conn, proposedId);
  if (proposed.status !== 'proposed') throw new ConflictError('NOT_PROPOSED', '승인할 수 있는 제안이 아닙니다');
  if (!proposed.parent_course_id) throw new ConflictError('STALE_PROPOSAL', '제안의 기준 코스를 찾을 수 없습니다');
  const base = await lockCourse(conn, proposed.parent_course_id);
  if (!['active', 'in_use'].includes(base.status)) {
    throw new ConflictError('STALE_PROPOSAL', '제안의 기준 코스가 이미 바뀌었습니다');
  }
  const moved = await moveReservations(conn, base.course_id, proposedId, cancel);
  const versionNo = await nextRealNo(conn, base.course_code);
  await exec(conn, `UPDATE course SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE course_id = ?`, [base.course_id]);
  await exec(conn, 'UPDATE course SET status = ?, version_no = ?, updated_at = CURRENT_TIMESTAMP WHERE course_id = ?', [base.status, versionNo, proposedId]);
  return { courseId: proposedId, versionNo, status: base.status as string, cancelledReservationIds: moved.cancelledIds, externalIds: moved.externalIds };
}

/**
 * 승인된 제안을 현재 버전으로 올린다. 재구성 제안은 승인 시점까지 예약 이동과 이전 버전 보관을 미룬다 (§5-5).
 * 기준 버전이 이미 현재 버전이 아니면 409 STALE_PROPOSAL.
 */
export async function promoteProposed(proposedCourseId: number, opts: { cancelReservations?: boolean } = {}, conn?: PoolConnection) {
  if (conn) return promoteInTx(conn, proposedCourseId, !!opts.cancelReservations);
  const r = await withTransaction((c) => promoteInTx(c, proposedCourseId, !!opts.cancelReservations));
  await cancelExternal(r.externalIds);
  return r;
}

/** 거부·만료된 제안을 이력에 남기지 않는 보관 상태로 바꾼다 */
export async function discardProposal(courseId: number | null | undefined): Promise<void> {
  if (!courseId) return;
  await exec(
    pool,
    `UPDATE course SET status = 'archived', discarded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE course_id = ? AND status = 'proposed'`,
    [courseId],
  );
}

export { cancelExternal };
