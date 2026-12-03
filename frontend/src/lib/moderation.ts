/** 가격 변동률(%). 기존 값이 없거나 0이면 null. */
export function changeRate(oldValue: string | null, newValue: string | null): number | null {
  const o = Number(oldValue);
  const n = Number(newValue);
  if (oldValue == null || newValue == null || !Number.isFinite(o) || !Number.isFinite(n) || o === 0) return null;
  return Math.round(((n - o) / o) * 1000) / 10;
}

export function formatRate(rate: number | null): string {
  if (rate == null) return '산정 불가';
  return `${rate > 0 ? '▲ +' : rate < 0 ? '▼ ' : '＝ '}${rate}%`;
}

export const formatPrice = (v: string | null) => (v == null || v === '' || Number.isNaN(Number(v)) ? '없음' : `${Number(v).toLocaleString('ko-KR')}원`);
