import { pool, one, query } from '../../db/pool.js';
import { ForbiddenError } from '../../lib/errors.js';
import type { AuthMember } from '../../middleware/auth.js';

/** 담당 매장의 id 목록: place_manager로 연결되었거나 소속 기관의 장소 */
export async function managedPlaceIds(member: AuthMember): Promise<number[]> {
  const rows = await query<{ place_id: number }>(
    pool,
    `SELECT place_id FROM place_manager WHERE member_id = ?
     UNION
     SELECT place_id FROM place WHERE ? IS NOT NULL AND organization_id = ?`,
    [member.id, member.organizationId, member.organizationId],
  );
  return rows.map((r) => r.place_id).sort((a, b) => a - b);
}

/** FR-005: place_manager이거나 같은 organization_id가 아니면 403. 존재 여부는 드러내지 않는다. */
export async function assertCanManagePlace(member: AuthMember | undefined, placeId: number): Promise<void> {
  if (!member) throw new ForbiddenError();
  const ok = await one(
    pool,
    `SELECT 1 AS ok FROM place p
      WHERE p.place_id = ?
        AND (EXISTS (SELECT 1 FROM place_manager m WHERE m.place_id = p.place_id AND m.member_id = ?)
             OR (? IS NOT NULL AND p.organization_id = ?))`,
    [placeId, member.id, member.organizationId, member.organizationId],
  );
  if (!ok) throw new ForbiddenError('담당 매장이 아닙니다');
}
