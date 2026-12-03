import { pool, query, exec, type Db } from '../../db/pool.js';

export type ConsentType = 'location' | 'preference' | 'companion' | 'push';

export async function activeConsents(memberId: number, db: Db = pool): Promise<Set<ConsentType>> {
  const rows = await query<{ consent_type: ConsentType }>(
    db,
    'SELECT consent_type FROM consent WHERE member_id = ? AND withdrawn_at IS NULL',
    [memberId],
  );
  return new Set(rows.map((r) => r.consent_type));
}

export async function hasConsent(memberId: number, type: ConsentType, db: Db = pool): Promise<boolean> {
  return (await activeConsents(memberId, db)).has(type);
}

/** FR-003: 동의 저장/철회. 같은 유형은 하나만 활성으로 둔다. */
export async function setConsents(memberId: number, items: { type: ConsentType; agreed: boolean }[], db: Db = pool) {
  const current = await activeConsents(memberId, db);
  for (const it of items) {
    if (it.agreed && !current.has(it.type)) {
      await exec(db, 'INSERT INTO consent (member_id, consent_type) VALUES (?, ?)', [memberId, it.type]);
    } else if (!it.agreed && current.has(it.type)) {
      await exec(
        db,
        'UPDATE consent SET withdrawn_at = CURRENT_TIMESTAMP WHERE member_id = ? AND consent_type = ? AND withdrawn_at IS NULL',
        [memberId, it.type],
      );
    }
  }
}
