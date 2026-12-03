import { describe, expect, it } from 'vitest';
import type { Course } from '@/api/types';
import { changedPositions, courseStats, delta } from '@/lib/compare';
import { estimateStarts, kstNow, notModifiableReason, passedSpotIds } from '@/lib/modify';
import { toReservedTime, validateReservation } from '@/lib/reservation';
import { toSubmission, validateReview, type ReviewDraft } from '@/lib/review-form';
import { buildPatch, formFromPlace, formatLogValue, priceNeedsReview, validatePartner } from '@/lib/partner-form';
import { emptyGovForm, eventEnded, missingItems, toGovPayload, validateGov } from '@/lib/gov-form';
import { changeRate, formatRate } from '@/lib/moderation';
import { consentPayload, consentsChanged, withdrawBody } from '@/lib/withdraw';
import { diagnosisNote, needsDiagnosis, toTasteAnswers } from '@/lib/taste';
import { courseActions } from '@/lib/course-actions';
import { humanizeGate, telHref } from '@/lib/gate-actions';
import { orderedOptions, pendingCount } from '@/lib/disruption';

const course = (over: Partial<Course> = {}): Course => ({
  courseCode: 'C1', versionNo: 1, status: 'in_use', visitDate: '2026-11-20',
  budget: { total: 50000, spent: 30000, remaining: 20000, exceeded: false },
  request: { regionCode: 'R1', visitDate: '2026-11-20', timeFrom: '10:00', timeTo: '20:00', budgetType: 'total', budgetAmount: 50000, partySize: 2, transport: 'walk' },
  spots: [
    { spotId: 1, spotType: 'place', visitOrder: 1, stayMinutes: 60, estimatedCost: 10000, reservationStatus: 'none', place: { placeId: 1, name: 'A', category: 'korean', indoorOutdoor: 'indoor' } },
    { spotId: 2, spotType: 'place', visitOrder: 2, stayMinutes: 90, estimatedCost: 20000, reservationStatus: 'none', place: { placeId: 2, name: 'B', category: 'cafe', indoorOutdoor: 'indoor' } },
  ],
  legs: [{ fromSpotId: 1, toSpotId: 2, transport: 'walk', travelMinutes: 15, distanceKm: 1 }],
  ...over,
});

describe('S3 수정 로직', () => {
  it('증감 표시는 기호와 방향을 함께 준다', () => {
    expect(delta(5000, 'won')).toMatchObject({ kind: 'up', symbol: '▲', text: '+5,000원' });
    expect(delta(-30, 'min')).toMatchObject({ kind: 'down', symbol: '▼', text: '-30분' });
    expect(delta(0, 'won')).toMatchObject({ kind: 'flat', symbol: '＝' });
  });
  it('코스 요약과 바뀐 장소 위치', () => {
    const st = courseStats(course());
    expect(st).toEqual({ names: ['A', 'B'], cost: 30000, stay: 150, travel: 15 });
    expect(changedPositions(['A', 'B'], ['A', 'C'])).toEqual({ before: [1], after: [1] });
  });
  it('방문일 당일 이미 시작한 구간은 선택할 수 없다', () => {
    const starts = estimateStarts(course());
    expect(starts.get(1)).toBe(600);
    expect(starts.get(2)).toBe(675); // 10:00 + 60분 + 이동 15분
    const eleven = new Date('2026-11-20T02:00:00Z'); // 11:00 KST
    expect([...passedSpotIds(course(), eleven)]).toEqual([1]);
    expect([...passedSpotIds(course(), new Date('2026-11-20T03:00:00Z'))]).toEqual([1, 2]); // 12:00 KST
    expect(passedSpotIds(course({ visitDate: '2026-11-21' }), eleven).size).toBe(0);
  });
  it('수정 불가 사유: 완료, 방문일 경과, 상태', () => {
    const now = new Date('2026-11-20T03:00:00Z');
    expect(notModifiableReason({ status: 'completed', visitDate: '2026-11-20' }, now)).toContain('이용이 끝난');
    expect(notModifiableReason({ status: 'active', visitDate: '2026-11-19' }, now)).toContain('방문일이 지난');
    expect(notModifiableReason({ status: 'failed', visitDate: '2026-11-21' }, now)).toBeTruthy();
    expect(notModifiableReason({ status: 'in_use', visitDate: '2026-11-20' }, now)).toBeNull();
    expect(kstNow(new Date('2026-11-20T16:00:00Z')).date).toBe('2026-11-21');
  });
});

describe('S4 예약 / S5 변동', () => {
  it('예약 시각은 KST 오프셋을 붙이고 입력을 검증한다', () => {
    expect(toReservedTime('2026-11-20', '12:30')).toBe('2026-11-20T12:30:00+09:00');
    expect(validateReservation({ time: '', partySize: 2 }).time).toBeTruthy();
    expect(validateReservation({ time: '12:00', partySize: 0 }).partySize).toBeTruthy();
    expect(validateReservation({ time: '12:00', partySize: 4 })).toEqual({});
  });
  it('변동 결정 선택지는 정해진 순서로, 미결정만 센다', () => {
    expect(orderedOptions(['freetime', 'rejected', 'approved'])).toEqual(['approved', 'rejected', 'freetime']);
    expect(pendingCount([{ decision: 'pending' }, { decision: 'approved' }, { decision: 'pending' }])).toBe(2);
  });
  it('게이트 다음 행동 코드를 문장으로 바꾸고 전화 링크를 만든다', () => {
    const g = humanizeGate({ gate: 'G2', reason: 'x', releaseActor: 'user', nextActions: ['call_reservation', '직접 쓴 문장'] });
    expect(g.nextActions).toEqual(['매장에 전화로 예약해 주세요', '직접 쓴 문장']);
    expect(telHref('02 123 4567')).toBe('tel:021234567');
    expect(telHref(null)).toBeNull();
  });
});

describe('S6 평가', () => {
  const base = (): ReviewDraft => ({ spots: [{ placeId: 1, visited: true, rating: 4, comment: ' 좋아요 ' }, { placeId: 2, visited: false, rating: 0, comment: '' }], satisfaction: 4, routeSatisfaction: 3, budgetFit: 5, revisitIntent: true });
  it('방문 안 함은 제외하고 별점 없는 방문 장소는 오류', () => {
    expect(validateReview(base())).toEqual({});
    const d = base();
    d.spots[0].rating = 0;
    expect(validateReview(d)['spot-1']).toBeTruthy();
    d.spots.forEach((s) => (s.visited = false));
    expect(validateReview(d).spots).toBeTruthy();
  });
  it('제출 본문에는 방문한 장소만, 빈 후기는 생략', () => {
    const s = toSubmission(base());
    expect(s.spotReviews).toEqual([{ placeId: 1, rating: 4, comment: '좋아요' }]);
    expect(s.revisitIntent).toBe(true);
  });
  it('재방문 의사를 고르지 않으면 오류', () => {
    const d = base();
    d.revisitIntent = null;
    expect(validateReview(d).revisitIntent).toBeTruthy();
  });
});

describe('S7 제휴 매장', () => {
  const place: any = { placeId: 1, name: 'P', category: 'korean', indoorOutdoor: 'indoor', openTime: '10:00', closeTime: '21:00', breakStart: '15:00', breakEnd: '16:00', weeklyClosures: [1], tempClosures: [], avgPrice: 10000, pendingPrice: null, eventStart: null, eventEnd: null, isActive: true };
  it('G4: 종료가 시작보다 빠르거나 음수 가격이면 오류 항목을 돌려준다', () => {
    const f = formFromPlace(place);
    expect(validatePartner(f, '2026-11-20')).toEqual({});
    expect(validatePartner({ ...f, closeTime: '09:00' }, '2026-11-20').closeTime).toBeTruthy();
    expect(validatePartner({ ...f, breakEnd: '14:00' }, '2026-11-20').breakEnd).toBeTruthy();
    expect(validatePartner({ ...f, avgPrice: -1 }, '2026-11-20').avgPrice).toBeTruthy();
    expect(validatePartner({ ...f, tempClosures: ['2026-11-01'] }, '2026-11-20').tempClosures).toBeTruthy();
  });
  it('바뀐 항목만 보내고, 바뀐 것이 없으면 null', () => {
    const f = formFromPlace(place);
    f.changeReason = '사유';
    expect(buildPatch(place, f)).toBeNull();
    f.avgPrice = 12000;
    f.weeklyClosures = [1, 2];
    expect(buildPatch(place, f)).toEqual({ changeReason: '사유', weeklyClosures: [1, 2], avgPrice: 12000 });
    f.breakStart = '';
    f.breakEnd = '';
    expect(buildPatch(place, f)).toMatchObject({ breakStart: null, breakEnd: null });
  });
  it('가격 급변(30% 초과 인상, 50% 초과 인하)을 미리 알린다', () => {
    expect(priceNeedsReview(10000, 13001)).toBe(true);
    expect(priceNeedsReview(10000, 13000)).toBe(false);
    expect(priceNeedsReview(10000, 4999)).toBe(true);
    expect(priceNeedsReview(10000, 5000)).toBe(false);
    expect(priceNeedsReview(null, 99999)).toBe(false);
  });
  it('이력 값 표시', () => {
    expect(formatLogValue('weekly_closures', '0,6')).toBe('일요일, 토요일');
    expect(formatLogValue('avg_price', '12000')).toBe('12,000원');
    expect(formatLogValue('open_time', null)).toBe('없음');
  });
});

describe('S8 지자체', () => {
  it('누락 항목을 필수와 선택으로 나눈다', () => {
    const f = emptyGovForm();
    expect(missingItems(f).required).toEqual(['장소명', '주소', '위도', '경도', '업종', '실내·실외']);
    expect(missingItems(f).optional.length).toBe(3);
  });
  it('좌표 범위와 행사 기간을 검증하고 본문으로 바꾼다', () => {
    const f = { ...emptyGovForm(), name: ' 성곽 ', address: '주소', latitude: '91', longitude: '127', category: 'walk', indoorOutdoor: 'outdoor' as const, eventStart: '2026-12-02', eventEnd: '2026-12-01' };
    const e = validateGov(f);
    expect(e.latitude).toBeTruthy();
    expect(e.eventEnd).toBeTruthy();
    const ok = { ...f, latitude: '37.5', eventStart: '', eventEnd: '' };
    expect(validateGov(ok)).toEqual({});
    expect(toGovPayload(ok)).toEqual({ name: '성곽', address: '주소', latitude: 37.5, longitude: 127, category: 'walk', indoorOutdoor: 'outdoor' });
    expect(eventEnded('2026-11-19', '2026-11-20')).toBe(true);
    expect(eventEnded(null, '2026-11-20')).toBe(false);
  });
});

describe('운영 검수 / 계정', () => {
  it('가격 변동률', () => {
    expect(changeRate('10000', '13500')).toBe(35);
    expect(changeRate('10000', '4000')).toBe(-60);
    expect(changeRate(null, '1000')).toBeNull();
    expect(formatRate(35)).toBe('▲ +35%');
    expect(formatRate(-60)).toBe('▼ -60%');
    expect(formatRate(null)).toBe('산정 불가');
  });
  it('동의 항목 전체 상태를 보내고 변경 여부를 판단한다', () => {
    const a = { location: true, preference: false, companion: true, push: false };
    expect(consentPayload(a)).toHaveLength(4);
    expect(consentsChanged(['location', 'companion'], a)).toBe(false);
    expect(consentsChanged(['location'], a)).toBe(true);
  });
  it('탈퇴 본문: 취소 확인 전에는 예약 번호를 보내지 않는다', () => {
    const r = [{ reservationId: 7, placeName: 'A', status: 'confirmed' }, { reservationId: 9, placeName: 'B', status: 'waiting' }];
    expect(withdrawBody('pw', [], false)).toEqual({ password: 'pw' });
    expect(withdrawBody('pw', r, false)).toEqual({ password: 'pw' });
    expect(withdrawBody('pw', r, true)).toEqual({ password: 'pw', confirmCancelReservationIds: [7, 9] });
  });
  it('취향 진단 대상과 안내', () => {
    expect(needsDiagnosis(null)).toBe(true);
    expect(needsDiagnosis({ hasHistory: false })).toBe(true);
    expect(needsDiagnosis({ hasHistory: true })).toBe(false);
    expect(toTasteAnswers(['korean'], ['walk'])).toEqual([{ category: 'food', code: 'korean' }, { category: 'activity', code: 'walk' }]);
    expect(diagnosisNote({ consents: ['preference'] })).toContain('저장돼');
    expect(diagnosisNote({ consents: [] })).toContain('이번 코스');
    expect(diagnosisNote(null)).toContain('비회원');
  });
});

describe('코스 상태별 이동 버튼', () => {
  it('active는 수정·예약, in_use는 이용 중, completed는 평가', () => {
    const user = { role: 'user' as const };
    expect(courseActions('C1', 'active', user).map((a) => a.key)).toEqual(['modify', 'reserve', 'history']);
    expect(courseActions('C1', 'in_use', user).map((a) => a.key)).toEqual(['live', 'modify', 'reserve', 'history']);
    expect(courseActions('C1', 'completed', user).map((a) => a.key)).toEqual(['review', 'history']);
    expect(courseActions('C1', 'failed', user)).toEqual([]);
  });
  it('권한이 없으면 숨기지 않고 사유와 해제 방법을 붙여 막는다', () => {
    const guest = courseActions('C1', 'active', null).find((a) => a.key === 'reserve')!;
    expect(guest.blocked).toMatchObject({ needsLogin: true });
    expect(guest.blocked?.reason).toBeTruthy();
    expect(guest.blocked?.unlock).toBeTruthy();
    expect(courseActions('C1', 'active', null).find((a) => a.key === 'modify')!.blocked).toBeUndefined();
    expect(courseActions('C1', 'completed', { role: 'admin' }).find((a) => a.key === 'review')!.blocked?.needsLogin).toBe(false);
  });
});
