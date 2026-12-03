<script setup lang="ts">
import AppButton from '@/components/AppButton.vue';
</script>
<template>
  <div class="container page">
    <div class="panel stack" style="max-width: 560px; margin: 0 auto">
      <h1>페이지를 찾을 수 없어요</h1>
      <p>주소가 바뀌었거나 없는 페이지입니다. 홈에서 다시 시작해 보세요.</p>
      <div class="row"><AppButton to="/">홈으로</AppButton><AppButton to="/courses/new" variant="secondary">코스 만들기</AppButton></div>
    </div>
  </div>
</template>
