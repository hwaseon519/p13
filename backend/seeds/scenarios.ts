/** 코스 시나리오 정의: 상태·버전 체인·변동 종류를 미리 정한다. 실제 일정 생성은 seed.ts가 한다. */
import { addDays } from './util.js';

export type Kind = 'generating' | 'failed' | 'active' | 'in_use' | 'completed';
export interface DisruptionSpec {
  type: 'weather' | 'closure' | 'traffic' | 'booking' | 'store_change' | 'user_report';
  decision: 'pending' | 'approved' | 'rejected' | 'freetime' | 'expired';
  v2: 'proposed' | 'in_use' | 'archived' | null;
  needOutdoor?: boolean;
  needBooking?: boolean;
  tempClosure?: boolean;
  freeTime?: boolean;
  logChange?: boolean;
  expired?: boolean;
}
export interface Scn {
  idx: number;
  kind: Kind;
  chain: number; // 버전 수(제안 제외)
  dayOffset: number;
  guest?: boolean;
  nearby?: boolean;
  region?: string; // 지정 시 사용
  owner?: string; // 지정 시 사용
  special?: 'burst' | 'all1' | 'dup1' | 'dup2';
  dis?: DisruptionSpec;
}

export function buildScenarios(today: string, rand: (n: number) => number): Scn[] {
  const s: Scn[] = [];
  const push = (x: Omit<Scn, 'idx'>) => s.push({ idx: s.length, ...x });
  void today;
  void addDays;
  for (let i = 0; i < 3; i++) push({ kind: 'generating', chain: 1, dayOffset: 1 + rand(8) });
  for (let i = 0; i < 5; i++) push({ kind: 'failed', chain: 1, dayOffset: 1 + rand(9), guest: i === 4 });
  // active: 14 (체인 1x8, 2x4, 3x2), 비회원 1
  const aChains = [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3];
  aChains.forEach((c, i) => push({ kind: 'active', chain: c, dayOffset: 1 + ((i * 5) % 14), guest: i === 7, nearby: i === 3 || i === 10 }));
  // in_use: 변동 시나리오 10개
  const dis: [Scn['dayOffset'], DisruptionSpec, number][] = [
    [0, { type: 'weather', decision: 'pending', v2: 'proposed', needOutdoor: true }, 2],
    [0, { type: 'weather', decision: 'approved', v2: 'in_use', needOutdoor: true }, 2],
    [0, { type: 'closure', decision: 'pending', v2: 'proposed', tempClosure: true }, 2],
    [0, { type: 'closure', decision: 'rejected', v2: 'archived', tempClosure: true }, 2],
    [1, { type: 'traffic', decision: 'pending', v2: null }, 1],
    [0, { type: 'booking', decision: 'pending', v2: 'proposed', needBooking: true }, 2],
    [0, { type: 'user_report', decision: 'freetime', v2: 'in_use', freeTime: true }, 2],
    [1, { type: 'store_change', decision: 'expired', v2: 'archived', logChange: true }, 2],
    [1, { type: 'booking', decision: 'expired', v2: null, needBooking: true, expired: true }, 1],
    [2, { type: 'user_report', decision: 'pending', v2: null }, 1],
  ];
  dis.forEach(([d, spec, chain], i) => push({ kind: 'in_use', chain, dayOffset: d, dis: spec, guest: i === 4, nearby: i === 8 }));
  // completed: 52 (체인 1x38, 2x11, 3x3)
  const cChains: number[] = [...Array(38).fill(1), ...Array(11).fill(2), ...Array(3).fill(3)];
  cChains.forEach((c, i) => push({ kind: 'completed', chain: c, dayOffset: -(1 + ((i * 7) % 20)), nearby: i === 5 || i === 20 }));
  return s;
}
