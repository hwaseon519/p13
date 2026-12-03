/**
 * 2차 T045·T057 (R2-12 · FR-323, R2-6 · FR-261): 관리자 등록·수정·일괄 등록이 함께 쓰는 입력 검증.
 * 1차 제휴매장 경로(place-change.service.ts)는 그대로 두고, 같은 G4 규칙(g4Fields)을 재사용한다.
 */
import { z } from 'zod';
import { CATEGORIES } from '../courses/catalog.js';
import { g4Fields, type G4Values } from '../../gates/g4.js';

export const PHOTO_LICENSES = ['owner', 'kogl-1', 'kogl-2', 'kogl-3', 'kogl-4', 'cc-by', 'cc-by-sa', 'cc0'] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간 형식은 HH:MM 입니다');
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional();

export const adminPlaceFields = {
  name: z.string().trim().min(1, '장소명을 입력해 주세요').max(100),
  category: z.string().refine((c) => c in CATEGORIES, '알 수 없는 업종입니다'),
  regionCode: z.string().min(1, '지역을 선택해 주세요').max(20),
  address: z.string().trim().min(1, '주소를 입력해 주세요').max(300),
  lat: z.number({ invalid_type_error: '위도를 숫자로 입력해 주세요' }).min(33, '국내 위도(33~39)를 입력해 주세요').max(39, '국내 위도(33~39)를 입력해 주세요'),
  lng: z.number({ invalid_type_error: '경도를 숫자로 입력해 주세요' }).min(124, '국내 경도(124~132)를 입력해 주세요').max(132, '국내 경도(124~132)를 입력해 주세요'),
  avgPrice: opt(z.number().int('평균 가격은 원 단위 정수로 입력해 주세요')),
  openTime: opt(hhmm),
  closeTime: opt(hhmm),
  breakStart: opt(hhmm),
  breakEnd: opt(hhmm),
  avgStayMinutes: opt(z.number().int().min(10, '체류 시간은 10분 이상').max(600, '체류 시간은 600분 이하')),
  indoorOutdoor: z.enum(['indoor', 'outdoor', 'both'], { errorMap: () => ({ message: '실내/실외를 선택해 주세요' }) }),
  parkingAvailable: opt(z.boolean()),
  bookingAvailable: opt(z.boolean()),
  phone: opt(z.string().trim().max(20)),
  description: opt(z.string().trim().max(2000)),
  moodTags: opt(z.string().trim().max(200)),
  photoUrl: opt(z.string().trim().max(500)),
  photoSource: opt(z.string().trim().max(200)),
  photoLicense: opt(z.string().trim().max(20)),
};
export const adminPlaceSchema = z.object({
  ...adminPlaceFields,
  mergeInto: z.number().int().positive().nullable().optional(),
  forceSeparate: z.boolean().default(false),
});
export type AdminPlaceInput = z.infer<typeof adminPlaceSchema>;
export const adminPlacePatchSchema = z
  .object(adminPlaceFields)
  .partial()
  .extend({ changeReason: z.string().trim().min(1, '변경 사유를 입력해 주세요').max(500) });
export type AdminPlacePatch = z.infer<typeof adminPlacePatchSchema>;

/** 사진 규칙: https 주소만, 출처와 이용 유형을 함께. 유형은 정해진 값만 (FR-261) */
export function photoFields(v: { photoUrl?: string | null; photoSource?: string | null; photoLicense?: string | null }): Record<string, string> {
  const f: Record<string, string> = {};
  if (!v.photoUrl) return f;
  if (!/^https:\/\/[^\s]+$/i.test(v.photoUrl)) f.photoUrl = '사진 주소는 https:// 로 시작해야 합니다';
  if (!v.photoSource) f.photoSource = '사진 출처를 입력해 주세요';
  if (!v.photoLicense) f.photoLicense = '사진 이용 유형을 선택해 주세요';
  else if (!(PHOTO_LICENSES as readonly string[]).includes(v.photoLicense)) f.photoLicense = `이용 유형은 ${PHOTO_LICENSES.join(', ')} 중 하나입니다`;
  return f;
}

/** G4(시간 순서·가격)와 사진 규칙을 한 번에. touched는 이번에 바뀌는 항목 */
export function placeValueFields(values: G4Values & Parameters<typeof photoFields>[0], touched: Set<string>): Record<string, string> {
  const g4Touched = new Set([...touched].filter((k) => ['openTime', 'closeTime', 'breakStart', 'breakEnd', 'avgPrice'].includes(k))) as Set<keyof G4Values>;
  const f = g4Fields(values, g4Touched);
  if (touched.has('photoUrl') || touched.has('photoSource') || touched.has('photoLicense')) Object.assign(f, photoFields(values));
  return f;
}

/** 입력 항목 → place 컬럼 */
export const COLUMN_OF: Record<string, string> = {
  name: 'name', category: 'category', regionCode: 'region_code', address: 'address', lat: 'latitude', lng: 'longitude',
  avgPrice: 'avg_price', openTime: 'open_time', closeTime: 'close_time', breakStart: 'break_start', breakEnd: 'break_end',
  avgStayMinutes: 'avg_stay_minutes', indoorOutdoor: 'indoor_outdoor', parkingAvailable: 'parking_available',
  bookingAvailable: 'booking_available', phone: 'phone', description: 'description', moodTags: 'mood_tags',
  photoUrl: 'photo_url', photoSource: 'photo_source', photoLicense: 'photo_license',
};
