/** 업종·취향 코드. 프로토타입(UC_01 화면설계)의 FOODS, ACTS 목록을 코드로 옮겼다. */
export type Slot = 'meal' | 'cafe' | 'act';

export const CATEGORIES: Record<string, { label: string; slot: Slot; defaultStay: number }> = {
  korean: { label: '한식', slot: 'meal', defaultStay: 60 },
  western: { label: '양식', slot: 'meal', defaultStay: 70 },
  japanese: { label: '일식', slot: 'meal', defaultStay: 60 },
  chinese: { label: '중식', slot: 'meal', defaultStay: 60 },
  cafe: { label: '카페', slot: 'cafe', defaultStay: 45 },
  exhibition: { label: '전시', slot: 'act', defaultStay: 70 },
  sightseeing: { label: '관광', slot: 'act', defaultStay: 80 },
  shopping: { label: '쇼핑', slot: 'act', defaultStay: 70 },
  walk: { label: '산책', slot: 'act', defaultStay: 60 },
  experience: { label: '체험', slot: 'act', defaultStay: 90 },
  festival: { label: '축제', slot: 'act', defaultStay: 90 },
};

export const FOOD_CODES = ['korean', 'western', 'japanese', 'chinese', 'cafe'] as const;
export const ACTIVITY_CODES = ['exhibition', 'sightseeing', 'shopping', 'walk', 'experience', 'festival'] as const;

export const MOOD_LABELS: Record<string, string> = {
  quiet: '조용한',
  lively: '활기찬',
  sentimental: '감성적인',
  romantic: '로맨틱한',
  active: '활동적인',
  relaxed: '여유로운',
};

export const slotOf = (category: string): Slot => CATEGORIES[category]?.slot ?? 'act';
export const labelOf = (category: string): string => CATEGORIES[category]?.label ?? category;
