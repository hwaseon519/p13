import { createRouter, createWebHistory, type RouteRecordRaw, type Router } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { checkAccess, type AccessMeta } from '@/lib/permissions';

declare module 'vue-router' {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface RouteMeta extends AccessMeta {
    title?: string;
    /** 로그인한 사용자만 쓰는 화면이면 true(헤더·가드 보조). */
    layout?: 'plain';
  }
}

export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('@/views/HomeView.vue'), meta: { title: '하루코스' } },
  { path: '/login', name: 'login', component: () => import('@/views/auth/LoginView.vue'), meta: { title: '로그인' } },
  { path: '/signup', name: 'signup', component: () => import('@/views/auth/SignupView.vue'), meta: { title: '회원가입' } },
  { path: '/forbidden', name: 'forbidden', component: () => import('@/views/ForbiddenView.vue'), meta: { title: '접근 권한 없음' } },

  // US1 - 비회원도 사용(FR-002)
  { path: '/courses/new', name: 'course-new', component: () => import('@/views/courses/CourseNewView.vue'), meta: { title: '방문 조건 입력' } },
  { path: '/courses/:courseCode', name: 'course-result', component: () => import('@/views/courses/CourseResultView.vue'), meta: { title: '코스 결과' }, props: true },
  { path: '/my/courses', name: 'my-courses', component: () => import('@/views/courses/MyCoursesView.vue'), meta: { title: '내 코스' } },

  // US2~US8 화면. 권한 가드는 meta로 건다.
  { path: '/courses/:courseCode/modify', name: 'course-modify', component: () => import('@/views/ModifyView.vue'), meta: { title: '코스 수정(S3)' }, props: true },
  { path: '/courses/:courseCode/history', name: 'course-history', component: () => import('@/views/CourseHistoryView.vue'), meta: { title: '코스 변경 이력' }, props: true },
  { path: '/courses/:courseCode/reservations', name: 'course-reservations', component: () => import('@/views/ReservationView.vue'), meta: { title: '장소 예약(S4)', roles: ['user'], permissions: ['reservation:manage_own'] }, props: true },
  { path: '/courses/:courseCode/live', name: 'course-live', component: () => import('@/views/LiveView.vue'), meta: { title: '이용 중(S5)' }, props: true },
  { path: '/courses/:courseCode/review', name: 'course-review', component: () => import('@/views/ReviewView.vue'), meta: { title: '이용 후 평가(S6)', roles: ['user'], permissions: ['review:create'] }, props: true },
  { path: '/partner/places', name: 'partner-places', component: () => import('@/views/PartnerPlacesView.vue'), meta: { title: '제휴 매장 관리(S7)', roles: ['store_admin'], permissions: ['place:manage_own'] } },
  { path: '/gov/places', name: 'gov-places', component: () => import('@/views/GovPlacesView.vue'), meta: { title: '지역 관광 정보(S8)', roles: ['gov_admin'], permissions: ['place:register_gov'] } },
  { path: '/admin/moderation', name: 'admin-moderation', component: () => import('@/views/ModerationView.vue'), meta: { title: '운영 검수', roles: ['admin'], permissions: ['moderation:review'] } },
  // 2차 R2-11~13 운영자 화면
  { path: '/admin/dashboard', name: 'admin-dashboard', component: () => import('@/views/admin/DashboardView.vue'), meta: { title: '운영 현황판', roles: ['admin'], permissions: ['dashboard:admin'] } },
  { path: '/admin/places', name: 'admin-places', component: () => import('@/views/admin/PlacesView.vue'), meta: { title: '장소 관리', roles: ['admin'], permissions: ['place:manage_all'] } },
  { path: '/admin/places/import', name: 'admin-place-import', component: () => import('@/views/admin/PlaceImportView.vue'), meta: { title: 'CSV 일괄 등록', roles: ['admin', 'gov_admin'] } },
  { path: '/admin/regions', name: 'admin-regions', component: () => import('@/views/admin/RegionsView.vue'), meta: { title: '운영 지역 관리', roles: ['admin'], permissions: ['region:manage'] } },
  { path: '/admin/accounts', name: 'admin-accounts', component: () => import('@/views/admin/AccountsView.vue'), meta: { title: '계정·권한 관리', roles: ['admin'], permissions: ['account:manage'] } },

  { path: '/my/account', name: 'my-account', component: () => import('@/views/AccountView.vue'), meta: { title: '내 계정', requiresAuth: true } },

  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue'), meta: { title: '페이지를 찾을 수 없음' } },
];

/** redirect 쿼리는 같은 출처의 경로만 허용한다(오픈 리다이렉트 방지). */
export function safeRedirect(r: unknown): string {
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/';
}

export function installGuards(router: Router) {
  router.beforeEach(async (to) => {
    const auth = useAuthStore();
    const meta = { ...to.meta } as AccessMeta;
    // 권한이 필요 없는 화면도 헤더 표시를 위해 로그인 상태를 한 번은 확인한다.
    await auth.ensureLoaded();
    const r = checkAccess(meta, auth.me);
    if (r.ok) return true;
    if (r.reason === 'login') return { name: 'login', query: { redirect: to.fullPath } };
    return { name: 'forbidden', query: { from: to.fullPath, ...(r.needRoles ? { roles: r.needRoles.join(',') } : {}), ...(r.needPermissions ? { perms: r.needPermissions.join(',') } : {}) } };
  });
  router.afterEach((to) => {
    document.title = to.meta.title ? `${to.meta.title} - 하루코스` : '하루코스';
  });
}

export function createAppRouter() {
  const router = createRouter({
    history: createWebHistory(),
    routes,
    scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  });
  installGuards(router);
  return router;
}
