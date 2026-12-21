/**
 * API 扩展（extension）公共契约与类型定义。
 *
 * 扩展以纯 ESM JavaScript 模块的形式放在 <EXTENSIONS_DIR>/<id>/index.js，
 * 默认导出一个符合 ExtensionModule 的对象。宿主负责校验、挂载路由、
 * 统一中间件链（CORS / 限流 / 访问日志 / 调用统计 / LRU 缓存）以及热重载。
 */

/** 当前扩展契约版本；模块必须声明相同的 apiVersion */
export const EXTENSION_API_VERSION = 1;

/** 内置接口占用的扩展 id，外部扩展不能使用 */
export const RESERVED_EXTENSION_IDS: readonly string[] = ['music', 'avatar', 'emoji'];

/** 宿主占用的路由前缀，外部扩展 basePath 不能等于或位于这些前缀之下 */
export const RESERVED_BASE_PATHS: readonly string[] = [
  '/',
  '/admin',
  '/static',
  '/docs',
  '/healthz',
  '/music',
  '/avatar',
  '/emoji',
];

/** 单个扩展接口的默认限流配置：600 次 / 分钟，与内置接口一致 */
export const DEFAULT_RATE_LIMIT = { maxRequests: 600, windowMs: 60 * 1000 } as const;

/** 缓存默认容量 */
export const DEFAULT_CACHE_MAX = 200;

/** 提供给扩展模块的日志接口（宿主会自动附加扩展 id 标签） */
export interface ExtensionLogger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface ExtensionRateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export interface ExtensionCacheConfig {
  /** 缓存时间（秒），必须为正整数 */
  ttlSeconds: number;
  /** 最多缓存条目数 */
  max?: number;
  /** 参与缓存键计算的请求头 */
  varyHeaders?: string[];
  /** 返回 true 时不缓存本次响应（仅模块默认值可用，JSON 配置无法表达函数） */
  skipWhen?: (data: any) => boolean;
}

/** 模块 defaults 支持的部分字段覆盖 */
export interface ExtensionDefaults {
  basePath?: string;
  rateLimit?: Partial<ExtensionRateLimitConfig> | null;
  cache?: Partial<ExtensionCacheConfig> | null;
}

/**
 * data/config/extensions.json 中单个扩展的运行时覆盖配置。
 * 未提供的字段沿用模块 defaults；null 表示显式关闭限流/缓存。
 */
export interface ExtensionConfigEntry {
  enabled?: boolean;
  basePath?: string;
  rateLimit?: Partial<ExtensionRateLimitConfig> | null;
  cache?: Partial<ExtensionCacheConfig> | null;
}

export type ExtensionConfigMap = Record<string, ExtensionConfigEntry>;

/** 解析后的有效配置（模块 defaults 与运行时覆盖合并后） */
export interface ExtensionEffectiveConfig {
  basePath: string;
  rateLimit: ExtensionRateLimitConfig | null;
  cache: Required<Pick<ExtensionCacheConfig, 'ttlSeconds' | 'max' | 'varyHeaders'>> & {
    skipWhen?: (data: any) => boolean;
  } | null;
}

/** create(ctx) 收到的宿主上下文 */
export interface ExtensionContext {
  apiVersion: number;
  extensionId: string;
  dataDir: string;
  logger: ExtensionLogger;
  /** 加载时的有效配置只读副本（配置变化后会重新加载模块） */
  config: {
    basePath: string;
    rateLimit: ExtensionRateLimitConfig | null;
    cache: {
      ttlSeconds: number;
      max: number;
      varyHeaders: string[];
    } | null;
  };
}

/** 每次请求传给 handler.fetch 的上下文 */
export interface ExtensionRequestContext {
  extensionId: string;
  basePath: string;
  clientIP: string;
  logger: ExtensionLogger;
}

/** 扩展的请求处理入口，request 的路径已剥离 basePath */
export interface ExtensionHandler {
  fetch(request: Request, context: ExtensionRequestContext): Response | Promise<Response>;
}

/** 扩展模块默认导出形态 */
export interface ExtensionModule {
  apiVersion: number;
  name?: string;
  description?: string;
  version?: string;
  defaults?: ExtensionDefaults;
  create(context: ExtensionContext): ExtensionHandler | Promise<ExtensionHandler>;
  dispose?(): void | Promise<void>;
}

export type ExtensionKind = 'builtin' | 'external';

export type ExtensionStatusValue = 'loaded' | 'failed' | 'disabled';

export interface ExtensionStatusEntry {
  id: string;
  kind: ExtensionKind;
  name: string;
  description: string;
  version?: string;
  enabled: boolean;
  status: ExtensionStatusValue;
  basePath: string;
  rateLimit: ExtensionRateLimitConfig | null;
  cache: {
    ttlSeconds: number;
    max: number;
    varyHeaders: string[];
  } | null;
  loadedAt?: string;
  lastAttemptAt?: string;
  lastReloadAt?: string;
  /** 最近一次失败原因（已加载版本重载失败时也会保留旧版本并显示该错误） */
  error?: string;
  /** 内置扩展为 'builtin'，外部扩展为入口文件绝对路径 */
  source: string;
}

export interface ExtensionStatus {
  /** 是否通过 EXTENSIONS=open 启用了外部扩展机制 */
  enabled: boolean;
  extensionsDir: string;
  configPath: string;
  extensions: ExtensionStatusEntry[];
}

export interface ExtensionReloadResult {
  reloaded: string[];
  failed: Array<{ id: string; error: string }>;
}

/** 扩展加载/配置校验错误 */
export class ExtensionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtensionValidationError';
  }
}
