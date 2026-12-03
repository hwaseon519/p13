import type { Request, RequestHandler, Response } from 'express';
import { config } from '../config/env.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export const GUEST_COOKIE = 'hc_guest';

/** R4: 비회원 토큰은 쿠키에만 두고 DB에는 해시만 저장한다. */
export const readGuest: RequestHandler = (req, _res, next) => {
  const t = req.cookies?.[GUEST_COOKIE];
  if (typeof t === 'string' && t.length >= 20) req.guestTokenHash = sha256(t);
  next();
};

/**
 * 비회원 쿠키를 발급하거나 만료를 늘린다.
 * 만료: 가진 코스 중 가장 늦은 방문일의 다음 날 23:59(+09:00) (spec Assumptions 비회원).
 */
export function ensureGuestToken(req: Request, res: Response, visitDate: string): string {
  let token = req.cookies?.[GUEST_COOKIE] as string | undefined;
  if (!token || token.length < 20) token = randomToken(32);
  const expires = guestExpiry(visitDate);
  const prev = req.cookies?.hc_guest_exp ? new Date(req.cookies.hc_guest_exp) : null;
  const finalExp = prev && prev > expires ? prev : expires;
  const opts = { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: 'lax' as const, path: '/', expires: finalExp };
  res.cookie(GUEST_COOKIE, token, opts);
  res.cookie('hc_guest_exp', finalExp.toISOString(), opts);
  req.guestTokenHash = sha256(token);
  return req.guestTokenHash;
}

export function guestExpiry(visitDate: string): Date {
  // visitDate(YYYY-MM-DD)의 다음 날 23:59:59 KST
  const d = new Date(`${visitDate}T23:59:59+09:00`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export function clearGuest(res: Response): void {
  res.clearCookie(GUEST_COOKIE, { path: '/' });
  res.clearCookie('hc_guest_exp', { path: '/' });
}

/** 소유 판정: 회원 id 또는 비회원 토큰 해시 일치 */
export function isOwner(req: Request, row: { member_id: number | null; guest_token_hash: string | null }): boolean {
  if (row.member_id != null) return req.member?.id === row.member_id;
  return !!row.guest_token_hash && row.guest_token_hash === req.guestTokenHash;
}
