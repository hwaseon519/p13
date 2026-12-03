import { exec } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { hasConsent } from './consent.js';

/** 진단 응답으로 저장하는 초기 가중치. 요청에서 명시한 취향(+1.5)과 같은 척도이다. */
export const DIAGNOSIS_WEIGHT = 1.5;

/**
 * FR-013: 회원이 취향 동의(preference)를 했을 때만 user_pref_weight에 저장한다.
 * 비회원이거나 동의가 없으면 저장하지 않고 false를 돌려준다.
 */
export async function saveTasteDiagnosis(memberId: number | null, answers: { category: 'food' | 'activity'; code: string }[]): Promise<boolean> {
  if (!memberId || !answers.length || !(await hasConsent(memberId, 'preference'))) return false;
  await withTransaction(async (c) => {
    for (const a of answers) {
      await exec(
        c,
        `INSERT INTO user_pref_weight (member_id, pref_category, pref_code, weight, updated_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE weight = VALUES(weight), updated_at = CURRENT_TIMESTAMP`,
        [memberId, a.category, a.code, DIAGNOSIS_WEIGHT],
      );
    }
  });
  return true;
}
