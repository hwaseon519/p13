import type { Role } from '@/api/types';
import { ROLE_LABEL, checkAccess, type AccessMeta } from './permissions';

export interface Feature {
  id: string;
  code: string; // 화면 ID
  title: string;
  desc: string;
  roles: string[]; // 대상 역할 배지
  to: string;
  cta: string;
  access: AccessMeta;
  /** 권한이 없을 때의 해제 방법 안내(로그인 전/후) */
  unlock: { guest: string; wrongRole: string };
  wrongRoleReason?: string;
}

export const FEATURES: Feature[] = [
  { id: 'recommend', code: 'S1·S2', title: '맞춤 코스 추천', desc: '지역·일시·예산·동행·취향·이동수단을 입력하면 이동 동선과 비용까지 맞춘 하루 코스를 만들어 드려요.', roles: ['비회원', '사용자'], to: '/courses/new', cta: '코스 만들기', access: {}, unlock: { guest: '', wrongRole: '' } },
  { id: 'modify', code: 'S3', title: '코스 수정', desc: '마음에 안 드는 장소를 대안과 비교해 바꾸고, 예산 초과 여부를 바로 확인해요.', roles: ['비회원', '사용자'], to: '/my/courses', cta: '내 코스에서 고르기', access: {}, unlock: { guest: '', wrongRole: '' } },
  { id: 'reserve', code: 'S4', title: '장소 예약', desc: '코스 안의 예약 가능한 장소를 시간대와 대기 현황을 보며 예약해요. (시뮬레이션)', roles: ['사용자(회원)'], to: '/my/courses', cta: '예약하러 가기', access: { roles: ['user'], permissions: ['reservation:manage_own'] }, unlock: { guest: '로그인하거나 회원가입하면 예약할 수 있어요. 진행 중인 비회원 코스는 계정으로 옮겨져요.', wrongRole: '사용자(회원) 계정으로 로그인해 주세요.' }, wrongRoleReason: '사용자(회원) 권한이 필요합니다' },
  { id: 'live', code: 'S5', title: '실시간 재구성', desc: '날씨·휴무·교통 변동이 생기면 대체 코스를 비교해 승인하거나 거부해요.', roles: ['비회원', '사용자'], to: '/my/courses', cta: '이용 중 코스 보기', access: {}, unlock: { guest: '', wrongRole: '' } },
  { id: 'review', code: 'S6', title: '이용 후 평가', desc: '다녀온 장소를 별점과 후기로 남기면 다음 추천에 반영돼요.', roles: ['사용자(회원)'], to: '/my/courses', cta: '평가하러 가기', access: { roles: ['user'], permissions: ['review:create'] }, unlock: { guest: '로그인하거나 회원가입하면 평가를 남길 수 있어요.', wrongRole: '사용자(회원) 계정으로 로그인해 주세요.' }, wrongRoleReason: '사용자(회원) 권한이 필요합니다' },
  { id: 'store', code: 'S7', title: '제휴 매장 관리', desc: '영업시간·휴무·평균 가격을 직접 고치고 변경 이력과 검수 상태를 확인해요.', roles: ['제휴매장관리자'], to: '/partner/places', cta: '내 매장 관리', access: { roles: ['store_admin'], permissions: ['place:manage_own'] }, unlock: { guest: '제휴매장관리자 계정으로 로그인해 주세요. 계정은 운영자가 만들어 드려요.', wrongRole: '제휴매장관리자 계정이 필요해요. 운영자에게 문의해 주세요.' }, wrongRoleReason: '제휴매장관리자 권한이 필요합니다' },
  { id: 'gov', code: 'S8', title: '지역 관광 정보', desc: '지역 관광지와 행사를 등록하고 중복 장소는 병합하거나 따로 등록해요.', roles: ['지자체담당자'], to: '/gov/places', cta: '관광 정보 등록', access: { roles: ['gov_admin'], permissions: ['place:register_gov'] }, unlock: { guest: '지자체담당자 계정으로 로그인해 주세요. 계정은 운영자가 만들어 드려요.', wrongRole: '지자체담당자 계정이 필요해요. 운영자에게 문의해 주세요.' }, wrongRoleReason: '지자체담당자 권한이 필요합니다' },
  { id: 'moderation', code: 'S9', title: '운영 검수', desc: '보류된 평가와 가격 변경을 반영 또는 반려로 판정해요.', roles: ['운영자'], to: '/admin/moderation', cta: '검수 대기열', access: { roles: ['admin'], permissions: ['moderation:review'] }, unlock: { guest: '운영자 계정으로 로그인해 주세요.', wrongRole: '운영자 계정이 필요해요.' }, wrongRoleReason: '운영자 권한이 필요합니다' },
];

export interface FeatureAccess {
  ok: boolean;
  reason?: string;
  unlock?: string;
  needsLogin?: boolean;
}

/** 현재 사용자 기준으로 카드 버튼을 열지, 막으면 사유와 해제 방법은 무엇인지 계산한다. */
export function featureAccess(f: Feature, me: { role: Role; permissions: readonly string[] } | null): FeatureAccess {
  const r = checkAccess(f.access, me);
  if (r.ok) return { ok: true };
  if (r.reason === 'login') return { ok: false, needsLogin: true, reason: '로그인이 필요합니다', unlock: f.unlock.guest };
  const need = f.wrongRoleReason ?? `${(r.needRoles ?? []).map((x) => ROLE_LABEL[x]).join('·')} 권한이 필요합니다`;
  return { ok: false, reason: need, unlock: f.unlock.wrongRole };
}
