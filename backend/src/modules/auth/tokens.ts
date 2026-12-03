import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { config } from '../../config/env.js';
import { pool, exec, one, type Db } from '../../db/pool.js';
import { randomToken, sha256 } from '../../lib/crypto.js';

export type Role = 'user' | 'store_admin' | 'gov_admin' | 'admin';
export interface AccessClaims {
  sub: number;
  role: Role;
  org: number | null;
}

export const ACCESS_COOKIE = 'hc_access';
export const REFRESH_COOKIE = 'hc_refresh';
const ACCESS_TTL_SEC = 15 * 60;
const REFRESH_TTL_DAYS = 14;

const cookieBase = () => ({
  httpOnly: true,
  secure: config.COOKIE_SECURE,
  sameSite: 'lax' as const,
  path: '/',
});

export function signAccess(claims: AccessClaims): string {
  return jwt.sign({ role: claims.role, org: claims.org }, config.JWT_SECRET, {
    subject: String(claims.sub),
    expiresIn: ACCESS_TTL_SEC,
  });
}

export function verifyAccess(token: string): AccessClaims | null {
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as jwt.JwtPayload;
    return { sub: Number(p.sub), role: p.role, org: p.org ?? null };
  } catch {
    return null;
  }
}

export async function issueRefresh(memberId: number, db: Db = pool): Promise<{ token: string; id: number }> {
  const token = randomToken(48);
  const res = await exec(
    db,
    `INSERT INTO refresh_token (member_id, token_hash, expires_at)
     VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY))`,
    [memberId, sha256(token), REFRESH_TTL_DAYS],
  );
  return { token, id: res.insertId };
}

/** R3: 회전형 리프레시. 이미 폐기된 토큰이 다시 쓰이면 해당 회원의 토큰을 모두 폐기한다. */
export async function rotateRefresh(token: string): Promise<{ memberId: number; token: string } | null> {
  const row = await one<{ token_id: number; member_id: number; revoked_at: string | null; expired: number }>(
    pool,
    `SELECT token_id, member_id, revoked_at, expires_at < CURRENT_TIMESTAMP AS expired
       FROM refresh_token WHERE token_hash = ?`,
    [sha256(token)],
  );
  if (!row) return null;
  if (row.revoked_at) {
    await revokeAllRefresh(row.member_id);
    return null;
  }
  if (row.expired) return null;
  const next = await issueRefresh(row.member_id);
  await exec(pool, 'UPDATE refresh_token SET revoked_at = CURRENT_TIMESTAMP, replaced_by = ? WHERE token_id = ?', [
    next.id,
    row.token_id,
  ]);
  return { memberId: row.member_id, token: next.token };
}

export async function revokeRefresh(token: string): Promise<void> {
  await exec(pool, 'UPDATE refresh_token SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = ? AND revoked_at IS NULL', [
    sha256(token),
  ]);
}

export async function revokeAllRefresh(memberId: number, db: Db = pool): Promise<void> {
  await exec(db, 'UPDATE refresh_token SET revoked_at = CURRENT_TIMESTAMP WHERE member_id = ? AND revoked_at IS NULL', [
    memberId,
  ]);
}

export function setAuthCookies(res: Response, access: string, refresh: string): void {
  res.cookie(ACCESS_COOKIE, access, { ...cookieBase(), maxAge: ACCESS_TTL_SEC * 1000 });
  res.cookie(REFRESH_COOKIE, refresh, { ...cookieBase(), path: '/api/v1/auth', maxAge: REFRESH_TTL_DAYS * 86400_000 });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, cookieBase());
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase(), path: '/api/v1/auth' });
}
