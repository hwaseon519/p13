import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool, one, query, exec } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { ah, validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { clearGuest } from '../../middleware/guest.js';
import { ConflictError, HttpError, UnauthorizedError } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  issueRefresh,
  revokeRefresh,
  rotateRefresh,
  setAuthCookies,
  signAccess,
  type Role,
} from './tokens.js';
import { activeConsents, setConsents } from './consent.js';
import { config } from '../../config/env.js';
import { permissionsOf, ROLE_META } from '../rbac/permissions.js';
import { assertNotLocked, recordAttempt } from './lockout.js';

const consentSchema = z.object({ type: z.enum(['location', 'preference', 'companion', 'push']), agreed: z.boolean() });

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('이메일 형식이 아닙니다').max(200),
  password: z.string().min(10, '비밀번호는 10자 이상이어야 합니다').max(200),
  nickname: z.string().trim().min(1, '닉네임을 입력해 주세요').max(50),
  consents: z.array(consentSchema).default([]),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요' },
});

async function startSession(res: any, m: { member_id: number; role: Role; organization_id: number | null }) {
  const access = signAccess({ sub: m.member_id, role: m.role, org: m.organization_id });
  const refresh = await issueRefresh(m.member_id);
  setAuthCookies(res, access, refresh.token);
}

/** R4: 로그인/가입 시 진행 중인 비회원 코스를 회원에게 이관한다. */
async function adoptGuestData(memberId: number, guestHash: string | undefined) {
  if (!guestHash) return;
  await withTransaction(async (c) => {
    await exec(c, 'UPDATE course_request SET member_id = ?, guest_token_hash = NULL WHERE guest_token_hash = ? AND member_id IS NULL', [
      memberId,
      guestHash,
    ]);
    await exec(
      c,
      `UPDATE course co JOIN course_request cr ON cr.request_id = co.request_id
          SET co.member_id = ? WHERE cr.member_id = ? AND co.member_id IS NULL`,
      [memberId, memberId],
    );
    await exec(c, 'UPDATE notification SET member_id = ?, guest_token_hash = NULL WHERE guest_token_hash = ?', [memberId, guestHash]);
  });
}

export async function getMe(memberId: number) {
  const m = await one(
    pool,
    `SELECT m.member_id, m.email, m.nickname, m.role, m.status, m.organization_id, o.name AS organization_name
       FROM member m LEFT JOIN organization o ON o.organization_id = m.organization_id
      WHERE m.member_id = ?`,
    [memberId],
  );
  if (!m) return null;
  const hist = await one<{ n: number }>(
    pool,
    `SELECT (SELECT COUNT(*) FROM user_pref_weight WHERE member_id = ?) +
            (SELECT COUNT(*) FROM course WHERE member_id = ? AND status = 'completed') AS n`,
    [memberId, memberId],
  );
  const consents = await activeConsents(memberId);
  const places =
    m.role === 'store_admin'
      ? await query(pool, 'SELECT place_id AS placeId FROM place_manager WHERE member_id = ?', [memberId])
      : [];
  return {
    id: m.member_id,
    memberId: m.member_id,
    email: m.email,
    nickname: m.nickname,
    role: m.role as Role,
    roleLabel: ROLE_META[m.role as Role]?.label ?? m.role,
    permissions: permissionsOf(m.role as Role),
    status: m.status,
    organizationId: m.organization_id,
    organizationName: m.organization_name,
    hasHistory: (hist?.n ?? 0) > 0,
    consents: [...consents],
    managedPlaceIds: places.map((p: any) => p.placeId),
  };
}

export const authRouter = Router();

authRouter.post(
  '/auth/signup',
  authLimiter,
  validate({ body: signupSchema }),
  ah(async (req, res) => {
    const { email, password, nickname, consents } = req.body as z.infer<typeof signupSchema>;
    const exists = await one(pool, 'SELECT member_id FROM member WHERE email = ?', [email]);
    if (exists) throw new ConflictError('EMAIL_TAKEN', '이미 가입된 이메일입니다');
    const hash = await hashPassword(password);
    // FR-084: 가입은 항상 일반 사용자. 요청 본문의 역할 값은 스키마에서 제거되어 무시된다.
    const memberId = await withTransaction(async (c) => {
      const r = await exec(c, "INSERT INTO member (email, nickname, role, password_hash) VALUES (?, ?, 'user', ?)", [email, nickname, hash]);
      await setConsents(r.insertId, consents, c);
      return r.insertId;
    });
    await adoptGuestData(memberId, req.guestTokenHash);
    clearGuest(res);
    await startSession(res, { member_id: memberId, role: 'user', organization_id: null });
    res.status(201).json(await getMe(memberId));
  }),
);

authRouter.post(
  '/auth/login',
  authLimiter,
  validate({ body: loginSchema }),
  ah(async (req, res) => {
    const { email, password } = req.body;
    const ip = req.ip ?? 'unknown';
    await assertNotLocked(email, ip);
    const m = await one(pool, 'SELECT member_id, password_hash, role, status, organization_id FROM member WHERE email = ?', [email]);
    // 계정 존재 여부를 드러내지 않도록 같은 메시지를 쓴다.
    if (!m || !m.password_hash || !(await verifyPassword(m.password_hash, password))) {
      await recordAttempt(email, ip, false);
      throw new UnauthorizedError('이메일 또는 비밀번호가 맞지 않습니다');
    }
    if (m.status !== 'active') throw new HttpError(403, 'ACCOUNT_DISABLED', '비활성화된 계정입니다. 운영자에게 문의해 주세요');
    await recordAttempt(email, ip, true);
    if (m.role === 'user') {
      await adoptGuestData(m.member_id, req.guestTokenHash);
      clearGuest(res);
    }
    await startSession(res, m as any);
    res.json(await getMe(m.member_id));
  }),
);

authRouter.post(
  '/auth/refresh',
  ah(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) throw new UnauthorizedError();
    const rotated = await rotateRefresh(token);
    if (!rotated) {
      clearAuthCookies(res);
      throw new UnauthorizedError('세션이 만료되었습니다. 다시 로그인해 주세요');
    }
    const m = await one(pool, 'SELECT member_id, role, status, organization_id FROM member WHERE member_id = ?', [rotated.memberId]);
    if (!m || m.status !== 'active') {
      clearAuthCookies(res);
      throw new UnauthorizedError('세션이 만료되었습니다. 다시 로그인해 주세요');
    }
    setAuthCookies(res, signAccess({ sub: m.member_id, role: m.role, org: m.organization_id }), rotated.token);
    res.status(204).end();
  }),
);

authRouter.post(
  '/auth/logout',
  ah(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (token) await revokeRefresh(token);
    clearAuthCookies(res);
    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const me = await getMe(req.member!.id);
    if (!me) throw new UnauthorizedError();
    res.json(me);
  }),
);

authRouter.put(
  '/me/consents',
  requireAuth,
  validate({ body: z.array(consentSchema) }),
  ah(async (req, res) => {
    await setConsents(req.member!.id, req.body);
    res.json(await getMe(req.member!.id));
  }),
);
