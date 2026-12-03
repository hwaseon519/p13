import type request from 'supertest';
import { pool, exec, one } from '../src/db/pool.js';
import { makePlace, validCourseBody, waitCourse } from './helpers.js';

/** 코스를 만들고 생성이 끝날 때까지 기다린다. 성공하면 active 코스를 돌려준다. */
export async function createCourse(agent: request.Agent, regionCode: string, over: Record<string, unknown> = {}) {
  const res = await agent.post('/api/v1/courses').send(validCourseBody(regionCode, over));
  if (res.status !== 202) throw new Error(`코스 생성 요청 실패 ${res.status} ${JSON.stringify(res.body)}`);
  const c = await waitCourse(agent, res.body.courseCode);
  if (c.status !== 'active') throw new Error(`코스 생성 실패 ${JSON.stringify(c.block)}`);
  return c;
}

/** 확정(in_use)까지 */
export async function createInUseCourse(agent: request.Agent, regionCode: string, over: Record<string, unknown> = {}) {
  const c = await createCourse(agent, regionCode, over);
  const r = await agent.post(`/api/v1/courses/${c.courseCode}/confirm`);
  if (r.status !== 200) throw new Error(`확정 실패 ${r.status}`);
  return r.body;
}

export async function insertReservation(spotId: number, placeId: number, memberId: number, status = 'confirmed', time = '2030-01-01 12:00:00') {
  const r = await exec(
    pool,
    `INSERT INTO reservation (spot_id, place_id, member_id, reserved_time, party_size, status, external_booking_id) VALUES (?,?,?,?,?,?,?)`,
    [spotId, placeId, memberId, time, 2, status, `SIM-T${spotId}`],
  );
  await exec(pool, `UPDATE course_spot SET reservation_status = ? WHERE spot_id = ?`, [status === 'waiting' ? 'waiting' : 'reserved', spotId]);
  return r.insertId;
}

export const reservationRow = (id: number) => one(pool, 'SELECT * FROM reservation WHERE reservation_id = ?', [id]);
export const courseRowOf = (code: string, versionNo: number) =>
  one(pool, 'SELECT * FROM course WHERE course_code = ? AND version_no = ?', [code, versionNo]);

export { makePlace };
