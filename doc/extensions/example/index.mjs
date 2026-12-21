/**
 * 示例 API 扩展。
 *
 * 复制到 data/extensions/hello/ 目录下（入口文件为 index.mjs 或 index.js），
 * 设置 EXTENSIONS=open 后重启（或等待自动热重载）即可访问：
 *   GET /hello/ping?name=world
 */
export default {
  apiVersion: 1,
  name: 'Hello API',
  description: '示例扩展：返回一段 JSON',
  version: '1.0.0',
  defaults: {
    basePath: '/hello',
    rateLimit: { maxRequests: 120, windowMs: 60 * 1000 },
    cache: { ttlSeconds: 60, max: 100 },
  },

  create(ctx) {
    ctx.logger.info('Hello API initialized');

    return {
      /**
       * @param {Request} request 路径已剥离 basePath 的请求
       * @param {{ extensionId: string, basePath: string, clientIP: string }} requestContext
       */
      async fetch(request, requestContext) {
        const url = new URL(request.url);

        if (url.pathname === '/ping') {
          return Response.json({
            ok: true,
            extension: requestContext.extensionId,
            basePath: requestContext.basePath,
            name: url.searchParams.get('name') ?? 'world',
            clientIP: requestContext.clientIP,
          });
        }

        return Response.json({ error: 'Not Found' }, { status: 404 });
      },
    };
  },

  dispose() {
    // 如果扩展创建了定时器、监听器或连接，在这里清理；热重载替换或进程退出时会调用
  },
};
