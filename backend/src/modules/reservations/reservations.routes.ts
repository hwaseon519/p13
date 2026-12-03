import { Router } from 'express';
import { z } from 'zod';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission } from '../rbac/permissions.js';
import { cancelReservation, createReservation, getBookingOptions } from './reservations.service.js';

export const reservationsRouter = Router();

const spotParams = z.object({ courseCode: z.string().regex(/^[A-Za-z0-9-]{1,20}$/), spotId: z.coerce.number().int().positive() });
const optionsQuery = z.object({ partySize: z.coerce.number().int().min(1).max(50).optional() });
const reserveSchema = z.object({
  reservedTime: z.string().refine((v) => !Number.isNaN(Date.parse(v)) && /T/.test(v), '예약 시간 형식이 올바르지 않습니다'),
  partySize: z.number().int('인원은 정수입니다').min(1, '인원은 1명 이상이어야 합니다').max(50, '인원은 50명 이하입니다'),
  joinWaitlist: z.boolean().default(false),
});

// 조회는 코스 소유자(비회원 포함)가 할 수 있다. 예약과 취소는 회원만 (FR-002).
reservationsRouter.get(
  '/courses/:courseCode/spots/:spotId/booking-options',
  validate({ params: spotParams, query: optionsQuery }),
  ah(async (req, res) => {
    res.json(await getBookingOptions(req, req.params.courseCode, Number(req.params.spotId), req.validQuery.partySize ?? 1));
  }),
);

reservationsRouter.post(
  '/courses/:courseCode/spots/:spotId/reservations',
  requirePermission('reservation:manage_own'),
  validate({ params: spotParams, body: reserveSchema }),
  ah(async (req, res) => {
    res.status(201).json(await createReservation(req, req.params.courseCode, Number(req.params.spotId), req.body));
  }),
);

reservationsRouter.delete(
  '/reservations/:reservationId',
  requirePermission('reservation:manage_own'),
  validate({ params: z.object({ reservationId: z.coerce.number().int().positive() }) }),
  ah(async (req, res) => {
    await cancelReservation(req.member!.id, Number(req.params.reservationId));
    res.status(204).end();
  }),
);
