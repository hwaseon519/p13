import type { Transport } from '../routing/types.js';
import type { Slot } from '../../modules/courses/catalog.js';

export interface Candidate {
  placeId: number;
  name: string;
  category: string;
  slot: Slot;
  indoorOutdoor: 'indoor' | 'outdoor' | 'both';
  lat: number;
  lng: number;
  /** 1인 평균 가격 */
  avgPrice: number;
  rating: number | null;
  reviewCount: number;
  openMin: number | null;
  closeMin: number | null;
  breakStartMin: number | null;
  breakEndMin: number | null;
  stayMinutes: number;
  moodTags: string[];
  parking: boolean | null;
  description: string | null;
}

export interface EngineInput {
  candidates: Candidate[];
  timeFrom: number;
  timeTo: number;
  budgetTotal: number;
  partySize: number;
  transport: Transport;
  /** 취향 코드 → 가중치 (요청 취향 + 학습 가중치 병합) */
  prefs: Record<string, number>;
  mood: string | null;
  indoorOutdoorPref: 'any' | 'indoor' | 'outdoor';
  rain: boolean;
  rainFromMinute: number | null;
  /** 2차 R2-8: 강수 형태. 없으면 rain이 true일 때 비로 본다. */
  precipType?: 'none' | 'rain' | 'snow' | 'mixed';
  /** 다양성: 같은 회원의 최근 코스에 쓰인 장소 */
  recentPlaceIds: Set<number>;
  /** 결정적인 변주를 위한 시드 */
  seed: number;
  travel: (from: Candidate, to: Candidate) => Promise<number>;
}

export interface EngineSpot {
  placeId: number;
  stayMinutes: number;
}

export type EngineResult =
  | { ok: true; spots: EngineSpot[]; rationale: string[] }
  | { ok: false; kind: 'budget' | 'no_candidate' | 'engine'; reason: string };

export interface RecommendationEngine {
  name: 'rule' | 'claude';
  recommend(input: EngineInput): Promise<EngineResult>;
}
