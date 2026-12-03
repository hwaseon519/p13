// /dashboard/me 응답은 openapi에 없어 요청서 설명을 근거로 가정한다. 필드 이름이 조금 달라도 읽도록 별칭을 허용한다.
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function section(raw: unknown, role: string): Obj {
  if (!isObj(raw)) return {};
  return isObj(raw[role]) ? (raw[role] as Obj) : raw;
}
export function pickNum(o: Obj, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}
/** {key: n} 또는 [{key|status|role|gate, count}] 를 {key: n}으로 맞춘다. */
export function countMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (Array.isArray(v)) {
    for (const it of v) {
      if (!isObj(it)) continue;
      const k = (it.status ?? it.role ?? it.gate ?? it.key ?? it.code) as string | undefined;
      const n = (it.count ?? it.total ?? it.n) as number | undefined;
      if (k && typeof n === 'number') out[k] = n;
    }
  } else if (isObj(v)) {
    for (const [k, n] of Object.entries(v)) if (typeof n === 'number') out[k] = n;
  }
  return out;
}
export function pickMap(o: Obj, ...keys: string[]): Record<string, number> {
  for (const k of keys) if (o[k] !== undefined) return countMap(o[k]);
  return {};
}
export function pickArr<T>(o: Obj, ...keys: string[]): T[] {
  for (const k of keys) if (Array.isArray(o[k])) return o[k] as T[];
  return [];
}
