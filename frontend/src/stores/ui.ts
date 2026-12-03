import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastKind = 'success' | 'info' | 'warning' | 'danger';
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<Toast[]>([]);
  const loginOpen = ref(false);
  const loginRedirect = ref<string | null>(null);
  let seq = 0;

  function toast(message: string, kind: ToastKind = 'info', ms = 4000) {
    const id = ++seq;
    toasts.value.push({ id, kind, message });
    if (ms > 0) setTimeout(() => dismiss(id), ms);
    return id;
  }
  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }
  function openLogin(redirect: string | null = null) {
    loginRedirect.value = redirect;
    loginOpen.value = true;
  }
  function closeLogin() {
    loginOpen.value = false;
  }
  return { toasts, toast, dismiss, loginOpen, loginRedirect, openLogin, closeLogin };
});
