<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { CourseStatus } from '@/api/types';
import { courseActions } from '@/lib/course-actions';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import AppButton from './AppButton.vue';

/** 코스 상태별 이동 버튼(수정·예약·이용 중·평가·이력). 권한이 없으면 비활성+사유+해제 방법을 함께 보인다. */
const props = defineProps<{ courseCode: string; status: CourseStatus; size?: 'sm' | 'md'; block?: boolean; exclude?: string[] }>();
const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const actions = computed(() => courseActions(props.courseCode, props.status, auth.me).filter((a) => !props.exclude?.includes(a.key)));
const blocked = computed(() => actions.value.find((a) => a.blocked)?.blocked);
</script>
<template>
  <template v-if="actions.length">
    <AppButton
      v-for="a in actions"
      :key="a.key"
      :to="a.to"
      :size="size"
      :block="block"
      :variant="a.primary ? 'primary' : 'tertiary'"
      :disabled="!!a.blocked"
      :disabled-reason="a.blocked ? `${a.blocked.reason}. ${a.blocked.unlock}` : undefined"
      :data-action="a.key"
    >{{ a.label }}</AppButton>
    <p v-if="blocked" class="small muted" style="margin: 0" role="note">
      {{ blocked.reason }}. {{ blocked.unlock }}.
      <button v-if="blocked.needsLogin" type="button" class="btn btn-ghost btn-sm" @click="ui.openLogin(route.fullPath)">로그인</button>
    </p>
  </template>
</template>
