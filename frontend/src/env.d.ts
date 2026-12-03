/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

interface ImportMetaEnv {
  /** 2차 R2-5: 카카오맵 JavaScript 키. 없으면 지도 자리에 대체 안내를 보인다. */
  readonly VITE_KAKAO_MAP_KEY?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
