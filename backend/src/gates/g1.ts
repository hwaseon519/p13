import { GateError } from './GateError.js';
import { recordGate } from './record.js';

/** FR-019 G1: 엔진·지도·날씨 실패와 검증 실패. 해제 주체는 사용자(재시도 또는 조건 변경). */
export async function g1Block(args: { reason: string; courseId?: number | null; memberId?: number | null; kind?: 'engine' | 'budget' | 'no_candidate' | 'validation' }) {
  const id = await recordGate({ gate: 'G1', entityType: 'course', entityId: args.courseId ?? null, memberId: args.memberId ?? null, reason: args.reason });
  const budgetish = args.kind === 'budget' || args.kind === 'no_candidate';
  return {
    gateEventId: id,
    info: {
      gate: 'G1' as const,
      reason: args.reason,
      releaseActor: 'user' as const,
      nextActions: budgetish ? ['change_conditions'] : ['retry', 'change_conditions'],
    },
  };
}
export const toGateError = (b: Awaited<ReturnType<typeof g1Block>>) => new GateError(b.info, { gateEventId: b.gateEventId });
