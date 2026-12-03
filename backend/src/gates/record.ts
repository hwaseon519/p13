import { pool, exec, type Db } from '../db/pool.js';
import type { GateCode } from './GateError.js';

/** FR-095: 게이트 발생과 해제를 기록한다. */
export async function recordGate(
  args: { gate: GateCode; entityType: string; entityId?: number | null; memberId?: number | null; reason: string },
  db: Db = pool,
): Promise<number> {
  const res = await exec(
    db,
    `INSERT INTO gate_event (gate_code, related_entity_type, related_entity_id, member_id, trigger_reason)
     VALUES (?, ?, ?, ?, ?)`,
    [args.gate, args.entityType, args.entityId ?? null, args.memberId ?? null, args.reason.slice(0, 500)],
  );
  return res.insertId;
}

export async function resolveGate(
  eventId: number,
  args: { resolvedBy: number | null; note?: string | null; status?: 'resolved' | 'rejected' },
  db: Db = pool,
): Promise<void> {
  await exec(
    db,
    `UPDATE gate_event SET status = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP, resolution_note = ?
      WHERE event_id = ?`,
    [args.status ?? 'resolved', args.resolvedBy, args.note ?? null, eventId],
  );
}
