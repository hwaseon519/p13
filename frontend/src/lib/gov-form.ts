import type { GovPlaceInput } from '@/api/types';

export const GOV_CATEGORIES = [
  { value: 'korean', label: '한식' },
  { value: 'western', label: '양식' },
  { value: 'japanese', label: '일식' },
  { value: 'chinese', label: '중식' },
  { value: 'cafe', label: '카페' },
  { value: 'exhibition', label: '전시' },
  { value: 'sightseeing', label: '관광' },
  { value: 'shopping', label: '쇼핑' },
  { value: 'walk', label: '산책' },
  { value: 'experience', label: '체험' },
  { value: 'festival', label: '축제' },
];

export interface GovForm {
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  category: string;
  indoorOutdoor: '' | 'indoor' | 'outdoor' | 'both';
  description: string;
  openTime: string;
  closeTime: string;
  eventStart: string;
  eventEnd: string;
  phone: string;
}

export const emptyGovForm = (): GovForm => ({
  name: '', address: '', latitude: '', longitude: '', category: '', indoorOutdoor: '', description: '', openTime: '', closeTime: '', eventStart: '', eventEnd: '', phone: '',
});

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** 아직 입력하지 않은 항목. required는 등록에 꼭 필요한 항목, optional은 비어 있어도 등록되지만 추천 품질에 영향이 있는 항목. */
export function missingItems(f: GovForm): { required: string[]; optional: string[] } {
  const required: string[] = [];
  if (!f.name.trim()) required.push('장소명');
  if (!f.address.trim()) required.push('주소');
  if (f.latitude.trim() === '') required.push('위도');
  if (f.longitude.trim() === '') required.push('경도');
  if (!f.category) required.push('업종');
  if (!f.indoorOutdoor) required.push('실내·실외');
  const optional: string[] = [];
  if (!f.description.trim()) optional.push('설명');
  if (!f.openTime || !f.closeTime) optional.push('영업시간');
  if (!f.eventStart || !f.eventEnd) optional.push('행사 기간(상시 운영이면 비워 둬요)');
  return { required, optional };
}

export function validateGov(f: GovForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = '장소명을 입력해 주세요';
  if (!f.address.trim()) e.address = '주소를 입력해 주세요';
  const lat = Number(f.latitude);
  const lng = Number(f.longitude);
  if (f.latitude.trim() === '') e.latitude = '위도를 입력해 주세요';
  else if (!Number.isFinite(lat) || lat < -90 || lat > 90) e.latitude = '위도는 -90~90 사이 숫자입니다';
  if (f.longitude.trim() === '') e.longitude = '경도를 입력해 주세요';
  else if (!Number.isFinite(lng) || lng < -180 || lng > 180) e.longitude = '경도는 -180~180 사이 숫자입니다';
  if (!f.category) e.category = '업종을 선택해 주세요';
  if (!f.indoorOutdoor) e.indoorOutdoor = '실내·실외를 선택해 주세요';
  if (!!f.openTime !== !!f.closeTime) e[f.closeTime ? 'openTime' : 'closeTime'] = '영업 시작과 종료 시간을 함께 입력해 주세요';
  else if (f.openTime && f.closeTime && toMin(f.openTime) >= toMin(f.closeTime)) e.closeTime = '종료 시간은 시작 시간보다 늦어야 합니다';
  if (!!f.eventStart !== !!f.eventEnd) e[f.eventStart ? 'eventEnd' : 'eventStart'] = '행사 시작일과 종료일을 함께 입력해 주세요';
  else if (f.eventStart && f.eventEnd && f.eventStart > f.eventEnd) e.eventEnd = '행사 종료일은 시작일보다 빠를 수 없습니다';
  return e;
}

export function toGovPayload(f: GovForm): GovPlaceInput {
  return {
    name: f.name.trim(),
    address: f.address.trim(),
    latitude: Number(f.latitude),
    longitude: Number(f.longitude),
    category: f.category,
    indoorOutdoor: f.indoorOutdoor as 'indoor' | 'outdoor' | 'both',
    ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(f.openTime && f.closeTime ? { openTime: f.openTime, closeTime: f.closeTime } : {}),
    ...(f.eventStart && f.eventEnd ? { eventStart: f.eventStart, eventEnd: f.eventEnd } : {}),
    ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
  };
}

/** FR-077: 행사 종료일 다음 날부터 추천 후보에서 빠진다. */
export const eventEnded = (eventEnd: string | null | undefined, today: string) => !!eventEnd && eventEnd < today;
