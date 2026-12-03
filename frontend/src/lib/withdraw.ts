import type { ConsentType } from '@/api/types';

export const CONSENT_ITEMS: { type: ConsentType; title: string; desc: string }[] = [
  { type: 'location', title: '위치 정보 수집·이용', desc: '선택한 지역과 이동 경로를 코스 추천에 쓰기 위해 저장합니다.' },
  { type: 'preference', title: '취향 정보 수집·이용', desc: '선호 음식·활동·분위기와 평가 내용을 다음 추천에 반영합니다.' },
  { type: 'companion', title: '동행자 정보 수집·이용', desc: '동행 유형과 인원을 코스 구성에 반영합니다.' },
  { type: 'push', title: '푸시 알림 수신', desc: '화면을 닫은 동안 일정 변동 알림을 받습니다.' },
];

/** 바뀐 동의 항목만이 아니라 전체 상태를 보낸다(서버가 같은 유형은 하나만 활성으로 둔다). */
export function consentPayload(agreed: Record<ConsentType, boolean>): { type: ConsentType; agreed: boolean }[] {
  return CONSENT_ITEMS.map((c) => ({ type: c.type, agreed: !!agreed[c.type] }));
}
export function consentsChanged(current: ConsentType[], agreed: Record<ConsentType, boolean>): boolean {
  return CONSENT_ITEMS.some((c) => current.includes(c.type) !== !!agreed[c.type]);
}

export const WITHDRAW_DELETED = ['이메일·닉네임(익명 처리)', '취향 프로필', '동의 기록', '코스 조건(동행자·취향·분위기)과 알림', '로그인 세션과 담당 매장 연결'];
export const WITHDRAW_KEPT = ['정상 평가의 별점(익명, 장소 평점에 반영된 채 유지. 후기 본문은 삭제)', '예약의 정산 기록(익명)', '변경 이력·검수 이력(변경자는 익명 처리)'];

export interface ActiveReservation {
  reservationId: number;
  placeName: string;
  status: string;
  reservedTime?: string;
}
/** 탈퇴 요청 본문. 취소를 확인한 예약이 없으면 필드를 생략한다. */
export function withdrawBody(password: string, reservations: ActiveReservation[], confirmed: boolean) {
  return { password, ...(confirmed && reservations.length ? { confirmCancelReservationIds: reservations.map((r) => r.reservationId) } : {}) };
}
