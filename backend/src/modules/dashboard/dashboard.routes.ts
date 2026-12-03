import { Router } from 'express';
import { pool, one, query } from '../../db/pool.js';
import { ah } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { getNumberSetting } from '../../db/settings.js';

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
           FROM region r LEFT JOIN v_region_place_count v ON v.region_code = r.region_code ORDER BY n DESC, r.name`,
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
