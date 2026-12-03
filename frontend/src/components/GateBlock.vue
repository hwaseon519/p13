<script setup lang="ts">
import { computed } from 'vue';
import type { GateInfo, ReleaseActor } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import AppIcon from './AppIcon.vue';

/**
 * C2 게이트 차단 블록. FR-091: 사유·해제 주체·다음 행동을 함께 보여 준다.
 * FR-092: 해제 주체가 현재 사용자가 아니면 해제 수단(#release 슬롯)을 렌더링하지 않는다.
 */
const props = defineProps<{ info: GateInfo; currentActor?: ReleaseActor | null }>();

const auth = useAuthStore();
const ACTOR_LABEL: Record<ReleaseActor, string> = { user: '사용자 본인', store_admin: '제휴매장관리자', admin: '운영자' };

const actor = computed<ReleaseActor | null>(() => {
  if (props.currentActor !== undefined) return props.currentActor;
  const r = auth.role;
  if (r === null || r === 'user') return 'user'; // 비회원도 사용자 본인 동작을 할 수 있다
  if (r === 'store_admin' || r === 'admin') return r;
  return null; // gov_admin은 해제 주체가 될 수 없다
});
const canRelease = computed(() => actor.value === props.info.releaseActor);
const tone = computed(() => (props.info.gate === 'G3' ? 'gate-review' : 'gate-block'));
</script>
<template>
  <section class="gate" :class="tone" role="alert" :data-gate="info.gate" :data-can-release="canRelease">
    <div class="gi"><AppIcon :name="info.gate === 'G3' ? 'hourglass' : 'ban'" /></div>
    <h5>
      <span class="gid">{{ info.gate }}</span>
      <span>{{ info.gate === 'G3' ? '검수 중입니다' : '진행할 수 없습니다' }}</span>
    </h5>
    <dl>
      <dt>사유</dt>
      <dd data-testid="gate-reason">{{ info.reason }}</dd>
      <dt>해제 주체</dt>
      <dd data-testid="gate-actor">{{ ACTOR_LABEL[info.releaseActor] }}<template v-if="!canRelease"> (현재 계정은 직접 해제할 수 없습니다)</template></dd>
      <dt>다음 행동</dt>
      <dd>
        <ul v-if="info.nextActions.length" style="margin: 0; padding-left: 18px">
          <li v-for="a in info.nextActions" :key="a">{{ a }}</li>
        </ul>
        <span v-else class="muted">안내된 행동이 없습니다</span>
        <template v-if="info.contactPhone">
          <br /><a :href="`tel:${info.contactPhone}`">매장 전화 {{ info.contactPhone }}</a>
        </template>
      </dd>
    </dl>
    <div v-if="$slots.actions || (canRelease && $slots.release)" class="acts">
      <slot name="actions" />
      <slot v-if="canRelease" name="release" />
    </div>
  </section>
</template>
