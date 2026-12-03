/** 2차 R2-12 (FR-321~329): 운영자 장소 관리와 일괄 등록 */
import express, { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../../db/pool.js';
import { ah, validate } from '../../middleware/validate.js';
import { requireAnyPermission, requirePermission } from '../rbac/permissions.js';
import { adminPlacePatchSchema, adminPlaceSchema } from './place-validate.js';
import { adminPlaceView, createAdminPlace, searchAdminPlaces, setPlaceActive, setPlaceClosures, updateAdminPlace } from './admin-place.service.js';
import { commitImport, previewImport, templateCsv } from './import.service.js';

export const placesAdminRouter = Router();
const idParam = z.object({ placeId: z.coerce.number().int().positive() });
const reason = z.string().trim().min(1, '변경 사유를 입력해 주세요').max(500);

/**
 * 1차 계정 관리 화면의 장소 검색(account:manage, 배열 응답)을 그대로 지원한다.
 * page 파라미터가 있으면 2차 관리자 목록 형식({ items, total })으로 응답한다.
 */
placesAdminRouter.get(
  '/admin/places',
  requireAnyPermission('place:manage_all', 'account:manage'),
  validate({
    query: z.object({
      q: z.string().max(50).optional(),
      region: z.string().max(20).optional(),
      category: z.string().max(20).optional(),
      active: z.enum(['true', 'false']).optional(),
      page: z.coerce.number().int().min(1).max(10000).optional(),
    }),
  }),
  ah(async (req, res) => {
    const f = req.validQuery as { q?: string; region?: string; category?: string; active?: string; page?: number };
    if (f.page == null) {
      const q = f.q?.trim().slice(0, 50) ?? '';
      const rows = await query(
        pool,
        `SELECT p.place_id, p.name, r.name AS region_name FROM place p JOIN region r ON r.region_code = p.region_code
          ${q ? 'WHERE p.name LIKE ?' : ''} ORDER BY p.name LIMIT 50`,
        q ? [`%${q}%`] : [],
      );
      return res.json(rows.map((r) => ({ placeId: r.place_id, name: r.name, regionName: r.region_name })));
    }
    if (!req.member || !['admin'].includes(req.member.role)) return res.status(403).json({ code: 'FORBIDDEN', message: '권한이 없습니다' });
    res.json(await searchAdminPlaces({ q: f.q?.trim() || undefined, region: f.region, category: f.category, active: f.active === undefined ? undefined : f.active === 'true', page: f.page }));
  }),
);

placesAdminRouter.get(
  '/admin/places/import/template',
  requireAnyPermission('place:manage_all', 'place:register_gov'),
  (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', "attachment; filename=\"place-import-template.csv\"; filename*=UTF-8''%EC%9E%A5%EC%86%8C_%EC%9D%BC%EA%B4%84%EB%93%B1%EB%A1%9D_%EC%96%91%EC%8B%9D.csv");
    res.send(templateCsv());
  },
);

placesAdminRouter.post(
  '/admin/places/import',
  requireAnyPermission('place:manage_all', 'place:register_gov'),
  express.text({ type: ['text/csv', 'text/plain', 'application/csv'], limit: '2mb' }),
  ah(async (req, res) => {
    const body = typeof req.body === 'string' ? req.body : '';
    res.status(201).json(await previewImport(req.member!, body));
  }),
);

placesAdminRouter.post(
  '/admin/places/import/:jobId/commit',
  requireAnyPermission('place:manage_all', 'place:register_gov'),
  validate({ params: z.object({ jobId: z.coerce.number().int().positive() }) }),
  ah(async (req, res) => {
    res.json(await commitImport(req.member!, Number(req.params.jobId)));
  }),
);

placesAdminRouter.get(
  '/admin/places/:placeId',
  requirePermission('place:manage_all'),
  validate({ params: idParam }),
  ah(async (req, res) => {
    const v = await adminPlaceView(Number(req.params.placeId));
    if (!v) return res.status(404).json({ code: 'NOT_FOUND', message: '장소를 찾을 수 없습니다' });
    res.json(v);
  }),
);

placesAdminRouter.post(
  '/admin/places',
  requirePermission('place:manage_all'),
  validate({ body: adminPlaceSchema }),
  ah(async (req, res) => {
    const r = await createAdminPlace(req.member!.id, req.body);
    res.status(r.created ? 201 : 200).json({ ...(await adminPlaceView(r.placeId)), merged: !r.created });
  }),
);

placesAdminRouter.patch(
  '/admin/places/:placeId',
  requirePermission('place:manage_all'),
  validate({ params: idParam, body: adminPlacePatchSchema }),
  ah(async (req, res) => {
    const id = Number(req.params.placeId);
    const r = await updateAdminPlace(req.member!.id, id, req.body);
    res.json({ ...(await adminPlaceView(id)), changedFields: r.changes.map((c) => c.field), notifiedCourses: r.notifiedCourses });
  }),
);

placesAdminRouter.put(
  '/admin/places/:placeId/active',
  requirePermission('place:manage_all'),
  validate({ params: idParam, body: z.object({ active: z.boolean(), changeReason: reason }) }),
  ah(async (req, res) => {
    const id = Number(req.params.placeId);
    const r = await setPlaceActive(req.member!.id, id, req.body.active, req.body.changeReason);
    res.json({ ...(await adminPlaceView(id)), notifiedCourses: r.notifiedCourses });
  }),
);

placesAdminRouter.put(
  '/admin/places/:placeId/closures',
  requirePermission('place:manage_all'),
  validate({
    params: idParam,
    body: z.object({
      weeklyDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      tempDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100).optional(),
      changeReason: reason,
    }),
  }),
  ah(async (req, res) => {
    const id = Number(req.params.placeId);
    const r = await setPlaceClosures(req.member!.id, id, req.body);
    res.json({ ...(await adminPlaceView(id)), notifiedCourses: r.notifiedCourses });
  }),
);
