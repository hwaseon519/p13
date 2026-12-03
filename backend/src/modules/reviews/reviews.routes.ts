import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission } from '../rbac/permissions.js';
import { getReviewForm, submitReview } from './reviews.service.js';

export const reviewsRouter = Router();

const codeParam = z.object({ courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/) });
const rating = z.number().int('별점은 정수입니다').min(1, '별점은 1~5점입니다').max(5, '별점은 1~5점입니다');

const submissionSchema = z.object({
  spotReviews: z
    .array(z.object({ placeId: z.number().int().positive(), rating, comment: z.string().max(2000, '후기는 2000자 이하입니다').optional() }))
    .min(1, '평가할 장소를 1곳 이상 선택해 주세요')
    .max(30),
  satisfaction: rating,
  routeSatisfaction: rating,
  budgetFit: rating,
  revisitIntent: z.boolean(),
});

reviewsRouter.get(
  '/courses/:courseCode/review',
  requirePermission('review:create'),
  validate({ params: codeParam }),
  ah(async (req, res) => {
    res.json(await getReviewForm(req.member!.id, req.params.courseCode));
  }),
);

reviewsRouter.post(
  '/courses/:courseCode/review',
  requirePermission('review:create'),
  validate({ params: codeParam, body: submissionSchema }),
  ah(async (req, res) => {
    // G3 보류도 201로 응답한다. 사용자에게는 "검수 중"만 보이고 해제 수단은 없다 (FR-063, FR-092).
    res.status(201).json(await submitReview(req.member!.id, req.params.courseCode, req.body));
  }),
);
