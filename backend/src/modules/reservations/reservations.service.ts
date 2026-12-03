import { pool, one } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getAdapter } from '../../adapters/index.js';
import { BookingFullError, BookingUnavailableError } from '../../adapters/booking/types.js';
import { g2Block } from '../../gates/g2.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { isOwner } from '../../middleware/guest.js';
import { toHHMM, toMin } from '../../lib/time.js';
import { activeReservationOfSpot, arrivalMinute, courseCtx, insertReservation, markCancelled, reservationById, spotCtx } from './reservations.repo.js';

const dateOnly = (d: unknown) => String(d).slice(0, 10);

/** 예약 가능한 코스인지와 소유를 확인한다. 소유자가 아니면 404 (FR-004). */
async function reservableSpot(req: any, courseCode: string, spotId: number, opts: { memberOnly: boolean }) {
  const c = await courseCtx(courseCode);
  if (!c || !isOwner(req, c as any)) throw new NotFoundError('코스를 찾을 수 없습니다');
  if (opts.memberOnly && c.member_id !== req.member?.id) throw new NotFoundError('코스를 찾을 수 없습니다');
  const spot = await spotCtx(c.course_id, spotId);
  if (!spot) throw new NotFoundError('코스에 없는 장소입니다');
  if (!['active', 'in_use'].includes(c.status)) throw new ConflictError('COURSE_NOT_RESERVABLE', '예약할 수 없는 상태의 코스입니다');
  if (!spot.booking_available) throw new ConflictError('BOOKING_NOT_AVAILABLE', '예약을 받지 않는 장소입니다');
  return { c, spot };
}

export async function getBookingOptions(req: any, courseCode: string, spotId: number, partySize = 1) {
  const { c, spot } = await reservableSpot(req, courseCode, spotId, { memberOnly: false });
  const date = dateOnly(c.visit_date);
  const around = await arrivalMinute(c.course_id, spotId, toMin(c.time_from)!, spot.open_min, pool);
  try {
    const a = await getAdapter('booking').availability(spot.place_id, date, around, partySize);
    return { date, suggestedTime: toHHMM(around), ...a };
  } catch (e) {
    if (e instanceof BookingUnavailableError) throw await g2Block({ placeId: spot.place_id, courseId: c.course_id, memberId: req.member?.id ?? null, phone: spot.phone, action: 'lookup' });
    throw e;
  }
}

export interface ReserveInput {
  reservedTime: string;
  partySize: number;
  joinWaitlist: boolean;
}

/** reservedTime(ISO)을 KST 날짜와 분으로 나눈다. */
function kstParts(iso: string): { date: string; minute: number } {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return { date: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export async function createReservation(req: any, courseCode: string, spotId: number, input: ReserveInput) {
  const memberId: number = req.member.id;
  const { c, spot } = await reservableSpot(req, courseCode, spotId, { memberOnly: true });

  // 시간·인원 검증 (FR-041): 방문일, 코스 시간대, 영업시간, 브레이크타임
  const { date, minute } = kstParts(input.reservedTime);
  const fields: Record<string, string> = {};
  if (date !== dateOnly(c.visit_date)) fields.reservedTime = '예약 시간은 코스 방문일이어야 합니다';
  else if (minute < toMin(c.time_from)! || minute > toMin(c.time_to)!) fields.reservedTime = `예약 시간은 코스 시간대(${c.time_from.slice(0, 5)}~${c.time_to.slice(0, 5)}) 안이어야 합니다`;
  else if (spot.open_min != null && (minute < spot.open_min || minute >= spot.close_min)) fields.reservedTime = '영업시간 안의 시간을 선택해 주세요';
  else if (spot.break_start != null && minute >= spot.break_start && minute < spot.break_end) fields.reservedTime = '브레이크타임에는 예약할 수 없습니다';
  if (Object.keys(fields).length) throw new ValidationError(fields.reservedTime, fields);

  if (await activeReservationOfSpot(spotId)) throw new ConflictError('RESERVATION_EXISTS', '이미 예약이 있는 장소입니다. 취소한 뒤 다시 예약해 주세요');

  let result;
  try {
    result = await getAdapter('booking').book(spot.place_id, input.reservedTime, input.partySize, input.joinWaitlist);
  } catch (e) {
    if (e instanceof BookingFullError) throw new ConflictError('BOOKING_FULL', '만석입니다. 대기 등록을 하시겠어요?', { canWaitlist: true });
    if (e instanceof BookingUnavailableError) throw await g2Block({ placeId: spot.place_id, courseId: c.course_id, memberId, phone: spot.phone, action: 'book' });
    throw e;
  }

  const kst = `${date} ${toHHMM(minute)}:00`;
  let id: number;
  try {
    id = await withTransaction((tx) =>
      insertReservation(tx, {
        spotId,
        placeId: spot.place_id,
        memberId,
        reservedTime: kst,
        partySize: input.partySize,
        status: result.status,
        externalBookingId: result.externalBookingId,
        isSimulated: result.isSimulated,
      }),
    );
  } catch (e) {
    // 외부 예약만 남지 않도록 되돌린다
    await getAdapter('booking').cancel(result.externalBookingId).catch(() => undefined);
    throw e;
  }
  const r = (await reservationById(id))!;
  // FR-046: 수수료 정보는 응답에 넣지 않는다
  return {
    reservationId: r.reservation_id as number,
    status: r.status as string,
    reservedTime: r.reserved_time as string,
    partySize: r.party_size as number,
    externalBookingId: (r.external_booking_id as string | null) ?? null,
    isSimulated: !!r.is_simulated,
  };
}

export async function cancelReservation(memberId: number, reservationId: number): Promise<void> {
  const r = await one(
    pool,
    `SELECT r.reservation_id, r.spot_id, r.place_id, r.member_id, r.status, r.external_booking_id, p.phone, s.course_id
       FROM reservation r JOIN place p ON p.place_id = r.place_id JOIN course_spot s ON s.spot_id = r.spot_id
      WHERE r.reservation_id = ?`,
    [reservationId],
  );
  if (!r || r.member_id !== memberId) throw new NotFoundError('예약을 찾을 수 없습니다');
  if (!['pending', 'waiting', 'confirmed'].includes(r.status)) throw new ConflictError('NOT_CANCELABLE', '취소할 수 없는 예약입니다');
  if (r.external_booking_id) {
    try {
      await getAdapter('booking').cancel(r.external_booking_id);
    } catch {
      throw await g2Block({ placeId: r.place_id, courseId: r.course_id, memberId, phone: r.phone, action: 'cancel' });
    }
  }
  await withTransaction((tx) => markCancelled(tx, r as any));
}
