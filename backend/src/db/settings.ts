import { pool, one } from './pool.js';

const cache = new Map<string, { value: string | null; at: number }>();
const TTL = 60_000;

export async function getSetting(key: string): Promise<string | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const row = await one<{ setting_value: string | null }>(pool, 'SELECT setting_value FROM app_setting WHERE setting_key = ?', [key]);
  if (!row) throw new Error(`app_setting 키가 없습니다: ${key}`);
  cache.set(key, { value: row.setting_value, at: Date.now() });
  return row.setting_value;
}

export async function getNumberSetting(key: string): Promise<number> {
  const v = await getSetting(key);
  const n = Number(v);
  if (v === null || Number.isNaN(n)) throw new Error(`app_setting 숫자 값이 아닙니다: ${key}`);
  return n;
}

export function clearSettingsCache(): void {
  cache.clear();
}
