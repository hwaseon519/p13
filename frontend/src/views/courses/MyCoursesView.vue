<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ApiError } from '@/api/client';
import { courseApi } from '@/api/endpoints';
import type { CourseStatus, CourseSummary } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { COURSE_STATUS, won } from '@/lib/status';
import AppButton from '@/components/AppButton.vue';
import AppSelect from '@/components/AppSelect.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import CourseActions from '@/components/CourseActions.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';

const auth = useAuthStore();
const ui = useUiStore();
const items = ref<CourseSummary[]>([]);
const loading = ref(true);
const error = ref('');
const status = ref('');
const busy = ref('');
/** 2차 R2-7 (FR-273): 전체 / 저장한 코스 탭 */
const tab = ref<'all' | 'saved'>('all');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    items.value = await courseApi.list((status.value || undefined) as CourseStatus | undefined, tab.value === 'saved' && auth.isLoggedIn);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '코스 목록을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch([status, tab], load);

const options = (['generating', 'active', 'in_use', 'completed', 'failed'] as CourseStatus[]).map((s) => ({ value: s, label: COURSE_STATUS[s].label }));
const visible = computed(() => items.value.filter((c) => c.status !== 'archived' || status.value === 'archived'));

// 2차 R2-7 (FR-273, FR-274): 항목별 저장 취소·삭제
const delTarget = ref<CourseSummary | null>(null);
async function unsave(code: string) {
  busy.value = code;
  try {
    await courseApi.unsave(code);
    ui.toast('저장을 취소했어요', 'success');
    await load();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '처리하지 못했습니다', 'danger', 6000);
  } finally {
    busy.value = '';
  }
}
async function remove() {
  const c = delTarget.value;
  if (!c) return;
  busy.value = c.courseCode;
  try {
    await courseApi.remove(c.courseCode);
    ui.toast('코스를 삭제했어요', 'success');
    delTarget.value = null;
    await load();
  } catch (e) {
    // 이용 중·예약 남음이면 서버가 사유와 해결 방법을 준다
    ui.toast(e instanceof ApiError ? `${e.message}${e.extra.howTo ? ` — ${e.extra.howTo}` : ''}` : '삭제하지 못했습니다', 'danger', 8000);
    delTarget.value = null;
  } finally {
    busy.value = '';
  }
}

async function complete(code: string) {
  busy.value = code;
  try {
    await courseApi.complete(code);
    ui.toast('이용을 완료했어요', 'success');
    await load();
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '처리하지 못했습니다', 'danger', 6000);
  } finally {
    busy.value = '';
  }
}
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <h1>내 코스</h1>
        <p>만든 코스의 상태를 확인하고 이어서 진행해요.</p>
      </div>
      <AppButton to="/courses/new">새 코스 만들기</AppButton>
    </div>

    <p v-if="!auth.isLoggedIn" class="gate gate-warn" role="note" style="grid-template-columns: 1fr; margin-bottom: var(--s4)">
      <span>▲ 비회원 코스는 이 기기에서만 보여요. 로그인하면 진행 중인 코스가 계정으로 옮겨져요. <button type="button" class="btn btn-ghost btn-sm" @click="ui.openLogin('/my/courses')">로그인</button></span>
    </p>

    <div v-if="auth.isLoggedIn" class="chip-group" role="group" aria-label="코스 구분" style="margin-bottom: var(--s4)">
      <button type="button" class="chipx" :aria-pressed="tab === 'all'" data-testid="tab-all" @click="tab = 'all'">전체</button>
      <button type="button" class="chipx" :aria-pressed="tab === 'saved'" data-testid="tab-saved" @click="tab = 'saved'">★ 저장한 코스</button>
    </div>
    <div style="max-width: 240px; margin-bottom: var(--s4)">
      <AppSelect v-model="status" label="상태" placeholder="전체" :options="options" />
    </div>

    <p v-if="error" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ error }} <AppButton size="sm" variant="tertiary" @click="load">다시 시도</AppButton></p>
    <div v-else-if="loading" class="stack" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="skel" style="height: 88px" /><div class="skel" style="height: 88px" /></div>
    <div v-else-if="!visible.length" class="panel stack" style="align-items: flex-start">
      <template v-if="tab === 'saved'">
        <h2 style="margin: 0">저장한 코스가 없어요</h2>
        <p class="muted" style="margin: 0">코스 결과 화면의 "☆ 코스 저장"을 누르면 여기에서 다시 볼 수 있어요.</p>
      </template>
      <template v-else>
        <h2 style="margin: 0">아직 코스가 없어요</h2>
        <p class="muted" style="margin: 0">조건을 알려 주면 하루 코스를 만들어 드려요.</p>
      </template>
      <AppButton to="/courses/new">첫 코스 만들기</AppButton>
    </div>
    <ul v-else class="stack" style="list-style: none; padding: 0; margin: 0" aria-label="코스 목록">
      <li v-for="c in visible" :key="`${c.courseCode}-${c.versionNo}`" class="panel mycourse">
        <div>
          <div class="row"><StatusBadge :kind="COURSE_STATUS[c.status].kind" :label="COURSE_STATUS[c.status].label" /><strong>{{ c.regionName ?? c.courseCode }}</strong><span v-if="c.saved" class="small" style="color: var(--warning-600); font-weight: 700">★ 저장됨</span></div>
          <p class="small muted" style="margin: var(--s1) 0 0">{{ c.visitDate ?? '날짜 미정' }} · 버전 {{ c.versionNo }} · {{ c.totalCost != null ? won(c.totalCost) : '비용 계산 전' }}<template v-if="c.placeCount != null"> · {{ c.placeCount }}곳</template></p>
          <p v-if="c.changeReason" class="small muted" style="margin: 0">변경 사유: {{ c.changeReason }}</p>
        </div>
        <div class="row">
          <AppButton v-if="c.status === 'in_use'" size="sm" variant="secondary" :loading="busy === c.courseCode" @click="complete(c.courseCode)">이용 완료</AppButton>
          <CourseActions :course-code="c.courseCode" :status="c.status" size="sm" :exclude="['history']" />
          <AppButton size="sm" variant="tertiary" :to="`/courses/${c.courseCode}`">{{ c.status === 'failed' ? '다시 보기' : '열기' }}</AppButton>
          <AppButton v-if="c.saved" size="sm" variant="ghost" :loading="busy === c.courseCode" data-testid="unsave" @click="unsave(c.courseCode)">저장 취소</AppButton>
          <AppButton v-if="auth.isLoggedIn" size="sm" variant="ghost" :disabled="c.status === 'in_use'" disabled-reason="이용 중인 코스는 이용을 마친 뒤 삭제할 수 있어요" data-testid="delete" @click="delTarget = c">삭제</AppButton>
        </div>
      </li>
    </ul>
    <ConfirmDialog :open="!!delTarget" title="이 코스를 삭제할까요?" confirm-label="삭제" danger :busy="!!busy" @confirm="remove" @cancel="delTarget = null">
      <p style="margin: 0">{{ delTarget?.regionName ?? delTarget?.courseCode }} 코스가 목록에서 사라지고 다시 열 수 없어요.</p>
    </ConfirmDialog>
  </div>
</template>
<style>
.mycourse { display: flex; justify-content: space-between; align-items: center; gap: var(--s4); flex-wrap: wrap; padding: var(--s4) var(--s5); }
</style>
