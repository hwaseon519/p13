<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { ApiError } from '@/api/client';
import { moderationApi } from '@/api/endpoints';
import type { HeldReview, ModerationDecision, PriceChange } from '@/api/types';
import { FIELD_LABEL } from '@/lib/partner-form';
import { changeRate, formatPrice, formatRate } from '@/lib/moderation';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import AppButton from '@/components/AppButton.vue';
import AppInput from '@/components/AppInput.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/** 운영 검수(FR-080~083): 보류 평가와 가격 변경을 반영 또는 반려한다. 이메일은 서버가 마스킹한 값을 그대로 쓴다. */
const auth = useAuthStore();
const ui = useUiStore();

type Tab = 'reviews' | 'prices';
const tab = ref<Tab>('reviews');
const reviews = ref<HeldReview[]>([]);
const prices = ref<PriceChange[]>([]);
const loading = ref({ reviews: true, prices: true });
const errors = ref({ reviews: '', prices: '' });
const notes = ref<Record<string, string>>({});
const busy = ref('');
const history = ref<{ id: string; kind: Tab; title: string; decision: ModerationDecision; note: string; at: string }[]>([]);
const tabEls = ref<HTMLButtonElement[]>([]);

const TABS: { key: Tab; label: string; perm: string }[] = [
  { key: 'reviews', label: '보류 평가', perm: 'moderation:review' },
  { key: 'prices', label: '가격 변경', perm: 'moderation:price' },
];
const allowed = (t: Tab) => auth.can(TABS.find((x) => x.key === t)!.perm);

async function loadReviews() {
  loading.value.reviews = true;
  errors.value.reviews = '';
  try {
    reviews.value = await moderationApi.reviews();
  } catch (e) {
    errors.value.reviews = e instanceof ApiError ? e.message : '보류 평가를 불러오지 못했습니다';
  } finally {
    loading.value.reviews = false;
  }
}
async function loadPrices() {
  loading.value.prices = true;
  errors.value.prices = '';
  try {
    prices.value = await moderationApi.prices();
  } catch (e) {
    errors.value.prices = e instanceof ApiError ? e.message : '가격 변경 목록을 불러오지 못했습니다';
  } finally {
    loading.value.prices = false;
  }
}
onMounted(() => {
  if (allowed('reviews')) void loadReviews();
  else loading.value.reviews = false;
  if (allowed('prices')) void loadPrices();
  else loading.value.prices = false;
  if (!allowed('reviews') && allowed('prices')) tab.value = 'prices';
});

async function decide(kind: Tab, id: number, title: string, decision: ModerationDecision) {
  const key = `${kind}-${id}`;
  busy.value = key;
  const note = (notes.value[key] ?? '').trim();
  try {
    if (kind === 'reviews') await moderationApi.decideReview(id, { decision, ...(note ? { note } : {}) });
    else await moderationApi.decidePrice(id, { decision, ...(note ? { note } : {}) });
    history.value = [{ id: key, kind, title, decision, note, at: new Date().toLocaleTimeString('ko-KR') }, ...history.value];
    if (kind === 'reviews') reviews.value = reviews.value.filter((r) => r.gateEventId !== id);
    else prices.value = prices.value.filter((p) => p.logId !== id);
    ui.toast(decision === 'approve' ? '반영했어요' : '반려했어요', 'success');
  } catch (e) {
    if (e instanceof ApiError && e.code === 'ALREADY_DECIDED') {
      ui.toast('이미 다른 운영자가 판정했어요. 목록을 새로 불러와요', 'warning', 6000);
      await (kind === 'reviews' ? loadReviews() : loadPrices());
    } else ui.toast(e instanceof ApiError ? e.message : '판정하지 못했습니다', 'danger', 6000);
  } finally {
    busy.value = '';
  }
}

function onTabKey(e: KeyboardEvent, i: number) {
  const n = TABS.length;
  const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
  if (next < 0) return;
  e.preventDefault();
  tab.value = TABS[next].key;
  void nextTick(() => tabEls.value[next]?.focus());
}
const when = (s: string | null) => (s ? new Date(s).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const counts = computed(() => ({ reviews: reviews.value.length, prices: prices.value.length }));
</script>
<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <p class="eyebrow">운영 검수</p>
        <h1>검수 대기열</h1>
        <p>판정하면 판정자와 결과, 시각이 이력에 남아요. 되돌릴 수 없으니 내용을 확인한 뒤 눌러 주세요.</p>
      </div>
    </div>

    <div class="tabs" role="tablist" aria-label="검수 종류">
      <button
        v-for="(t, i) in TABS"
        :id="`tab-${t.key}`"
        :key="t.key"
        :ref="(el) => (tabEls[i] = el as HTMLButtonElement)"
        type="button"
        role="tab"
        :aria-selected="tab === t.key"
        :aria-controls="`panel-${t.key}`"
        :tabindex="tab === t.key ? 0 : -1"
        :aria-disabled="!allowed(t.key) ? 'true' : undefined"
        @click="tab = t.key"
        @keydown="onTabKey($event, i)"
      >{{ t.label }} <span class="badge b-neutral">{{ counts[t.key] }}</span></button>
    </div>

    <!-- 보류 평가 -->
    <section v-show="tab === 'reviews'" id="panel-reviews" role="tabpanel" aria-labelledby="tab-reviews" class="stack" style="margin-top: var(--s4)" tabindex="0">
      <p v-if="!allowed('reviews')" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ 평가 검수 권한(moderation:review)이 없어요. 운영자 권한이 있는 계정으로 로그인해 주세요.</p>
      <template v-else>
        <p v-if="errors.reviews" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ errors.reviews }} <AppButton size="sm" variant="tertiary" @click="loadReviews">다시 시도</AppButton></p>
        <div v-else-if="loading.reviews" class="skel" style="height: 120px" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span></div>
        <p v-else-if="!reviews.length" class="panel muted" role="status">검수를 기다리는 평가가 없어요.</p>
        <article v-for="r in reviews" :key="r.gateEventId" class="panel stack" :aria-label="`${r.memberMasked} 평가 검수`" data-testid="held-review">
          <div class="row" style="justify-content: space-between">
            <strong>{{ r.memberMasked }} · 코스 {{ r.courseCode }}</strong>
            <span class="small muted">{{ when(r.createdAt) }}</span>
          </div>
          <div>
            <h4 style="margin-top: 0">보류 사유</h4>
            <ul class="row" style="list-style: none; padding: 0; margin: 0"><li v-for="x in r.reasons" :key="x"><StatusBadge kind="warning" :label="x" /></li></ul>
          </div>
          <div>
            <h4 style="margin-top: 0">평가 내용</h4>
            <ul style="list-style: none; padding: 0; margin: 0" class="stack">
              <li v-for="x in r.ratings" :key="x.placeId"><strong>{{ x.placeName }}</strong> · ★ {{ x.rating }}점<span v-if="x.comment" style="display: block" class="small">&ldquo;{{ x.comment }}&rdquo;</span></li>
            </ul>
          </div>
          <AppInput v-model="notes[`reviews-${r.gateEventId}`]" label="메모(선택)" multiline maxlength="500" />
          <div class="row">
            <AppButton :loading="busy === `reviews-${r.gateEventId}`" @click="decide('reviews', r.gateEventId, `${r.memberMasked} 평가`, 'approve')">반영(정상 평가로)</AppButton>
            <AppButton variant="tertiary" :disabled="busy !== ''" @click="decide('reviews', r.gateEventId, `${r.memberMasked} 평가`, 'reject')">반려</AppButton>
          </div>
        </article>
      </template>
    </section>

    <!-- 가격 변경 -->
    <section v-show="tab === 'prices'" id="panel-prices" role="tabpanel" aria-labelledby="tab-prices" class="stack" style="margin-top: var(--s4)" tabindex="0">
      <p v-if="!allowed('prices')" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ 가격 검수 권한(moderation:price)이 없어요. 운영자 권한이 있는 계정으로 로그인해 주세요.</p>
      <template v-else>
        <p v-if="errors.prices" class="gate gate-block" role="alert" style="grid-template-columns: 1fr">✕ {{ errors.prices }} <AppButton size="sm" variant="tertiary" @click="loadPrices">다시 시도</AppButton></p>
        <div v-else-if="loading.prices" class="skel" style="height: 120px" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span></div>
        <p v-else-if="!prices.length" class="panel muted" role="status">검수를 기다리는 가격 변경이 없어요.</p>
        <article v-for="p in prices" :key="p.logId" class="panel stack" :aria-label="`${p.placeName} 가격 변경 검수`" data-testid="price-change">
          <div class="row" style="justify-content: space-between"><strong>{{ p.placeName }}</strong><span class="small muted">{{ when(p.changedAt) }}</span></div>
          <dl class="detail-dl">
            <dt>항목</dt><dd>{{ FIELD_LABEL[p.fieldName] ?? p.fieldName }}</dd>
            <dt>변경 전</dt><dd class="num">{{ formatPrice(p.oldValue) }}</dd>
            <dt>변경 후</dt><dd class="num">{{ formatPrice(p.newValue) }}</dd>
            <dt>변동률</dt><dd class="num" data-testid="rate"><b>{{ formatRate(changeRate(p.oldValue, p.newValue)) }}</b></dd>
            <dt>사유</dt><dd>{{ p.changeReason }}</dd>
          </dl>
          <AppInput v-model="notes[`prices-${p.logId}`]" label="메모(선택, 매장 관리자에게 보여요)" multiline maxlength="500" />
          <div class="row">
            <AppButton :loading="busy === `prices-${p.logId}`" @click="decide('prices', p.logId, `${p.placeName} 가격`, 'approve')">반영(새 가격 적용)</AppButton>
            <AppButton variant="tertiary" :disabled="busy !== ''" @click="decide('prices', p.logId, `${p.placeName} 가격`, 'reject')">반려(기존 가격 유지)</AppButton>
          </div>
        </article>
      </template>
    </section>

    <section class="panel stack" style="margin-top: var(--s6)" aria-labelledby="h-hist" aria-live="polite">
      <h2 id="h-hist" style="margin: 0">이번 접속에서 처리한 결과</h2>
      <p v-if="!history.length" class="muted" style="margin: 0">아직 처리한 항목이 없어요.</p>
      <ul v-else class="stack" style="list-style: none; padding: 0; margin: 0">
        <li v-for="h in history" :key="h.id" data-testid="history-item">
          <StatusBadge :kind="h.decision === 'approve' ? 'success' : 'neutral'" :label="h.decision === 'approve' ? '반영' : '반려'" /> {{ h.title }} <span class="small muted">· {{ h.at }}<template v-if="h.note"> · 메모: {{ h.note }}</template></span>
        </li>
      </ul>
    </section>
  </div>
</template>
<style>
.tabs { display: flex; gap: var(--s2); border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.tabs button { font: inherit; font-weight: 700; background: none; border: 0; border-bottom: 3px solid transparent; padding: var(--s3) var(--s4); color: var(--text-2); cursor: pointer; }
.tabs button[aria-selected="true"] { color: var(--action-text); border-bottom-color: var(--action); }
.tabs button[aria-disabled="true"] { color: var(--text-disabled); }
</style>
