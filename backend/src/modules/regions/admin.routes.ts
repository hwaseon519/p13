/**
 * 2차 R2-13 (FR-331~335): 운영자 추천 지역 관리.
 * 새 시·군·구는 비공개로 만들고, 장소 수가 기준(g0.min_places) 미만이면 확인을 거쳐야 공개한다.
 * 인근 지역은 양방향으로 저장해 1차 "인근 지역 포함"(G0·후보 조회)에 그대로 쓰인다.
 * 바꾼 값은 admin_audit_log에 남긴다.
 */
import { Router } from 'express';
import { z } from 'zod';
import { pool, exec, one, query } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getNumberSetting } from '../../db/settings.js';
import { ah, validate } from '../../middleware/validate.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { requirePermission } from '../rbac/permissions.js';

export const regionsAdminRouter = Router();
const guard = requirePermission('region:manage');
const codeParam = z.object({ regionCode: z.string().max(20) });

async function audit(db: any, entityType: 'region' | 'region_adjacent', key: string, field: string, oldV: string | null, newV: string | null, by: number) {
  await exec(db, 'INSERT INTO admin_audit_log (entity_type, entity_key, field_name, old_value, new_value, changed_by) VALUES (?,?,?,?,?,?)', [
    entityType, key, field, oldV?.slice(0, 200) ?? null, newV?.slice(0, 200) ?? null, by,
  ]);
}

async function regionList(codes?: string[]) {
  const threshold = await getNumberSetting('g0.min_places');
  const rows = await query(
    pool,
    `SELECT r.region_code, r.name, r.short_name, r.level, r.parent_code, r.is_open, r.center_lat, r.center_lng, r.sort_order,
            COALESCE(v.active_place_count, 0) AS n
       FROM region r LEFT JOIN v_region_place_count v ON v.region_code = r.region_code
      ${codes ? 'WHERE r.region_code IN (?)' : ''}
      ORDER BY r.level = 'district', COALESCE(r.sort_order, 999), r.name`,
    codes ? [codes] : [],
  );
  const cats = await query(pool, 'SELECT region_code, category, active_place_count AS n FROM v_region_place_category');
  const adj = await query(pool, 'SELECT region_code, adjacent_code FROM region_adjacent');
  return rows.map((r) => {
    const isDistrict = r.level === 'district';
    const categoryCounts: Record<string, number> = {};
    for (const c of cats.filter((x) => x.region_code === r.region_code)) categoryCounts[c.category] = Number(c.n);
    return {
      regionCode: r.region_code,
      name: r.name,
      shortName: r.short_name,
      level: r.level,
      parentCode: r.parent_code ?? null,
      isOpen: !!r.is_open,
      centerLat: r.center_lat == null ? null : Number(r.center_lat),
      centerLng: r.center_lng == null ? null : Number(r.center_lng),
      activePlaceCount: Number(r.n),
      categoryCounts,
      threshold,
      meetsThreshold: isDistrict ? Number(r.n) >= threshold : null,
      adjacentCodes: adj.filter((a) => a.region_code === r.region_code).map((a) => a.adjacent_code).sort(),
    };
  });
}

regionsAdminRouter.get(
  '/admin/regions',
  guard,
  ah(async (_req, res) => res.json(await regionList())),
);

regionsAdminRouter.post(
  '/admin/regions',
  guard,
  validate({
    body: z.object({
      regionCode: z.string().regex(/^[a-z]+-[a-z0-9-]+$/, '지역코드는 "시도-영문이름" 형식입니다 (예: busan-haeundae)').max(20),
      name: z.string().trim().min(1, '지역 이름을 입력해 주세요').max(50),
      shortName: z.string().trim().min(1, '짧은 이름을 입력해 주세요').max(20),
      parentCode: z.string().max(20),
      centerLat: z.number().min(33).max(39),
      centerLng: z.number().min(124).max(132),
    }),
  }),
  ah(async (req, res) => {
    const b = req.body;
    const parent = await one(pool, "SELECT region_code FROM region WHERE region_code = ? AND level = 'province'", [b.parentCode]);
    if (!parent) throw new ValidationError('상위 시·도를 선택해 주세요', { parentCode: '상위 시·도를 선택해 주세요' });
    if (await one(pool, 'SELECT 1 AS x FROM region WHERE region_code = ?', [b.regionCode])) throw new ConflictError('REGION_EXISTS', '이미 있는 지역코드입니다');
    await withTransaction(async (c) => {
      await exec(
        c,
        `INSERT INTO region (region_code, name, short_name, parent_code, level, is_open, center_lat, center_lng) VALUES (?,?,?,?,'district',FALSE,?,?)`,
        [b.regionCode, b.name, b.shortName, b.parentCode, b.centerLat, b.centerLng],
      );
      await audit(c, 'region', b.regionCode, 'created', null, b.name, req.member!.id);
    });
    res.status(201).json((await regionList([b.regionCode]))[0]);
  }),
);

regionsAdminRouter.put(
  '/admin/regions/:regionCode/open',
  guard,
  validate({ params: codeParam, body: z.object({ open: z.boolean(), confirmBelowThreshold: z.boolean().default(false) }) }),
  ah(async (req, res) => {
    const code = req.params.regionCode;
    const [r] = await regionList([code]);
    if (!r) throw new NotFoundError('지역을 찾을 수 없습니다');
    if (r.level !== 'district') throw new ValidationError('시·군·구만 공개 여부를 바꿀 수 있습니다');
    if (req.body.open && !r.meetsThreshold && !req.body.confirmBelowThreshold) {
      throw new ConflictError('BELOW_THRESHOLD', `${r.name}의 장소가 ${r.activePlaceCount}곳으로 기준 ${r.threshold}곳보다 적어요. 공개하면 사용자가 코스를 만들 수 없어요(G0)`, {
        activePlaceCount: r.activePlaceCount,
        threshold: r.threshold,
      });
    }
    if (r.isOpen !== req.body.open) {
      await withTransaction(async (c) => {
        await exec(c, 'UPDATE region SET is_open = ? WHERE region_code = ?', [req.body.open, code]);
        await audit(c, 'region', code, 'is_open', r.isOpen ? '1' : '0', req.body.open ? '1' : '0', req.member!.id);
      });
    }
    res.json((await regionList([code]))[0]);
  }),
);

regionsAdminRouter.put(
  '/admin/regions/:regionCode/adjacent',
  guard,
  validate({ params: codeParam, body: z.object({ adjacentCodes: z.array(z.string().max(20)).max(30) }) }),
  ah(async (req, res) => {
    const code = req.params.regionCode;
    const [r] = await regionList([code]);
    if (!r || r.level !== 'district') throw new NotFoundError('시·군·구 지역을 찾을 수 없습니다');
    const want = [...new Set(req.body.adjacentCodes as string[])].filter((x) => x !== code).sort();
    if (want.length) {
      const ok = await query(pool, "SELECT region_code FROM region WHERE region_code IN (?) AND level = 'district'", [want]);
      if (ok.length !== want.length) throw new ValidationError('시·군·구 지역만 인근 지역으로 고를 수 있습니다', { adjacentCodes: '알 수 없는 지역이 있습니다' });
    }
    await withTransaction(async (c) => {
      await exec(c, 'DELETE FROM region_adjacent WHERE region_code = ? OR adjacent_code = ?', [code, code]);
      for (const a of want) await exec(c, 'INSERT IGNORE INTO region_adjacent (region_code, adjacent_code) VALUES (?,?),(?,?)', [code, a, a, code]);
      if (r.adjacentCodes.join(',') !== want.join(',')) await audit(c, 'region_adjacent', code, 'adjacent', r.adjacentCodes.join(',') || null, want.join(',') || null, req.member!.id);
    });
    res.json((await regionList([code]))[0]);
  }),
);
