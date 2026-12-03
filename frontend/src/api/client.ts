import type { GateInfo, ReleaseActor, GateCode } from './types';

export const API_BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    /** 본문의 나머지 필드(reservations, existing, issues 등). code별 의미는 호출 측이 안다. */
    public extra: Record<string, any> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 409 GATE_BLOCKED. FR-091: 사유, 해제 주체, 다음 행동을 함께 가진다. */
export class GateError extends ApiError implements GateInfo {
  gate: GateCode;
  releaseActor: ReleaseActor;
  nextActions: string[];
  contactPhone: string | null;
  reason: string;
  constructor(body: {
    message: string;
    gate: GateCode;
    releaseActor: ReleaseActor;
    nextActions?: string[];
    contactPhone?: string | null;
    fields?: Record<string, string>;
  }) {
    super(409, 'GATE_BLOCKED', body.message, body.fields, body as Record<string, any>);
    this.name = 'GateError';
    this.reason = body.message;
    this.gate = body.gate;
    this.releaseActor = body.releaseActor;
    this.nextActions = body.nextActions ?? [];
    this.contactPhone = body.contactPhone ?? null;
  }
  toInfo(): GateInfo {
    return { gate: this.gate, reason: this.reason, releaseActor: this.releaseActor, nextActions: this.nextActions, contactPhone: this.contactPhone };
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** 401을 받아도 refresh하지 않는다(로그인·refresh 자체). */
  noRefresh?: boolean;
  /** 2차: JSON이 아닌 본문(예: CSV 일괄 등록)을 그대로 보낸다 */
  rawBody?: string;
  contentType?: string;
}

let refreshing: Promise<boolean> | null = null;
/** 동시에 여러 요청이 401을 받아도 refresh는 한 번만 보낸다. */
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** 세션이 끝났을 때 앱이 로그인 상태를 비우도록 알린다. */
let onSessionLost: (() => void) | null = null;
export function setSessionLostHandler(fn: () => void) {
  onSessionLost = fn;
}

function buildUrl(path: string, query?: RequestOptions['query']) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return `${API_BASE}${path}${s ? `?${s}` : ''}`;
}

async function toError(res: Response): Promise<ApiError> {
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* 본문 없음 */
  }
  if (res.status === 409 && body?.code === 'GATE_BLOCKED') return new GateError(body);
  return new ApiError(res.status, body?.code ?? `HTTP_${res.status}`, body?.message ?? '요청을 처리하지 못했습니다', body?.fields, body && typeof body === 'object' ? body : {});
}

export async function api<T = void>(path: string, opt: RequestOptions = {}): Promise<T> {
  const send = () =>
    fetch(buildUrl(path, opt.query), {
      method: opt.method ?? 'GET',
      credentials: 'include',
      headers: opt.rawBody !== undefined ? { 'Content-Type': opt.contentType ?? 'text/plain' } : opt.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opt.rawBody !== undefined ? opt.rawBody : opt.body !== undefined ? JSON.stringify(opt.body) : undefined,
      signal: opt.signal,
    });
  let res: Response;
  try {
    res = await send();
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', '네트워크 연결을 확인해 주세요');
  }
  if (res.status === 401 && !opt.noRefresh && !path.startsWith('/auth/')) {
    if (await refreshSession()) {
      try {
        res = await send();
      } catch {
        throw new ApiError(0, 'NETWORK', '네트워크 연결을 확인해 주세요');
      }
    } else {
      onSessionLost?.();
    }
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
