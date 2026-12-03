import type { RequestHandler } from 'express';
import { ACCESS_COOKIE, verifyAccess, type Role } from '../modules/auth/tokens.js';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { pool, one } from '../db/pool.js';

export interface AuthMember {
  id: number;
  role: Role;
  organizationId: number | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    member?: AuthMember;
    guestTokenHash?: string;
  }
}

const memberCache = new Map<number, { role: Role; status: string; org: number | null; at: number }>();
const CACHE_MS = 20_000;
/** 역할·상태가 바뀌면(관리자 변경, 탈퇴) 즉시 호출해 옛 권한이 남지 않게 한다. */
export const invalidateMember = (id: number) => void memberCache.delete(id);
/** 테스트의 DB 초기화처럼 회원 id가 다시 쓰이는 경우에만 쓴다. */
export const clearMemberCache = () => memberCache.clear();

/**
 * 접속 토큰의 서명을 확인한 뒤 DB의 최신 역할·상태로 덮어쓴다.
 * 토큰 만료(15분) 전에도 비활성·탈퇴·역할 변경이 바로 적용된다 (RBAC 최종 판정은 서버).
 */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.cookies?.[ACCESS_COOKIE];
    const c = token ? verifyAccess(token) : null;
    if (c) {
      let m = memberCache.get(c.sub);
      if (!m || Date.now() - m.at > CACHE_MS) {
        const row = await one(pool, 'SELECT role, status, organization_id FROM member WHERE member_id = ?', [c.sub]);
        m = row ? { role: row.role as Role, status: row.status, org: row.organization_id, at: Date.now() } : undefined;
        if (m) memberCache.set(c.sub, m);
        else memberCache.delete(c.sub);
      }
      if (m && m.status === 'active') req.member = { id: c.sub, role: m.role, organizationId: m.org };
    }
    next();
  } catch (e) {
    next(e);
  }
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.member) return next(new UnauthorizedError());
  next();
};

/** 역할 불일치는 403. 프런트엔드 가드는 편의 기능이며 최종 판정은 여기서 한다. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.member) return next(new UnauthorizedError());
    if (!roles.includes(req.member.role)) return next(new ForbiddenError());
    next();
  };
