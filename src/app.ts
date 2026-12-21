import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { compress } from 'hono/compress';
import adminApi from './routes/api/admin.js';
import { indexPage } from './routes/page/index.js'
import { docPage } from './routes/page/doc.js';
import { adminPage } from './routes/page/admin.js';
import { securityHeaders } from './utils/middleware/security.js';
import { PUBLIC_DIR } from './utils/paths.js';
import { logger } from './utils/logger.js';
import { extensionManager } from './extensions/manager.js';
import { createExtensionDispatchMiddleware } from './extensions/runtime.js';

/**
 * 组装 Hono 应用。
 *
 * 不在 import 时启动 HTTP server，方便测试（app.request）和优雅退出。
 */
export const createApp = (): Hono => {
  const app = new Hono();

  // 全局安全响应头
  app.use('*', securityHeaders);

  // 压缩文本/JSON 响应（LRU 在压缩外层之前缓存未压缩内容）
  app.use('*', compress());

  // 静态资源（表情图片等），目录 public/ 随仓库一起发布
  // serveStatic 会用完整请求路径拼接 root，因此需要先去掉 /static 前缀
  app.use('/static/*', async (c, next) => {
    c.header('Cache-Control', 'public, max-age=86400');
    await next();
  });
  app.use('/static/*', serveStatic({
    root: PUBLIC_DIR,
    rewriteRequestPath: (path) => path.replace(/^\/static/, ''),
  }));

  // 健康检查：不鉴权、不进统计、不缓存
  app.get('/healthz', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ status: 'ok', uptimeSeconds: Math.floor(process.uptime()) });
  });

  // 公开 API（内置 music / avatar / emoji 与外部热重载扩展）
  // 统一由扩展管理器分发；每个扩展的 CORS、限流、访问日志、调用统计、LRU 缓存
  // 与该扩展版本一起构建，热重载时整体原子替换。
  app.use('*', createExtensionDispatchMiddleware(extensionManager));

  // 首页
  app.get('/', indexPage);

  // 文档
  app.get('/docs/:path{.+}', docPage)

  // 管理后台（不在首页提供入口，需要密码登录）
  app.get('/admin', adminPage);
  app.get('/admin/', (c) => c.redirect('/admin', 308));
  app.route('/admin/api', adminApi);

  // 错误处理
  app.onError((err, c) => {
    logger.error(`${err}`, err, 'App');
    return c.json({ message: 'Internal Server Error' }, 500);
  });

  return app;
};

export default createApp;
