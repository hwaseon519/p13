import { createApp } from './app.js';
import { config } from './config/env.js';
import { pool } from './db/pool.js';
import { startJobs } from './jobs/index.js';

const app = createApp();
const host = process.env.HOST ?? '0.0.0.0';

const server = app.listen(config.PORT, host, () => {
  console.log(`[server] 백엔드 http://${host}:${config.PORT} (env=${config.NODE_ENV}, 허용 출처 ${config.allowedOrigins.join(', ')})`);
  void startJobs().catch((e) => console.error('[jobs]', e));
});

const shutdown = (sig: string) => {
  console.log(`[server] ${sig} 수신, 종료합니다`);
  server.close(() => void pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 8000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
