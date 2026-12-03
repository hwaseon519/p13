import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../../db/pool.js';
import { ah, validate } from '../../middleware/validate.js';
import { NotFoundError } from '../../lib/errors.js';
import { regionAvailability } from '../../gates/g0.js';

export const regionsRouter = Router();

/**
 * 1차 필드(regionCode, name, parentCode, activePlaceCount)와 이름순 정렬은 그대로 둔다.
 * 2차 R2-2·R2-13 (FR-222, FR-331): 공개된 시·군·구만, parentName·shortName·level 추가, ?parent= 필터.
 */
regionsRouter.get(
  '/regions',
  validate({ query: z.object({ parent: z.string().max(20).optional() }) }),
  ah(async (req, res) => {
    const parent = req.validQuery.parent as string | undefined;
    const rows = await query(
      pool,
      `SELECT r.region_code, r.name, r.short_name, r.parent_code, r.level, p.name AS parent_name,
              COALESCE(v.active_place_count, 0) AS n
         FROM region r
         LEFT JOIN region p ON p.region_code = r.parent_code
         LEFT JOIN v_region_place_count v ON v.region_code = r.region_code
        WHERE r.level = 'district' AND r.is_open = TRUE ${parent ? 'AND r.parent_code = ?' : ''}
        ORDER BY r.name`,
      parent ? [parent] : [],
    );
    res.json(
      rows.map((r) => ({
        regionCode: r.region_code,
        name: r.name,
        parentCode: r.parent_code ?? null,
        activePlaceCount: Number(r.n),
        parentName: r.parent_name ?? null,
        shortName: r.short_name,
        level: r.level,
      })),
    );
  }),
);

/** 2차 FR-222: 시·도 17행과 공개된 하위 시·군·구 수. 0이면 화면에서 "준비 중"으로 안내한다. */
regionsRouter.get(
  '/regions/provinces',
  ah(async (_req, res) => {
    const rows = await query(
      pool,
      `SELECT p.region_code, p.name, p.short_name,
              (SELECT COUNT(*) FROM region d WHERE d.parent_code = p.region_code AND d.level = 'district' AND d.is_open = TRUE) AS n
         FROM region p WHERE p.level = 'province' ORDER BY p.sort_order, p.name`,
    );
    res.json(rows.map((r) => ({ regionCode: r.region_code, name: r.name, shortName: r.short_name, openDistrictCount: Number(r.n) })));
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
