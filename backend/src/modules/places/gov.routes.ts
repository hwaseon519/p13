import { Router } from 'express';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission } from '../rbac/permissions.js';
import { govPlaceSchema, govPlaceView, listGovPlaces, registerGovPlace } from './gov.service.js';

export const govRouter = Router();
const guard = requirePermission('place:register_gov');

govRouter.get(
  '/gov/places',
  guard,
  ah(async (req, res) => {
    res.json(await listGovPlaces(req.member));
  }),
);

govRouter.post(
  '/gov/places',
  guard,
  validate({ body: govPlaceSchema }),
  ah(async (req, res) => {
    const r = await registerGovPlace(req.member, req.body);
    res.status(r.created ? 201 : 200).json(await govPlaceView(r.placeId));
  }),
);
