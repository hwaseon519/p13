import { Router } from 'express';
import { z } from 'zod';
import { pool, one, query, exec } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { ah, validate } from '../../middleware/validate.js';
import { requirePermission, ROLE_META, ROLE_PERMISSIONS, PERMISSION_LABELS, ROLES } from '../rbac/permissions.js';
import { hashPassword } from '../auth/password.js';
import { invalidateMember } from '../../middleware/auth.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';

export const adminRouter = Router();

/** R14: 목록의 이메일은 마스킹한다. */
export const maskEmail = (e: string) => {
  const [u, d] = e.split('@');
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(2, u.length - 2))}@${d}`;
};

adminRouter.get(
  '/admin/rbac',
  requirePermission('rbac:view'),
  ah(async (_req, res) => {
    res.json({
      roles: ROLES.map((role) => ({
        role,
        label: ROLE_META[role].label,
        description: ROLE_META[role].description,
        permissions: ROLE_PERMISSIONS[role].map((key) => ({ key, label: PERMISSION_LABELS[key] })),
      })),
      guest: { label: '비회원', description: '코스 생성·수정·확정·이용만 가능. 예약·평가·알림 보관은 회원 전용 (FR-002)' },
    });
  }),
);

const listQuery = z.object({
  role: z.enum(['user', 'store_admin', 'gov_admin', 'admin']).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  q: z.string().trim().max(50).optional(),
});

adminRouter.get(
  '/admin/accounts',
  requirePermission('account:manage'),
  validate({ query: listQuery }),
  ah(async (req, res) => {
    const f = req.validQuery as z.infer<typeof listQuery>;
    const where: string[] = [];
    const args: unknown[] = [];
    if (f.role) (where.push('m.role = ?'), args.push(f.role));
    if (f.status) (where.push('m.status = ?'), args.push(f.status));
    if (f.q) (where.push('(m.nickname LIKE ? OR m.email LIKE ?)'), args.push(`%${f.q}%`, `%${f.q}%`));
    const rows = await query(
      pool,
      `SELECT m.member_id, m.email, m.nickname, m.role, m.status, m.organization_id, o.name AS organization_name, m.created_at,
              (SELECT COUNT(*) FROM place_manager pm WHERE pm.member_id = m.member_id) AS place_count
         FROM member m LEFT JOIN organization o ON o.organization_id = m.organization_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY FIELD(m.role,'admin','store_admin','gov_admin','user'), m.member_id LIMIT 300`,
      args,
    );
    const ids = rows.filter((r) => r.role === 'store_admin').map((r) => r.member_id);
    const pm = ids.length ? await query(pool, 'SELECT pm.member_id, p.place_id, p.name FROM place_manager pm JOIN place p ON p.place_id = pm.place_id WHERE pm.member_id IN (?)', [ids]) : [];
    res.json(
      rows.map((r) => ({
        memberId: r.member_id,
        email: maskEmail(r.email),
        nickname: r.nickname,
        role: r.role,
        roleLabel: ROLE_META[r.role as keyof typeof ROLE_META]?.label,
        status: r.status,
        organizationId: r.organization_id,
        organizationName: r.organization_name,
        placeCount: Number(r.place_count),
        places: pm.filter((p) => p.member_id === r.member_id).map((p) => ({ placeId: p.place_id, name: p.name })),
        createdAt: r.created_at,
      })),
    );
  }),
);

const createSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('이메일 형식이 아닙니다').max(200),
    nickname: z.string().trim().min(1).max(50),
    role: z.enum(['store_admin', 'gov_admin']),
    password: z.string().min(10, '비밀번호는 10자 이상이어야 합니다').max(200),
    placeIds: z.array(z.number().int().positive()).max(100).optional(),
    organizationId: z.number().int().positive().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === 'store_admin' && !v.placeIds?.length) ctx.addIssue({ code: 'custom', path: ['placeIds'], message: '제휴매장관리자는 담당 매장을 1곳 이상 연결해야 합니다' });
    if (v.role === 'gov_admin' && !v.organizationId) ctx.addIssue({ code: 'custom', path: ['organizationId'], message: '지자체담당자는 소속 기관을 연결해야 합니다' });
  });

async function assertPlaces(placeIds: number[]) {
  const rows = await query(pool, 'SELECT place_id FROM place WHERE place_id IN (?)', [placeIds]);
  if (rows.length !== new Set(placeIds).size) throw new ValidationError('존재하지 않는 매장이 포함되어 있습니다', { placeIds: '존재하지 않는 매장' });
}
async function assertOrg(orgId: number, type: 'store' | 'government') {
  const o = await one(pool, 'SELECT type FROM organization WHERE organization_id = ?', [orgId]);
  if (!o) throw new ValidationError('존재하지 않는 기관입니다', { organizationId: '존재하지 않는 기관' });
  if (o.type !== type) throw new ValidationError('역할과 기관 유형이 맞지 않습니다', { organizationId: '기관 유형 불일치' });
}

/** FR-084: 기관 계정은 운영자만 만든다. 운영자 계정은 이 API로 만들 수 없다. */
adminRouter.post(
  '/admin/accounts',
  requirePermission('account:manage'),
  validate({ body: createSchema }),
  ah(async (req, res) => {
    const b = req.body as z.infer<typeof createSchema>;
    if (await one(pool, 'SELECT member_id FROM member WHERE email = ?', [b.email])) throw new ConflictError('EMAIL_TAKEN', '이미 가입된 이메일입니다');
    if (b.role === 'store_admin') await assertPlaces(b.placeIds!);
    else await assertOrg(b.organizationId!, 'government');
    const hash = await hashPassword(b.password);
    const id = await withTransaction(async (c) => {
      const r = await exec(c, `INSERT INTO member (email, nickname, role, password_hash, organization_id) VALUES (?,?,?,?,?)`, [
        b.email,
        b.nickname,
        b.role,
        hash,
        b.role === 'gov_admin' ? b.organizationId! : null,
      ]);
      if (b.role === 'store_admin') for (const pid of new Set(b.placeIds!)) await exec(c, 'INSERT INTO place_manager (member_id, place_id) VALUES (?,?)', [r.insertId, pid]);
      return r.insertId;
    });
    res.status(201).json({ memberId: id, email: maskEmail(b.email), nickname: b.nickname, role: b.role, status: 'active' });
  }),
);

const patchSchema = z.object({
  role: z.enum(['user', 'store_admin', 'gov_admin']).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  placeIds: z.array(z.number().int().positive()).max(100).optional(),
  organizationId: z.number().int().positive().nullable().optional(),
});

/** 역할 부여·회수, 활성 상태, 담당 매장·기관 연결. 운영자 계정과 본인은 바꿀 수 없다. */
adminRouter.patch(
  '/admin/accounts/:memberId',
  requirePermission('account:manage'),
  validate({ params: z.object({ memberId: z.coerce.number().int().positive() }), body: patchSchema }),
  ah(async (req, res) => {
    const id = Number(req.params.memberId);
    const b = req.body as z.infer<typeof patchSchema>;
    const m = await one(pool, 'SELECT member_id, role, status, organization_id FROM member WHERE member_id = ?', [id]);
    if (!m) throw new NotFoundError('계정을 찾을 수 없습니다');
    if (m.role === 'admin') throw new ForbiddenError('운영자 계정은 이 화면에서 변경할 수 없습니다');
    if (id === req.member!.id) throw new ForbiddenError('본인 계정은 변경할 수 없습니다');
    const role = b.role ?? m.role;
    const orgId = b.organizationId !== undefined ? b.organizationId : m.organization_id;
    if (role === 'gov_admin') {
      if (!orgId) throw new ValidationError('지자체담당자는 소속 기관이 필요합니다', { organizationId: '필수' });
      await assertOrg(orgId, 'government');
    }
    if (b.placeIds?.length) await assertPlaces(b.placeIds);
    await withTransaction(async (c) => {
      await exec(c, `UPDATE member SET role = ?, status = ?, organization_id = ?, updated_at = CURRENT_TIMESTAMP WHERE member_id = ?`, [
        role,
        b.status ?? m.status,
        role === 'gov_admin' ? orgId : null,
        id,
      ]);
      // 역할이 바뀌거나 비활성화되면 기존 세션을 끊는다 (권한 변경이 즉시 적용되도록 리프레시 토큰 폐기)
      if ((b.role && b.role !== m.role) || b.status === 'disabled') {
        await exec(c, 'UPDATE refresh_token SET revoked_at = CURRENT_TIMESTAMP WHERE member_id = ? AND revoked_at IS NULL', [id]);
      }
      if (role !== 'store_admin') await exec(c, 'DELETE FROM place_manager WHERE member_id = ?', [id]);
      else if (b.placeIds) {
        await exec(c, 'DELETE FROM place_manager WHERE member_id = ?', [id]);
        for (const pid of new Set(b.placeIds)) await exec(c, 'INSERT INTO place_manager (member_id, place_id) VALUES (?,?)', [id, pid]);
      }
    });
    invalidateMember(id);
    res.json({ memberId: id, role, status: b.status ?? m.status });
  }),
);

adminRouter.get(
  '/admin/places',
  requirePermission('account:manage'),
  ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
    const rows = await query(
      pool,
      `SELECT p.place_id, p.name, r.name AS region_name FROM place p JOIN region r ON r.region_code = p.region_code
        ${q ? 'WHERE p.name LIKE ?' : ''} ORDER BY p.name LIMIT 50`,
      q ? [`%${q}%`] : [],
    );
    res.json(rows.map((r) => ({ placeId: r.place_id, name: r.name, regionName: r.region_name })));
  }),
);

adminRouter.get(
  '/admin/organizations',
  requirePermission('account:manage'),
  ah(async (_req, res) => {
    const rows = await query(pool, 'SELECT organization_id, name, type FROM organization ORDER BY type, name');
    res.json(rows.map((r) => ({ organizationId: r.organization_id, name: r.name, type: r.type })));
  }),
);
