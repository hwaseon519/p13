import { Router } from 'express';
import { reservationsRouter } from './reservations/reservations.routes.js';
import { reviewsRouter } from './reviews/reviews.routes.js';
import { moderationRouter } from './moderation/moderation.routes.js';
import { withdrawRouter } from './auth/withdraw.routes.js';
import { tasteRouter } from './auth/taste.routes.js';

/** 에이전트 A: 예약, 평가(G3), 운영 검수, 탈퇴, 취향 진단 라우터. */
export const groupARouter = Router();
groupARouter.use(reservationsRouter);
groupARouter.use(reviewsRouter);
groupARouter.use(moderationRouter);
groupARouter.use(withdrawRouter);
groupARouter.use(tasteRouter);
