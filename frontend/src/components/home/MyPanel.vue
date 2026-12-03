<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { dashboardApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { CourseSummary } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { COURSE_STATUS } from '@/lib/status';
import { pickArr, pickMap, pickNum, section } from '@/lib/dashboard';
import { ROLE_LABEL } from '@/lib/permissions';
import StatusBadge from '../StatusBadge.vue';
import AppButton from '../AppButton.vue';

const auth = useAuthStore();
const raw = ref<unknown>(null);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    raw.value = await dashboardApi.me();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '요약을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const role = computed(() => auth.role ?? 'user');
const d = computed(() => section(raw.value, role.value));
const courseCounts = computed(() => pickMap(d.value, 'courseCounts', 'coursesByStatus', 'courses'));
const recent = computed(() => pickArr<CourseSummary>(d.value, 'recentCourses', 'recent'));
const unread = computed(() => pickNum(d.value, 'unreadNotifications', 'unreadCount', 'unread'));
const memberCounts = computed(() => pickMap(d.value, 'memberCounts', 'membersByRole', 'members'));
const gates = computed(() => pickMap(d.value, 'gates', 'gateCounts', 'gateStatus'));
const n = (v: number | null) => (v === null ? '-' : v.toLocaleString('ko-KR'));
</script>
<template>
  <section class="panel" aria-labelledby="me-h" :aria-busy="loading">
    <div class="row" style="justify-content: space-between; margin-bottom: var(--s3)">
      <h2 id="me-h" style="margin: 0">{{ auth.me?.nickname }}님의 {{ ROLE_LABEL[role] }} 요약</h2>
    </div>
    <p v-if="loading" class="muted" role="status">불러오는 중…</p>
    <div v-else-if="error" class="gate gate-warn" style="grid-template-columns: 1fr" role="alert">
      <span>▲ {{ error }}</span>
      <div class="acts"><AppButton size="sm" variant="tertiary" @click="load">다시 시도</AppButton></div>
    </div>

    <template v-else-if="role === 'user'">
      <div class="grid g4">
        <div v-for="(label, st) in { generating: '생성 중', active: '확정 전', in_use: '이용 중', completed: '이용 완료' }" :key="st" class="mini">
          <div class="small muted">{{ label }}</div><div class="mini-v num">{{ courseCounts[st] ?? 0 }}</div>
        </div>
      </div>
      <p style="margin: var(--s3) 0 0">미읽음 알림 <strong class="num">{{ n(unread) }}</strong>건</p>
      <h3 style="margin-top: var(--s4)">최근 코스</h3>
      <p v-if="!recent.length" class="muted small">아직 만든 코스가 없어요. 첫 코스를 만들어 보세요.</p>
      <ul v-else class="mylist">
        <li v-for="c in recent.slice(0, 5)" :key="c.courseCode">
          <RouterLink :to="`/courses/${c.courseCode}`">{{ c.regionName ?? c.courseCode }} · {{ c.visitDate ?? '' }}</RouterLink>
          <StatusBadge :kind="COURSE_STATUS[c.status]?.kind ?? 'neutral'" :label="COURSE_STATUS[c.status]?.label ?? c.status" />
        </li>
      </ul>
    </template>

    <div v-else-if="role === 'store_admin'" class="grid g3">
      <div class="mini"><div class="small muted">담당 매장</div><div class="mini-v num">{{ n(pickNum(d, 'managedPlaceCount', 'placeCount', 'managedPlaces')) }}</div></div>
      <div class="mini"><div class="small muted">검수 대기 가격 변경</div><div class="mini-v num">{{ n(pickNum(d, 'pendingPriceReviews', 'pendingPriceCount', 'pendingPrice')) }}</div></div>
      <div class="mini"><div class="small muted">미읽음 알림</div><div class="mini-v num">{{ n(unread) }}</div></div>
    </div>

    <div v-else-if="role === 'gov_admin'" class="grid g3">
      <div class="mini"><div class="small muted">등록한 장소</div><div class="mini-v num">{{ n(pickNum(d, 'registeredPlaceCount', 'placeCount', 'places')) }}</div></div>
      <div class="mini"><div class="small muted">미읽음 알림</div><div class="mini-v num">{{ n(unread) }}</div></div>
    </div>

    <template v-else>
      <div class="grid g3">
        <div class="mini"><div class="small muted">보류 평가</div><div class="mini-v num">{{ n(pickNum(d, 'heldReviewCount', 'pendingReviews', 'heldReviews')) }}</div></div>
        <div class="mini"><div class="small muted">검수 대기 가격 변경</div><div class="mini-v num">{{ n(pickNum(d, 'pendingPriceReviews', 'pendingPriceCount', 'pendingPrice')) }}</div></div>
        <div class="mini"><div class="small muted">검수 대기 합계</div><div class="mini-v num">{{ n(pickNum(d, 'pendingTotal', 'moderationPending', 'pending')) }}</div></div>
      </div>
      <h3 style="margin-top: var(--s4)">회원 수(역할별)</h3>
      <p v-if="!Object.keys(memberCounts).length" class="muted small">집계 정보가 없습니다.</p>
      <ul v-else class="row" style="list-style: none; padding: 0; margin: 0">
        <li v-for="(c, r) in memberCounts" :key="r" class="badge b-neutral">{{ (ROLE_LABEL as Record<string, string>)[r] ?? r }} {{ c }}</li>
      </ul>
      <h3 style="margin-top: var(--s4)">게이트 현황</h3>
      <p v-if="!Object.keys(gates).length" class="muted small">집계 정보가 없습니다.</p>
      <ul v-else class="row" style="list-style: none; padding: 0; margin: 0">
        <li v-for="(c, g) in gates" :key="g" class="badge" :class="c > 0 ? 'b-warning' : 'b-success'"><span aria-hidden="true">{{ c > 0 ? '▲' : '✓' }}</span>{{ g }} {{ c }}건</li>
      </ul>
    </template>
  </section>
</template>
<style>
.mini { background: var(--surface-2); border-radius: var(--r-md); padding: var(--s3) var(--s4); }
.mini-v { font-size: 26px; font-weight: 800; }
.mylist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
.mylist li { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); padding: var(--s2) 0; border-bottom: 1px dashed var(--border); }
</style>
