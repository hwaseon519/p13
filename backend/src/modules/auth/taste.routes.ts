import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { ACTIVITY_CODES, FOOD_CODES } from '../courses/catalog.js';
import { saveTasteDiagnosis } from './taste.service.js';

export const tasteRouter = Router();

const schema = z
  .object({
    answers: z.array(z.object({ category: z.enum(['food', 'activity']), code: z.string() })).max(20, '응답은 20개 이하입니다'),
  })
  .superRefine((v, ctx) => {
    for (const [i, a] of v.answers.entries()) {
      const codes: readonly string[] = a.category === 'food' ? FOOD_CODES : ACTIVITY_CODES;
      if (!codes.includes(a.code)) ctx.addIssue({ code: 'custom', path: ['answers', i], message: '알 수 없는 취향 코드입니다' });
    }
  });

// 비회원도 호출할 수 있다. 저장하지 않고 204로 응답하며 취향은 코스 요청 본문으로만 쓴다 (FR-013).
tasteRouter.post(
  '/me/taste-diagnosis',
  validate({ body: schema }),
  ah(async (req, res) => {
    await saveTasteDiagnosis(req.member?.id ?? null, req.body.answers);
    res.status(204).end();
  }),
);
