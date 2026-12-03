export type GateCode = 'G0' | 'G1' | 'G2' | 'G3' | 'G4';
export type ReleaseActor = 'user' | 'store_admin' | 'admin';

export interface GateInfo {
  gate: GateCode;
  reason: string;
  releaseActor: ReleaseActor;
  nextActions: string[];
}

/** FR-091: 모든 게이트 차단은 사유, 해제 주체, 다음 행동을 함께 돌려준다. */
export class GateError extends Error {
  constructor(
    public info: GateInfo,
    public extra: { contactPhone?: string | null; fields?: Record<string, string>; gateEventId?: number } = {},
  ) {
    super(info.reason);
  }
  toJSON() {
    return {
      code: 'GATE_BLOCKED',
      message: this.info.reason,
      gate: this.info.gate,
      releaseActor: this.info.releaseActor,
      nextActions: this.info.nextActions,
      contactPhone: this.extra.contactPhone ?? null,
      ...(this.extra.fields ? { fields: this.extra.fields } : {}),
    };
  }
}
