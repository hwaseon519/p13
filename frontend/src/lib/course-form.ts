import type { CompanionType, CourseRequest, Preference, Transport } from '@/api/types';

export const COMPANIONS: { value: CompanionType; label: string }[] = [
  { value: 'alone', label: '혼자' },
  { value: 'couple', label: '연인' },
  { value: 'friends', label: '친구' },
  { value: 'family', label: '가족' },
  { value: 'kids', label: '아이 동반' },
];
export const FOODS = [
  { value: 'korean', label: '한식' },
  { value: 'western', label: '양식' },
  { value: 'japanese', label: '일식' },
  { value: 'chinese', label: '중식' },
  { value: 'cafe', label: '카페' },
];
export const ACTIVITIES = [
  { value: 'exhibition', label: '전시' },
  { value: 'sightseeing', label: '관광' },
  { value: 'shopping', label: '쇼핑' },
  { value: 'walk', label: '산책' },
  { value: 'experience', label: '체험' },
  { value: 'festival', label: '축제' },
];
export const MOODS = [
  { value: '', label: '상관없음' },
  { value: 'quiet', label: '조용한' },
  { value: 'lively', label: '활기찬' },
  { value: 'sentimental', label: '감성적인' },
  { value: 'romantic', label: '로맨틱한' },
  { value: 'active', label: '활동적인' },
  { value: 'relaxed', label: '여유로운' },
];
export const TRANSPORTS: { value: Transport; label: string }[] = [
  { value: 'walk', label: '도보' },
  { value: 'car', label: '자동차' },
  { value: 'public_transit', label: '대중교통' },
];

export interface CourseForm {
  regionCode: string;
  includeNearby: boolean;
  visitDate: string;
  timeFrom: string;
  timeTo: string;
  budgetType: 'total' | 'per_person';
  budgetAmount: number | '';
  companionType: CompanionType;
  partySize: number | '';
  foods: string[];
  activities: string[];
  mood: string;
  indoorOutdoorPref: 'any' | 'indoor' | 'outdoor';
  transport: Transport;
  consented: boolean;
}

export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const defaultForm = (): CourseForm => ({
  regionCode: '',
  includeNearby: false,
  visitDate: localDate(1),
  timeFrom: '10:00',
  timeTo: '21:00',
  budgetType: 'total',
  budgetAmount: 50000,
  companionType: 'couple',
  partySize: 2,
  foods: [],
  activities: [],
  mood: '',
  indoorOutdoorPref: 'any',
  transport: 'public_transit',
  consented: false,
});

/** FR-011: 방문일은 오늘 이후, 시작<종료, 예산·인원은 양수. */
export function validateForm(f: CourseForm, today = localDate(0)): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.regionCode) e.regionCode = '지역을 선택해 주세요';
  if (!f.visitDate) e.visitDate = '방문일을 입력해 주세요';
  else if (f.visitDate < today) e.visitDate = '방문일은 오늘 이후여야 합니다';
  if (!f.timeFrom || !f.timeTo) e.time = '시작과 종료 시각을 입력해 주세요';
  else if (f.timeFrom >= f.timeTo) e.time = '시작 시각이 종료 시각보다 앞서야 합니다';
  if (!(Number(f.budgetAmount) > 0)) e.budgetAmount = '예산은 0보다 커야 합니다';
  if (!(Number(f.partySize) >= 1) || !Number.isInteger(Number(f.partySize))) e.partySize = '인원은 1명 이상이어야 합니다';
  if (f.companionType === 'alone' && Number(f.partySize) > 1) e.partySize = '혼자 이용은 1명입니다';
  return e;
}

export function toRequest(f: CourseForm): CourseRequest {
  const preferences: Preference[] = [
    ...f.foods.map((code) => ({ category: 'food' as const, code })),
    ...f.activities.map((code) => ({ category: 'activity' as const, code })),
  ];
  return {
    regionCode: f.regionCode,
    includeNearby: f.includeNearby,
    visitDate: f.visitDate,
    timeFrom: f.timeFrom,
    timeTo: f.timeTo,
    budgetType: f.budgetType,
    budgetAmount: Number(f.budgetAmount),
    companionType: f.companionType,
    partySize: Number(f.partySize),
    preferences,
    ...(f.mood ? { mood: f.mood } : {}),
    indoorOutdoorPref: f.indoorOutdoorPref,
    transport: f.transport,
    consented: f.consented,
  };
}

/** 예산 바에 쓸 전체 예산. 1인당이면 인원을 곱한다. */
export function totalBudget(f: CourseForm): number {
  const a = Number(f.budgetAmount) || 0;
  return f.budgetType === 'per_person' ? a * (Number(f.partySize) || 1) : a;
}

/** 기존 코스의 조건으로 S1 입력값을 채운다("조건 다시 정하기", FR-034). 서버가 취향 코드를 돌려주지 않으므로 음식·활동은 비워 둔다. */
export function formFromCourse(r: import('@/api/types').CourseRequestView): CourseForm {
  return {
    ...defaultForm(),
    regionCode: r.regionCode,
    includeNearby: !!r.includeNearby,
    visitDate: r.visitDate,
    timeFrom: r.timeFrom,
    timeTo: r.timeTo,
    budgetType: r.budgetType,
    budgetAmount: r.budgetAmount,
    companionType: r.companionType ?? 'couple',
    partySize: r.partySize,
    mood: r.mood ?? '',
    indoorOutdoorPref: r.indoorOutdoorPref ?? 'any',
    transport: r.transport,
    consented: true, // 이미 동의하고 만든 코스의 조건이다
  };
}
