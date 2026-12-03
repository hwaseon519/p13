import type { ChangeLog, PlaceUpdate, PlaceView } from '@/api/types';

export interface PartnerForm {
  openTime: string;
  closeTime: string;
  breakStart: string;
  breakEnd: string;
  weeklyClosures: number[];
  tempClosures: string[];
  avgPrice: number | '';
  changeReason: string;
}

export const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};

export function formFromPlace(p: PlaceView): PartnerForm {
  return {
    openTime: p.openTime ?? '',
    closeTime: p.closeTime ?? '',
    breakStart: p.breakStart ?? '',
    breakEnd: p.breakEnd ?? '',
    weeklyClosures: [...p.weeklyClosures],
    tempClosures: [...p.tempClosures],
    avgPrice: p.avgPrice ?? '',
    changeReason: '',
  };
}

/** FR-071 G4와 같은 규칙: 시작 < 종료, 가격은 0 이상 정수. 서버가 최종 판정한다. */
export function validatePartner(f: PartnerForm, today: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!!f.openTime !== !!f.closeTime) e[f.closeTime ? 'openTime' : 'closeTime'] = '영업 시작과 종료 시간을 함께 입력해 주세요';
  else if (f.openTime && f.closeTime && toMin(f.openTime) >= toMin(f.closeTime)) e.closeTime = '종료 시간은 시작 시간보다 늦어야 합니다';
  if (!!f.breakStart !== !!f.breakEnd) e[f.breakEnd ? 'breakStart' : 'breakEnd'] = '브레이크 시작과 종료 시간을 함께 입력해 주세요';
  else if (f.breakStart && f.breakEnd && toMin(f.breakStart) >= toMin(f.breakEnd)) e.breakEnd = '브레이크 종료 시간은 시작 시간보다 늦어야 합니다';
  if (f.avgPrice !== '') {
    const n = Number(f.avgPrice);
    if (!Number.isFinite(n) || !Number.isInteger(n)) e.avgPrice = '평균 가격은 원 단위 정수로 입력해 주세요';
    else if (n < 0) e.avgPrice = '평균 가격은 0원 이상이어야 합니다';
  }
  if (f.tempClosures.some((d) => d < today)) e.tempClosures = '임시휴무는 오늘 이후 날짜만 등록할 수 있습니다';
  if (f.tempClosures.length > 15) e.tempClosures = '임시휴무는 15일까지 등록할 수 있습니다';
  return e;
}

const same = (a: (string | number)[], b: (string | number)[]) => [...new Set(a)].sort().join(',') === [...new Set(b)].sort().join(',');

/** 바뀐 항목만 모은 요청 본문. 바뀐 것이 없으면 null (서버가 빈 변경을 거부한다). */
export function buildPatch(orig: PlaceView, f: PartnerForm): PlaceUpdate | null {
  const o = formFromPlace(orig);
  const p: PlaceUpdate = { changeReason: f.changeReason.trim() };
  let n = 0;
  if (f.openTime !== o.openTime && f.openTime) (p.openTime = f.openTime), n++;
  if (f.closeTime !== o.closeTime && f.closeTime) (p.closeTime = f.closeTime), n++;
  if (f.breakStart !== o.breakStart) (p.breakStart = f.breakStart || null), n++;
  if (f.breakEnd !== o.breakEnd) (p.breakEnd = f.breakEnd || null), n++;
  if (!same(f.weeklyClosures, o.weeklyClosures)) (p.weeklyClosures = [...new Set(f.weeklyClosures)].sort()), n++;
  if (!same(f.tempClosures, o.tempClosures)) (p.tempClosures = [...new Set(f.tempClosures)].sort()), n++;
  if (f.avgPrice !== '' && Number(f.avgPrice) !== o.avgPrice) (p.avgPrice = Number(f.avgPrice)), n++;
  return n ? p : null;
}

/** FR-073: 30% 넘게 오르거나 50% 넘게 내리면 검수 대상. 미리 알려 주기 위한 화면용 판정이며 서버가 최종 판정한다. */
export function priceNeedsReview(oldPrice: number | null | undefined, newPrice: number): boolean {
  if (!oldPrice) return false;
  const rate = (newPrice - oldPrice) / oldPrice;
  return rate > 0.3 || rate < -0.5;
}

export const FIELD_LABEL: Record<string, string> = {
  open_time: '영업 시작',
  close_time: '영업 종료',
  break_start: '브레이크 시작',
  break_end: '브레이크 종료',
  weekly_closures: '정기휴무',
  temp_closures: '임시휴무',
  avg_price: '평균 가격',
  description: '설명',
  event_start: '행사 시작일',
  event_end: '행사 종료일',
  phone: '전화번호',
};

/** 이력 값을 사람이 읽을 형태로 바꾼다. 정기휴무는 요일 번호 목록. */
export function formatLogValue(field: string, v: string | null): string {
  if (v == null || v === '') return '없음';
  if (field === 'weekly_closures') return v.split(',').map((d) => `${DAYS[Number(d)] ?? d}요일`).join(', ');
  if (field === 'avg_price') return `${Number(v).toLocaleString('ko-KR')}원`;
  return v.replace(/,/g, ', ');
}

export const LOG_STATUS: Record<ChangeLog['reviewStatus'], { label: string; kind: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  applied: { label: '반영됨', kind: 'success' },
  approved: { label: '검수 후 반영', kind: 'success' },
  pending: { label: '검수 중', kind: 'warning' },
  rejected: { label: '반려(기존 값 유지)', kind: 'danger' },
};
