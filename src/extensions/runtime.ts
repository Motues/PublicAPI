import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';
import { getClientIP } from '../utils/ip.js';
import { createCorsMiddleware } from '../utils/middleware/cors.js';
import { createRateLimitMiddleware } from '../utils/middleware/rateLimiter.js';
import { createCounterMiddleware } from '../utils/middleware/counter.js';
import { lruCacheMiddleware } from '../utils/middleware/lruCache.js';
import { accessLogMiddleware } from '../utils/middleware/accessLog.js';
import type {
  ExtensionEffectiveConfig,
  ExtensionHandler,
  ExtensionKind,
  ExtensionLogger,
  ExtensionRequestContext,
} from './types.js';

/**
 * 保存模块加载时的原生 Response 构造器。
 *
 * @hono/node-server 在 serve() 时会用自己的 Response 包装类替换 globalThis.Response
 *（用于优化响应写入），其继承自原生 Response，但静态 Response.json() 仍返回原生实例。
 * 直接用运行时的全局 Response 做 instanceof 会把合法响应误判为非 Response，
 * 因此这里保留原生构造器并兼容鸭子类型判断。
 */
const NativeResponse = globalThis.Response;

const isResponse = (value: unknown): value is Response =>
  value instanceof NativeResponse ||
  (typeof value === 'object' &&
    value !== null &&
    typeof (value as { status?: unknown }).status === 'number' &&
    typeof (value as { headers?: { get?: unknown } }).headers?.get === 'function' &&
    typeof (value as { text?: unknown }).text === 'function');

/** 给扩展模块注入带扩展 id 标签的日志接口 */
export const createExtensionLogger = (id: string): ExtensionLogger => ({
  debug: (message) => logger.debug(message, `Ext:${id}`),
  info: (message) => logger.info(message, `Ext:${id}`),
  warn: (message) => logger.warn(message, `Ext:${id}`),
  error: (message, error) => logger.error(message, error, `Ext:${id}`),
});

/** 访问日志是否对公开扩展启用（沿用全局环境变量开关） */
export const isAccessLogEnabled = (): boolean => Boolean(config.logAccessHost || config.logAccessIp);

/**
 * 把请求路径剥离 basePath 后重新构造 Request 交给扩展 handler。
 * 例如 basePath=/hello：
 *   GET /hello        -> GET /
 *   GET /hello/ping?x=1 -> GET /ping?x=1
 * 查询参数、请求头、方法与请求体保持不变。
 */
export const stripBasePathRequest = (request: Request, basePath: string): Request => {
  const url = new URL(request.url);
  if (url.pathname === basePath) {
    url.pathname = '/';
  } else if (url.pathname.startsWith(`${basePath}/`)) {
    url.pathname = url.pathname.slice(basePath.length);
  }

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
  };

  if (request.body !== null && request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half';
  }

  return new Request(url.href, init);
};

export interface ExtensionRuntimeOptions {
  id: string;
  kind: ExtensionKind;
  handler: ExtensionHandler;
  config: ExtensionEffectiveConfig;
}

/**
 * 为单个扩展构建 Hono 子应用。
 *
 * 中间件顺序与之前内置接口保持一致：
 *   访问日志（全局开关开启时） -> CORS -> 限流 -> 调用统计 -> LRU 缓存 -> handler
 * basePath 由 Hono app.route 负责匹配，handler 收到的请求路径已剥离 basePath。
 */
export const buildExtensionApp = (options: ExtensionRuntimeOptions): Hono => {
  const { id, kind, handler, config: effectiveConfig } = options;
  const extLogger = createExtensionLogger(id);

  const app = new Hono();
  const scoped = new Hono();

  if (isAccessLogEnabled()) {
    scoped.use('*', accessLogMiddleware);
  }

  // 公开扩展始终使用全局 CORS 白名单，不启用 credentials
  scoped.use('*', createCorsMiddleware(config.allowedOrigins, config.allowAllOrigins));

  if (effectiveConfig.rateLimit) {
    scoped.use('*', createRateLimitMiddleware({
      maxRequests: effectiveConfig.rateLimit.maxRequests,
      windowMs: effectiveConfig.rateLimit.windowMs,
      scope: id,
    }));
  }

  scoped.use('*', createCounterMiddleware(id));

  if (effectiveConfig.cache) {
    scoped.use('*', lruCacheMiddleware(effectiveConfig.cache.ttlSeconds, {
      namespace: id,
      max: effectiveConfig.cache.max,
      varyHeaders: effectiveConfig.cache.varyHeaders,
      skipWhen: effectiveConfig.cache.skipWhen,
    }));
  }

  scoped.all('*', async (c) => {
    const requestContext: ExtensionRequestContext = {
      extensionId: id,
      basePath: effectiveConfig.basePath,
      clientIP: getClientIP(c),
      logger: extLogger,
    };

    try {
      const strippedRequest = stripBasePathRequest(c.req.raw, effectiveConfig.basePath);
      const response = await handler.fetch(strippedRequest, requestContext);
      if (!isResponse(response)) {
        throw new TypeError('扩展 handler.fetch 必须返回 Response');
      }
      return response;
    } catch (error) {
      logger.error(
        `Extension ${id} handler error on ${c.req.method} ${c.req.path}: ${(error as Error)?.message ?? String(error)}`,
        error,
        'Extensions'
      );
      return c.json({ message: 'Internal Server Error' }, 500);
    }
  });

  scoped.onError((error, c) => {
    logger.error(`Extension ${id} (scoped) error: ${(error as Error)?.message ?? String(error)}`, error, 'Extensions');
    return c.json({ message: 'Internal Server Error' }, 500);
  });

  app.route(effectiveConfig.basePath, scoped);
  app.onError((error, c) => {
    logger.error(`Extension ${id} error: ${(error as Error)?.message ?? String(error)}`, error, 'Extensions');
    return c.json({ message: 'Internal Server Error' }, 500);
  });

  // kind 当前不参与运行逻辑，保留在签名中便于后续按内置/外部区分行为与日志
  void kind;
  return app;
};

/** 扩展分发中间件需要的最小注册表接口 */
export interface ExtensionDispatcher {
  match(path: string): { app: { fetch(request: Request, env?: unknown): Response | Promise<Response> } } | undefined;
}

/**
 * 根应用使用的分发中间件：命中扩展时交给该版本的子应用处理，否则继续走宿主路由。
 * 返回的 Response 会继续经过根应用的外层安全头/压缩中间件。
 */
export const createExtensionDispatchMiddleware = (dispatcher: ExtensionDispatcher) => {
  return async (c: Context, next: Next): Promise<Response | void> => {
    const entry = dispatcher.match(c.req.path);
    if (!entry) {
      await next();
      return;
    }
    // 透传底层连接的 env（incoming/outgoing），否则子应用里的 getConnInfo() 取不到 socket 地址，
    // 访问日志/限流/扩展 clientIP 都会退化成 Unknown。
    return entry.app.fetch(c.req.raw, c.env);
  };
};
