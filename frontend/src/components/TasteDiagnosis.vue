<script setup lang="ts">
import { computed, ref } from 'vue';
import { ApiError } from '@/api/client';
import { accountApi } from '@/api/endpoints';
import { ACTIVITIES, FOODS } from '@/lib/course-form';
import { diagnosisNote, toTasteAnswers } from '@/lib/taste';
import { useAuthStore } from '@/stores/auth';
import AppButton from './AppButton.vue';
import ChipGroup from './ChipGroup.vue';

/** 취향 진단(FR-013): 이용 이력이 없는 사용자에게 보여 주고, 결과를 입력 조건에 채운다. */
const emit = defineEmits<{ (e: 'apply', v: { foods: string[]; activities: string[] }): void }>();
const auth = useAuthStore();
const foods = ref<string[]>([]);
const activities = ref<string[]>([]);
const busy = ref(false);
const error = ref('');
const done = ref(false);
const empty = computed(() => !foods.value.length && !activities.value.length);

async function apply() {
  busy.value = true;
  error.value = '';
  try {
    await accountApi.taste(toTasteAnswers(foods.value, activities.value));
    emit('apply', { foods: foods.value, activities: activities.value });
    done.value = true;
  } catch (e) {
    // 저장이 실패해도 입력 조건에는 채워 줘서 코스 만들기를 막지 않는다.
    emit('apply', { foods: foods.value, activities: activities.value });
    error.value = e instanceof ApiError ? `${e.message} (이번 코스 조건에는 반영했어요)` : '진단 결과를 저장하지 못했어요. 이번 코스 조건에는 반영했어요';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <details class="panel taste" data-testid="taste-diagnosis">
    <summary><strong>처음이세요? 취향 진단으로 시작해 보세요</strong></summary>
    <div class="stack" style="margin-top: var(--s3)">
      <div><h4 style="margin-top: 0">평소 좋아하는 음식은?</h4><ChipGroup v-model="foods" label="진단: 좋아하는 음식" :options="FOODS" /></div>
      <div><h4 style="margin-top: 0">쉴 때 하고 싶은 활동은?</h4><ChipGroup v-model="activities" label="진단: 좋아하는 활동" :options="ACTIVITIES" /></div>
      <p class="small muted" style="margin: 0">{{ diagnosisNote(auth.me) }}</p>
      <p v-if="error" class="err" role="alert" style="color: var(--danger-600); font-weight: 600; margin: 0">⚠ {{ error }}</p>
      <p v-if="done" role="status" class="small" style="color: var(--success-600); margin: 0">✓ 아래 취향 입력에 채웠어요.</p>
      <div class="row"><AppButton size="sm" :loading="busy" :disabled="empty" disabled-reason="좋아하는 음식이나 활동을 하나 이상 골라 주세요" @click="apply">진단 결과 적용</AppButton></div>
    </div>
  </details>
</template>
<style>
.taste summary { cursor: pointer; }
</style>
