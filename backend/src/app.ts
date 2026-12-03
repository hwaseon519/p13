import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config/env.js';
import { checkOrigin } from './middleware/origin.js';
import { errorHandler, notFound } from './middleware/error.js';
import { optionalAuth } from './middleware/auth.js';
import { readGuest } from './middleware/guest.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { regionsRouter } from './modules/regions/regions.routes.js';
import { regionsAdminRouter } from './modules/regions/admin.routes.js';
import { coursesRouter } from './modules/courses/courses.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { adminRouter } from './modules/admin/accounts.routes.js';
import { groupARouter } from './modules/groupA.routes.js';
import { groupBRouter } from './modules/groupB.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // 프런트엔드 서버(9513)가 /api를 프록시한다. 프록시 헤더를 신뢰해 접속지를 구분한다.
  app.set('trust proxy', 'loopback');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => res.json({ ok: true, service: 'harucourse-backend', port: config.PORT, time: new Date().toISOString() }));

  const api = express.Router();
  api.use(optionalAuth, readGuest, checkOrigin);
  api.use(authRouter);
  api.use(regionsRouter);
  api.use(regionsAdminRouter); // 2차 R2-13
  api.use(coursesRouter);
  api.use(notificationsRouter);
  api.use(dashboardRouter);
  api.use(adminRouter);
  api.use(groupARouter);
  api.use(groupBRouter);
  app.use('/api/v1', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
