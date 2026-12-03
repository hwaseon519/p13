import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../../db/pool.js';
import { ah, validate } from '../../middleware/validate.js';
import { NotFoundError } from '../../lib/errors.js';
import { regionAvailability } from '../../gates/g0.js';

export const regionsRouter = Router();

regionsRouter.get(
  '/regions',
  ah(async (_req, res) => {
    const rows = await query(
      pool,
      `SELECT r.region_code, r.name, r.parent_code, COALESCE(v.active_place_count, 0) AS n
         FROM region r LEFT JOIN v_region_place_count v ON v.region_code = r.region_code
        ORDER BY r.name`,
    );
    res.json(rows.map((r) => ({ regionCode: r.region_code, name: r.name, parentCode: r.parent_code ?? null, activePlaceCount: Number(r.n) })));
  }),
);

regionsRouter.get(
  '/regions/:regionCode/availability',
  validate({ query: z.object({ includeNearby: z.enum(['true', 'false']).optional() }) }),
  ah(async (req, res) => {
    const a = await regionAvailability(req.params.regionCode, req.validQuery.includeNearby === 'true');
    if (!a) throw new NotFoundError('존재하지 않는 지역입니다');
    res.json(a);
  }),
);
