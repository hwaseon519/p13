/** 2차 R2-6 (FR-262): 업종 → 기본 그림 */
const MAP: Record<string, string> = {
  korean: 'food', western: 'food', japanese: 'food', chinese: 'food',
  cafe: 'cafe',
  sightseeing: 'sight', walk: 'sight',
  experience: 'experience', exhibition: 'experience', shopping: 'experience',
  festival: 'festival',
};
export const categoryImage = (category?: string | null) => `/images/category/${MAP[category ?? ''] ?? 'etc'}.svg`;

/** 사진 이용 유형 표시 이름 */
export const LICENSE_LABEL: Record<string, string> = {
  owner: '권리자 제공',
  'kogl-1': '공공누리 제1유형',
  'kogl-2': '공공누리 제2유형',
  'kogl-3': '공공누리 제3유형',
  'kogl-4': '공공누리 제4유형',
  'cc-by': 'CC BY',
  'cc-by-sa': 'CC BY-SA',
  cc0: 'CC0',
};
