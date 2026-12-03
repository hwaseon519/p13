import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { pool, exec } from '../../src/db/pool.js';
import { clearSettingsCache } from '../../src/db/settings.js';
import { judgeReview, normalizeComment } from '../../src/gates/g3.js';
import { makeMember, makePlace, makeRegion } from '../helpers.js';
import { makeCourseFixture, uniqueComment } from '../helpers-a.js';

let region: string;
let places: number[];
beforeAll(async () => {
  region = await makeRegion('G3R', 'G3구');
  places = [];
  for (let i = 0; i < 6; i++) places.push(await makePlace({ regionCode: region }));
});
afterEach(async () => {
  await exec(pool, `UPDATE app_setting SET setting_value = '3' WHERE setting_key = 'review.burst_count'`);
  await exec(pool, `UPDATE app_setting SET setting_value = '24' WHERE setting_key = 'review.burst_hours'`);
  clearSettingsCache();
});

/** 이미 제출된 장소 평가를 분 단위로 과거에 만든다. */
async function seedReviews(memberId: number, ratings: number[], minutesAgo: number[], comments: (string | null)[] = []) {
  const c = await makeCourseFixture({ memberId, regionCode: region, placeIds: places.slice(0, ratings.length), status: 'completed' });
  for (const [i, r] of ratings.entries()) {
    await exec(
      pool,
      `INSERT INTO spot_review (course_id, place_id, member_id, rating, comment, created_at) VALUES (?,?,?,?,?, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE))`,
      [c.courseId, places[i], memberId, r, comments[i] ?? null, minutesAgo[i]],
    );
  }
  return c;
}
const sub = (courseId: number, ratings: number[], comments: (string | undefined)[] = []) => ({
  courseId,
  spotReviews: ratings.map((rating, i) => ({ placeId: places[i], rating, comment: comments[i] })),
});

describe('G3 규칙 ① 24시간 내 극단 별점 3회 이상', () => {
  it('이전 1회 + 이번 1회 = 2회는 통과', async () => {
    const m = await makeMember();
    await seedReviews(m.memberId, [5], [60]);
    const v = await judgeReview(m.memberId, sub(1, [5]));
    expect(v.held).toBe(false);
    expect(v.rules).toEqual([]);
  });

  it('이전 2회 + 이번 1회 = 3회는 보류', async () => {
    const m = await makeMember();
    await seedReviews(m.memberId, [5, 1], [60, 120]);
    const v = await judgeReview(m.memberId, sub(1, [5]));
    expect(v.held).toBe(true);
    expect(v.rules).toEqual(['burst']);
    expect(v.reasons[0]).toContain('3회');
  });

  it('이전 2회가 23시간 59분 전이면 집계, 24시간 1분 전이면 제외', async () => {
    const inside = await makeMember();
    await seedReviews(inside.memberId, [5, 5], [24 * 60 - 1, 30]);
    expect((await judgeReview(inside.memberId, sub(1, [5]))).held).toBe(true);
    const outside = await makeMember();
    await seedReviews(outside.memberId, [5, 5], [24 * 60 + 1, 30]);
    const v = await judgeReview(outside.memberId, sub(1, [5]));
    expect(v.held).toBe(false);
  });

  it('1점과 5점 모두 극단이고, 2~4점은 세지 않는다', async () => {
    const m = await makeMember();
    await seedReviews(m.memberId, [1, 5, 3, 4, 2], [10, 20, 30, 40, 50]);
    expect((await judgeReview(m.memberId, sub(1, [3]))).held).toBe(false); // 극단 2회
    expect((await judgeReview(m.memberId, sub(1, [1]))).held).toBe(true); // 극단 3회
  });

  it('다른 회원의 평가는 세지 않는다', async () => {
    const a = await makeMember();
    const b = await makeMember();
    await seedReviews(a.memberId, [5, 5], [10, 20]);
    expect((await judgeReview(b.memberId, sub(1, [5]))).held).toBe(false);
  });

  it('한 번에 극단 별점을 여러 장소에 주어도 이번 제출분이 모두 집계된다', async () => {
    const m = await makeMember();
    const v = await judgeReview(m.memberId, sub(1, [5, 5, 5]));
    expect(v.held).toBe(true);
    expect(v.rules).toContain('burst');
  });

  it('기준값은 app_setting에서 읽는다 (burst_count, burst_hours)', async () => {
    const m = await makeMember();
    await seedReviews(m.memberId, [5, 5], [10, 20]);
    await exec(pool, `UPDATE app_setting SET setting_value = '4' WHERE setting_key = 'review.burst_count'`);
    clearSettingsCache();
    expect((await judgeReview(m.memberId, sub(1, [5]))).held).toBe(false);
    await exec(pool, `UPDATE app_setting SET setting_value = '2' WHERE setting_key = 'review.burst_count'`);
    clearSettingsCache();
    expect((await judgeReview(m.memberId, sub(1, [3]))).held).toBe(true);
    await exec(pool, `UPDATE app_setting SET setting_value = '1' WHERE setting_key = 'review.burst_hours'`);
    clearSettingsCache();
    expect((await judgeReview(m.memberId, sub(1, [3]))).held).toBe(true); // 10분, 20분 전은 1시간 안
    await exec(pool, `UPDATE app_setting SET setting_value = '0.1' WHERE setting_key = 'review.burst_hours'`);
    clearSettingsCache();
    expect((await judgeReview(m.memberId, sub(1, [3]))).held).toBe(false); // 6분 이내만 집계
  });
});

describe('G3 규칙 ② 동일 후기 문구', () => {
  it('다른 회원의 평가와 공백·대소문자를 정규화한 뒤 같으면 보류', async () => {
    const other = await makeMember();
    const text = uniqueComment('Great Place');
    await seedReviews(other.memberId, [3], [10], [text]);
    const m = await makeMember();
    const noisy = `  ${text.toUpperCase().replace(' ', '   ')}\n`;
    const v = await judgeReview(m.memberId, sub(1, [3], [noisy]));
    expect(v.held).toBe(true);
    expect(v.rules).toEqual(['duplicate_text']);
  });

  it('문구가 다르면 통과하고 빈 후기는 대상이 아니다', async () => {
    const other = await makeMember();
    await seedReviews(other.memberId, [3, 3], [10, 20], ['', null]);
    const m = await makeMember();
    expect((await judgeReview(m.memberId, sub(1, [3, 3], [uniqueComment('다른'), '']))).held).toBe(false);
    expect((await judgeReview(m.memberId, sub(1, [3], ['   ']))).held).toBe(false);
    expect((await judgeReview(m.memberId, sub(1, [3], [undefined]))).held).toBe(false);
  });

  it('normalizeComment', () => {
    expect(normalizeComment('  A \t b\nC ')).toBe('a b c');
    expect(normalizeComment(null)).toBe('');
    expect(normalizeComment('   ')).toBe('');
  });
});

describe('G3 규칙 ③ 코스의 평가 장소가 모두 1점', () => {
  it('모두 1점이면 보류, 하나라도 2점 이상이면 통과', async () => {
    const m = await makeMember();
    const all = await judgeReview(m.memberId, sub(1, [1]));
    expect(all.held).toBe(true);
    expect(all.rules).toEqual(['all_one_star']);
    const mixed = await judgeReview(m.memberId, sub(1, [1, 2]));
    expect(mixed.rules).not.toContain('all_one_star');
    expect(mixed.held).toBe(false);
  });
});

describe('G3 복수 규칙', () => {
  it('여러 규칙에 걸리면 사유를 모두 돌려준다', async () => {
    const other = await makeMember();
    const text = uniqueComment('복수');
    await seedReviews(other.memberId, [3], [10], [text]);
    const m = await makeMember();
    const v = await judgeReview(m.memberId, sub(1, [1, 1, 1], [text, undefined, undefined]));
    expect(v.held).toBe(true);
    expect(v.rules.sort()).toEqual(['all_one_star', 'burst', 'duplicate_text']);
    expect(v.reasons).toHaveLength(3);
  });
});
