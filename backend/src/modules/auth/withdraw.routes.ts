import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { config } from '../../config/env.js';
import { clearAuthCookies } from './tokens.js';
import { withdrawMember } from './withdraw.service.js';

export const withdrawRouter = Router();

// 비밀번호 확인이 들어 있어 무차별 대입을 막는다
const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요' },
});

const schema = z.object({
  password: z.string().min(1, '비밀번호를 입력해 주세요').max(200),
  confirmCancelReservationIds: z.array(z.number().int().positive()).max(200).optional(),
});

withdrawRouter.delete(
  '/me',
  requireAuth,
  limiter,
  validate({ body: schema }),
  ah(async (req, res) => {
    await withdrawMember(req.member!.id, req.body.password, req.body.confirmCancelReservationIds ?? []);
    clearAuthCookies(res);
    res.status(204).end();
  }),
);
