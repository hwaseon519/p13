import { Router } from 'express';
import { modifyRouter } from './courses/modify.routes.js';
import { disruptionsRouter } from './disruptions/disruptions.routes.js';
import { partnerRouter } from './places/partner.routes.js';
import { govRouter } from './places/gov.routes.js';
import { placesAdminRouter } from './places/admin.routes.js';
/** 에이전트 B가 채운다: 코스 수정, 변동 재구성, 제휴 매장, 지자체 라우터를 이 라우터에 `use` 한다. */
export const groupBRouter = Router();
groupBRouter.use(modifyRouter);
groupBRouter.use(disruptionsRouter);
groupBRouter.use(partnerRouter);
groupBRouter.use(govRouter);
groupBRouter.use(placesAdminRouter); // 2차 R2-12
