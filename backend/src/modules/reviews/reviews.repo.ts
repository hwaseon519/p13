import { pool, one, query, exec, type Db } from '../../db/pool.js';

export interface OwnedCourseRow {
  course_id: number;
  course_code: string;
  member_id: number | null;
  status: string;
  completed_at: string;
}

/** 현재 버전 코스와 완료 시각(완료 후에는 갱신하지 않는 updated_at). 소유 판정은 호출하는 쪽이 한다. */
export async function currentCourseOf(courseCode: string, db: Db = pool): Promise<OwnedCourseRow | undefined> {
  return one<OwnedCourseRow>(
    db,
    `SELECT c.course_id, c.course_code, c.member_id, c.status, COALESCE(c.updated_at, c.created_at) AS completed_at
       FROM v_current_course c WHERE c.course_code = ?`,
    [courseCode],
  );
}

export const placeSpotsOf = (courseId: number, db: Db = pool) =>
  query(db, `SELECT spot_id, visit_order, stay_minutes, estimated_cost, reservation_status, place_id FROM course_spot WHERE course_id = ? AND spot_type = 'place' ORDER BY visit_order`, [courseId]);

export const courseReviewOf = (courseId: number, memberId: number, db: Db = pool) =>
  one(db, 'SELECT course_review_id, review_status FROM course_review WHERE course_id = ? AND member_id = ?', [courseId, memberId]);

export interface NewSpotReview {
  placeId: number;
  rating: number;
  comment: string | null;
}

export async function insertReview(
  db: Db,
  a: {
    courseId: number;
    memberId: number;
    status: 'normal' | 'held';
    spotReviews: NewSpotReview[];
    satisfaction: number;
    routeSatisfaction: number;
    budgetFit: number;
    revisitIntent: boolean;
  },
): Promise<number> {
  for (const s of a.spotReviews) {
    await exec(db, 'INSERT INTO spot_review (course_id, place_id, member_id, rating, comment, review_status) VALUES (?,?,?,?,?,?)', [
      a.courseId,
      s.placeId,
      a.memberId,
      s.rating,
      s.comment,
      a.status,
    ]);
  }
  const r = await exec(
    db,
    `INSERT INTO course_review (course_id, member_id, satisfaction, route_satisfaction, budget_fit, revisit_intent, review_status) VALUES (?,?,?,?,?,?,?)`,
    [a.courseId, a.memberId, a.satisfaction, a.routeSatisfaction, a.budgetFit, a.revisitIntent, a.status],
  );
  return r.insertId;
}

/** 평가 묶음(코스 평가 + 같은 코스·회원의 장소 평가)의 상태를 바꾼다. */
export async function setReviewStatus(db: Db, courseId: number, memberId: number, from: 'held', to: 'normal' | 'rejected'): Promise<void> {
  await exec(db, 'UPDATE spot_review SET review_status = ? WHERE course_id = ? AND member_id = ? AND review_status = ?', [to, courseId, memberId, from]);
  await exec(db, 'UPDATE course_review SET review_status = ? WHERE course_id = ? AND member_id = ? AND review_status = ?', [to, courseId, memberId, from]);
}
