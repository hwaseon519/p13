<script setup lang="ts">
/**
 * 2차 R2-7 (FR-271, FR-272): 코스 저장 토글.
 * 비회원이면 로그인 창을 열고, 로그인(비회원 코스 이관 포함)이 끝나면 저장을 이어서 한다.
 */
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError } from '@/api/client';
import { courseApi } from '@/api/endpoints';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import AppButton from './AppButton.vue';

const PENDING = 'harucourse:pending-save';
const props = defineProps<{ courseCode: string; saved?: boolean }>();
const emit = defineEmits<{ (e: 'change', saved: boolean): void }>();
const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const on = ref(!!props.saved);
const busy = ref(false);
watch(() => props.saved, (v) => (on.value = !!v));

async function save(target: boolean) {
  busy.value = true;
  try {
    if (target) await courseApi.save(props.courseCode);
    else await courseApi.unsave(props.courseCode);
    on.value = target;
    emit('change', target);
    ui.toast(target ? '코스를 저장했어요. 내 코스의 "저장한 코스"에서 다시 볼 수 있어요' : '저장을 취소했어요', 'success');
  } catch (e) {
    ui.toast(e instanceof ApiError ? e.message : '저장하지 못했어요. 잠시 후 다시 시도해 주세요', 'danger', 6000);
  } finally {
    busy.value = false;
  }
}

function click() {
  if (!auth.me) {
    sessionStorage.setItem(PENDING, props.courseCode);
    ui.toast('로그인하면 코스를 저장할 수 있어요', 'info');
    ui.openLogin(route.fullPath);
    return;
  }
  void save(!on.value);
}

async function resumePending() {
  if (!auth.me || sessionStorage.getItem(PENDING) !== props.courseCode) return;
  sessionStorage.removeItem(PENDING);
  if (!on.value) await save(true);
}
onMounted(resumePending);
watch(() => auth.me?.id, resumePending);
</script>
<template>
  <AppButton variant="secondary" block :loading="busy" :aria-pressed="on ? 'true' : 'false'" data-testid="save-course" @click="click">
    {{ on ? '★ 저장한 코스' : '☆ 코스 저장' }}
  </AppButton>
</template>
