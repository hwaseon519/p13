<script setup lang="ts">
const steps = [
  { id: 'P1', title: '조건 입력·추천', desc: '지역·예산·취향을 넣으면 AI가 코스를 만들어요', screens: 'S1·S2' },
  { id: 'P2', title: '수정·예약', desc: '장소를 바꾸고 예약하거나 바로 확정해요', screens: 'S3·S4' },
  { id: 'P3', title: '이용·재구성', desc: '변동이 생기면 대체 코스를 제안해요', screens: 'S5' },
  { id: 'P4', title: '이용 후 평가', desc: '별점과 후기로 장소와 코스를 평가해요', screens: 'S6' },
];
</script>
<template>
  <div class="flow">
    <ol class="flow-steps">
      <li v-for="(s, i) in steps" :key="s.id" class="flow-step">
        <div class="flow-card">
          <span class="flow-id" aria-hidden="true">{{ s.id }}</span>
          <h3>{{ s.title }}</h3>
          <p class="small muted" style="margin: 0">{{ s.desc }}</p>
          <span class="badge b-neutral" style="margin-top: var(--s2)">{{ s.screens }}</span>
        </div>
        <span v-if="i < steps.length - 1" class="flow-arrow" aria-hidden="true">→</span>
      </li>
    </ol>
    <div class="flow-back">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M95 0 V12 Q95 20 87 20 H13 Q5 20 5 12 V3" fill="none" stroke="var(--accent-500)" stroke-width="2.4" stroke-dasharray="5 4" vector-effect="non-scaling-stroke" />
        <path d="M1 6 L5 0 L9 6" fill="none" stroke="var(--accent-500)" stroke-width="2.4" vector-effect="non-scaling-stroke" />
      </svg>
      <p class="flow-back-t small"><strong>↺ 환류</strong> 평가(P4)는 취향 프로필에 반영되어 다음 코스 추천(P1)을 더 정확하게 만듭니다.</p>
    </div>
  </div>
</template>
<style>
.flow-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--s3); }
.flow-step { display: flex; align-items: stretch; gap: var(--s2); position: relative; }
.flow-card { flex: 1; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: var(--s4); display: flex; flex-direction: column; gap: var(--s1); }
.flow-id { width: 36px; height: 36px; border-radius: var(--r-full); background: var(--action); color: var(--on-solid); font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 14px; }
.flow-arrow { position: absolute; right: calc(var(--s3) * -1 - 4px); top: 50%; transform: translate(50%, -50%); color: var(--text-3); font-weight: 800; z-index: 1; background: var(--bg); border-radius: var(--r-full); }
.flow-back { margin-top: var(--s2); }
.flow-back svg { display: block; width: 100%; height: 28px; }
.flow-back-t { text-align: center; color: var(--text-2); margin: var(--s1) 0 0; }
@media (max-width: 860px) { .flow-steps { grid-template-columns: 1fr 1fr; } .flow-arrow { display: none; } }
@media (max-width: 520px) { .flow-steps { grid-template-columns: 1fr; } .flow-back svg { display: none; } }
</style>
