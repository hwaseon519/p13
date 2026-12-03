import { Router } from 'express';
import { pool, one, query } from '../../db/pool.js';
import { ah } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { getNumberSetting } from '../../db/settings.js';
import { requirePermission } from '../rbac/permissions.js';
import { ValidationError } from '../../lib/errors.js';
import { addDays, todayKst } from '../../lib/time.js';

export const dashboardRouter = Router();

const n = (v: unknown) => Number(v ?? 0);

/** 메인 대시보드의 공개 통계. 개인정보 없이 집계만 돌려준다 (FR-004). */
dashboardRouter.get(
  '/dashboard/overview',
  ah(async (_req, res) => {
    const threshold = await getNumberSetting('g0.min_places');
    const [places, courses, reviews, rating, regions] = await Promise.all([
      one(pool, `SELECT COUNT(*) n FROM place WHERE is_active = TRUE`),
      one(pool, `SELECT COUNT(DISTINCT course_code) n FROM course WHERE status IN ('active','in_use','completed','archived')`),
      one(pool, `SELECT COUNT(*) n FROM spot_review WHERE review_status = 'normal'`),
      one(pool, `SELECT AVG(rating) a FROM spot_review WHERE review_status = 'normal'`),
      query(
        pool,
        `SELECT r.region_code, r.name, COALESCE(v.active_place_count, 0) AS n
           FROM region r LEFT JOIN v_region_place_count v ON v.region_code = r.region_code
          WHERE r.level = 'district' AND r.is_open = TRUE -- 2차: 시·도와 비공개 지역은 1차 통계에서 제외 (RG-26)
          ORDER BY n DESC, r.name`,
      ),
    ]);
    res.json({
      stats: {
        regions: regions.length,
        places: n(places?.n),
        courses: n(courses?.n),
        reviews: n(reviews?.n),
        avgRating: rating?.a == null ? null : Math.round(Number(rating.a) * 10) / 10,
      },
      g0Threshold: threshold,
      regions: regions.map((r) => ({ regionCode: r.region_code, name: r.name, placeCount: n(r.n), sufficient: n(r.n) >= threshold })),
    });
  }),
);

/** 역할별 요약. 본인 범위 또는 운영자 전체 집계만 돌려준다. */
dashboardRouter.get(
  '/dashboard/me',
  requireAuth,
  ah(async (req, res) => {
    const { id, role, organizationId } = req.member!;
    if (role === 'user') {
      const counts = await query(pool, `SELECT status, COUNT(*) n FROM v_current_course WHERE member_id = ? GROUP BY status`, [id]);
      const unread = await one(pool, 'SELECT COUNT(*) n FROM notification WHERE member_id = ? AND read_at IS NULL', [id]);
      const recent = await query(
        pool,
        `SELECT c.course_code, c.status, cr.visit_date, rg.name AS region_name, COALESCE(s.total_estimated_cost,0) AS cost
           FROM v_current_course c JOIN course_request cr ON cr.request_id = c.request_id
           JOIN region rg ON rg.region_code = cr.region_code
           LEFT JOIN v_course_summary s ON s.course_id = c.course_id
          WHERE c.member_id = ? ORDER BY c.created_at DESC, c.course_id DESC LIMIT 5`,
        [id],
      );
      const byStatus: Record<string, number> = {};
      for (const c of counts) byStatus[c.status] = n(c.n);
      return res.json({
        role,
        courses: byStatus,
        unreadNotifications: n(unread?.n),
        recent: recent.map((r) => ({
          courseCode: r.course_code,
          status: r.status,
          visitDate: r.visit_date instanceof Date ? new Date(r.visit_date.getTime() + 9 * 3600_000).toISOString().slice(0, 10) : String(r.visit_date).slice(0, 10),
          regionName: r.region_name,
          totalCost: n(r.cost),
        })),
      });
    }
    if (role === 'store_admin') {
      const places = await one(pool, 'SELECT COUNT(*) n FROM place_manager WHERE member_id = ?', [id]);
      const pending = await one(
        pool,
        `SELECT COUNT(*) n FROM place_change_log l JOIN place_manager m ON m.place_id = l.place_id AND m.member_id = ? WHERE l.review_status = 'pending'`,
        [id],
      );
      const recent = await query(
        pool,
        `SELECT p.place_id, p.name, p.is_active FROM place p JOIN place_manager m ON m.place_id = p.place_id WHERE m.member_id = ? ORDER BY p.name LIMIT 5`,
        [id],
      );
      return res.json({
        role,
        places: n(places?.n),
        pendingPriceChanges: n(pending?.n),
        recentPlaces: recent.map((p) => ({ placeId: p.place_id, name: p.name, isActive: !!p.is_active })),
      });
    }
    if (role === 'gov_admin') {
      const places = organizationId
        ? await one(pool, 'SELECT COUNT(*) n, SUM(is_active) a FROM place WHERE organization_id = ?', [organizationId])
        : null;
      const events = organizationId
        ? await one(pool, `SELECT COUNT(*) n FROM place WHERE organization_id = ? AND event_end IS NOT NULL AND event_end >= CURRENT_DATE`, [organizationId])
        : null;
      return res.json({ role, organizationId, places: n(places?.n), activePlaces: n(places?.a), runningEvents: n(events?.n) });
    }
    // admin
    const [heldS, heldC, price, roles, gates, accounts] = await Promise.all([
      one(pool, `SELECT COUNT(*) n FROM spot_review WHERE review_status = 'held'`),
      one(pool, `SELECT COUNT(*) n FROM course_review WHERE review_status = 'held'`),
      one(pool, `SELECT COUNT(*) n FROM place_change_log WHERE review_status = 'pending'`),
      query(pool, `SELECT role, status, COUNT(*) n FROM member GROUP BY role, status`),
      query(pool, `SELECT gate_code, status, COUNT(*) n FROM gate_event GROUP BY gate_code, status ORDER BY gate_code`),
      one(pool, `SELECT COUNT(*) n FROM member WHERE role IN ('store_admin','gov_admin')`),
    ]);
    res.json({
      role,
      heldReviews: n(heldS?.n) + n(heldC?.n),
      pendingPriceChanges: n(price?.n),
      institutionAccounts: n(accounts?.n),
      members: roles.map((r) => ({ role: r.role, status: r.status, count: n(r.n) })),
      gates: gates.map((g) => ({ gate: g.gate_code, status: g.status, count: n(g.n) })),
    });
  }),
);

/**
 * 2차 R2-11 (FR-311~317): 운영자 대시보드. 저장하지 않고 요청마다 집계한다 (research R9).
 * 이메일·닉네임 같은 개인 식별 정보는 돌려주지 않는다 (FR-316).
 */
const ymd = /^\d{4}-\d{2}-\d{2}$/;
dashboardRouter.get(
  '/admin/dashboard',
  requirePermission('dashboard:admin'),
  ah(async (req, res) => {
    const today = todayKst();
    const days = await getNumberSetting('dashboard.default_days');
    const top = await getNumberSetting('dashboard.top_places');
    const to = typeof req.query.to === 'string' ? req.query.to : today;
    const from = typeof req.query.from === 'string' ? req.query.from : addDays(to, -(days - 1));
    if (!ymd.test(from) || !ymd.test(to)) throw new ValidationError('기간은 YYYY-MM-DD 형식입니다', { from: '날짜 형식을 확인해 주세요' });
    if (from > to) throw new ValidationError('시작일이 종료일보다 늦어요', { from: '시작일은 종료일보다 빠르거나 같아야 해요' });
    if (addDays(from, 365) < to) throw new ValidationError('기간은 최대 366일까지 고를 수 있어요', { to: '기간을 366일 이내로 줄여 주세요' });
    // KST 날짜 경계 (DB 세션 시간대는 +09:00)
    const start = `${from} 00:00:00`;
    const end = `${addDays(to, 1)} 00:00:00`;
    const COURSE_IN = `c.version_no = 1 AND c.status NOT IN ('failed', 'generating') AND c.created_at >= ? AND c.created_at < ?`;

    const [byRole, newMembers, courses, sat, daily, regions, places] = await Promise.all([
      query(pool, `SELECT role, COUNT(*) AS n FROM member WHERE status <> 'withdrawn' GROUP BY role`),
      one(pool, `SELECT COUNT(*) AS n FROM member WHERE status <> 'withdrawn' AND created_at >= ? AND created_at < ?`, [start, end]),
      one(pool, `SELECT COUNT(*) AS n FROM course c WHERE ${COURSE_IN}`, [start, end]),
      one(
        pool,
        `SELECT AVG(satisfaction) AS s, AVG(route_satisfaction) AS r, COUNT(*) AS n FROM course_review
          WHERE review_status = 'normal' AND created_at >= ? AND created_at < ?`,
        [start, end],
      ),
      query(pool, `SELECT DATE_FORMAT(c.created_at, '%Y-%m-%d') AS d, COUNT(*) AS n FROM course c WHERE ${COURSE_IN} GROUP BY d`, [start, end]),
      query(
        pool,
        `SELECT cr.region_code, r.name, COUNT(*) AS n FROM course c JOIN course_request cr ON cr.request_id = c.request_id
           JOIN region r ON r.region_code = cr.region_code
          WHERE ${COURSE_IN} GROUP BY cr.region_code, r.name ORDER BY n DESC, r.name`,
        [start, end],
      ),
      query(
        pool,
        `SELECT p.place_id, p.name, p.category, rg.name AS region_name, COUNT(*) AS n, pr.avg_rating
           FROM course c
           JOIN v_current_course cur ON cur.course_code = c.course_code
           JOIN course_spot s ON s.course_id = cur.course_id AND s.place_id IS NOT NULL
           JOIN place p ON p.place_id = s.place_id
           JOIN region rg ON rg.region_code = p.region_code
           LEFT JOIN v_place_rating pr ON pr.place_id = p.place_id
          WHERE ${COURSE_IN}
          GROUP BY p.place_id, p.name, p.category, rg.name, pr.avg_rating
          ORDER BY n DESC, p.place_id LIMIT ?`,
        [start, end, top],
      ),
    ]);
    const counts = new Map(daily.map((d) => [d.d, Number(d.n)]));
    const dailyCourses: { date: string; count: number }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) dailyCourses.push({ date: d, count: counts.get(d) ?? 0 });
    const membersByRole: Record<string, number> = {};
    for (const r of byRole) membersByRole[r.role] = Number(r.n);
    const round1 = (v: unknown) => (v == null ? null : Math.round(Number(v) * 10) / 10);
    const courseCount = n(courses?.n);
    res.json({
      period: { from, to },
      empty: courseCount === 0 && n(newMembers?.n) === 0 && n(sat?.n) === 0,
      cards: {
        totalMembers: Object.values(membersByRole).reduce((a, b) => a + b, 0),
        membersByRole,
        newMembers: n(newMembers?.n),
        courseCount,
        avgSatisfaction: round1(sat?.s),
        avgRouteSatisfaction: round1(sat?.r),
      },
      dailyCourses,
      regionCourses: regions.map((r) => ({ regionCode: r.region_code, name: r.name, count: Number(r.n) })),
      topPlaces: places.map((p) => ({
        placeId: p.place_id,
        name: p.name,
        regionName: p.region_name,
        category: p.category,
        includedCount: Number(p.n),
        avgRating: p.avg_rating == null ? null : Math.round(Number(p.avg_rating) * 10) / 10,
      })),
    });
  }),
);
