/** 'HH:MM' 또는 'HH:MM:SS' → 분 */
export const toMin = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};
export const toHHMM = (min: number): string => {
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** 오늘 날짜(KST) YYYY-MM-DD */
export const todayKst = (offsetDays = 0): string => {
  const d = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
};
export const nowKstMinutes = (): number => {
  const d = new Date(Date.now() + 9 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
/** 0=일 ~ 6=토 */
export const dayOfWeek = (date: string): number => new Date(`${date}T12:00:00+09:00`).getUTCDay();
export const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
