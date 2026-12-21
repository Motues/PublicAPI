import {
  DEFAULT_CACHE_MAX,
  DEFAULT_RATE_LIMIT,
  EXTENSION_API_VERSION,
  ExtensionValidationError,
  RESERVED_BASE_PATHS,
  RESERVED_EXTENSION_IDS,
  type ExtensionCacheConfig,
  type ExtensionConfigEntry,
  type ExtensionDefaults,
  type ExtensionEffectiveConfig,
  type ExtensionHandler,
  type ExtensionModule,
  type ExtensionRateLimitConfig,
} from './types.js';

/** 扩展 id：小写字母/数字开头，后续可含小写字母、数字、连字符，最长 32 字符 */
const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** basePath 允许的字符：仅站内绝对路径的常见字符，避免编码/查询/控制字符歧义 */
const BASE_PATH_PATTERN = /^\/[A-Za-z0-9._~\/-]+$/;

const MAX_BASE_PATH_LENGTH = 128;
const MAX_RATE_LIMIT_REQUESTS = 1_000_000;
const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_CACHE_ENTRIES = 10_000;
const MAX_VARY_HEADERS = 16;
const MAX_HEADER_NAME_LENGTH = 64;

export const isValidExtensionId = (value: string): boolean => EXTENSION_ID_PATTERN.test(value);

export const isReservedExtensionId = (id: string): boolean => RESERVED_EXTENSION_IDS.includes(id);

/** 路由前缀是否命中宿主保留路径（含其子路径） */
export const isReservedBasePath = (basePath: string): boolean =>
  RESERVED_BASE_PATHS.some((reserved) =>
    reserved === '/' ? basePath === '/' : basePath === reserved || basePath.startsWith(`${reserved}/`)
  );

/**
 * 规范化并校验 basePath。
 * 规则：必须以 / 开头、不能是根路径、去掉末尾多余的 /、不能包含 .. / . 段、//、查询、井号、百分号或反斜杠。
 */
export const normalizeBasePath = (value: unknown, field: string): string => {
  if (typeof value !== 'string') {
    throw new ExtensionValidationError(`${field} 必须是字符串`);
  }

  let path = value.trim();
  if (path === '') {
    throw new ExtensionValidationError(`${field} 不能为空`);
  }
  if (!path.startsWith('/')) {
    throw new ExtensionValidationError(`${field} 必须以 / 开头`);
  }

  // 去掉除根路径外的末尾斜杠，统一内部表示
  path = path.replace(/\/+$/, '');
  if (path === '') {
    throw new ExtensionValidationError(`${field} 不能是根路径 /`);
  }
  if (path.length > MAX_BASE_PATH_LENGTH) {
    throw new ExtensionValidationError(`${field} 长度不能超过 ${MAX_BASE_PATH_LENGTH} 个字符`);
  }
  if (!BASE_PATH_PATTERN.test(path)) {
    throw new ExtensionValidationError(`${field} 只能包含字母、数字、- _ . ~ / 等路径字符，且不能包含空格或特殊字符`);
  }
  if (path.includes('//') || path.includes('/./') || path.includes('/../') || path.endsWith('/.') || path.endsWith('/..') || path === '/.') {
    throw new ExtensionValidationError(`${field} 不能包含 . 或 .. 路径段，也不能包含连续斜杠`);
  }

  return path;
};

/** 外部扩展不允许占用宿主保留路由前缀 */
export const assertBasePathNotReserved = (basePath: string, field: string): void => {
  if (isReservedBasePath(basePath)) {
    throw new ExtensionValidationError(`${field} 不能使用宿主保留路径 ${basePath}`);
  }
};

/** 规范化默认 basePath：未提供时使用 /<id> */
export const normalizeDefaultBasePath = (id: string, value: unknown): string => {
  if (value === undefined) {
    return `/${id}`;
  }
  return normalizeBasePath(value, `${id}.defaults.basePath`);
};

const isPositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 解析限流字段（允许部分字段，null 表示显式关闭） */
export const parseRateLimitInput = (
  value: unknown,
  field: string
): Partial<ExtensionRateLimitConfig> | null | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (!isPlainObject(value)) {
    throw new ExtensionValidationError(`${field} 必须是对象或 null`);
  }

  const result: Partial<ExtensionRateLimitConfig> = {};
  if (value.maxRequests !== undefined) {
    if (!isPositiveInt(value.maxRequests) || value.maxRequests > MAX_RATE_LIMIT_REQUESTS) {
      throw new ExtensionValidationError(`${field}.maxRequests 必须是 1-${MAX_RATE_LIMIT_REQUESTS} 之间的整数`);
    }
    result.maxRequests = value.maxRequests;
  }
  if (value.windowMs !== undefined) {
    if (!isPositiveInt(value.windowMs) || value.windowMs > MAX_WINDOW_MS) {
      throw new ExtensionValidationError(`${field}.windowMs 必须是 1-${MAX_WINDOW_MS} 之间的整数（毫秒）`);
    }
    result.windowMs = value.windowMs;
  }
  return result;
};

/** 解析缓存字段（允许部分字段，null 表示显式关闭；skipWhen 仅模块 defaults 可用） */
export const parseCacheInput = (
  value: unknown,
  field: string,
  allowSkipWhen: boolean
): Partial<ExtensionCacheConfig> | null | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (!isPlainObject(value)) {
    throw new ExtensionValidationError(`${field} 必须是对象或 null`);
  }

  const result: Partial<ExtensionCacheConfig> = {};
  if (value.ttlSeconds !== undefined) {
    if (!isPositiveInt(value.ttlSeconds) || value.ttlSeconds > MAX_CACHE_TTL_SECONDS) {
      throw new ExtensionValidationError(`${field}.ttlSeconds 必须是 1-${MAX_CACHE_TTL_SECONDS} 之间的整数（秒）`);
    }
    result.ttlSeconds = value.ttlSeconds;
  }
  if (value.max !== undefined) {
    if (!isPositiveInt(value.max) || value.max > MAX_CACHE_ENTRIES) {
      throw new ExtensionValidationError(`${field}.max 必须是 1-${MAX_CACHE_ENTRIES} 之间的整数`);
    }
    result.max = value.max;
  }
  if (value.varyHeaders !== undefined) {
    if (!Array.isArray(value.varyHeaders) || value.varyHeaders.length > MAX_VARY_HEADERS) {
      throw new ExtensionValidationError(`${field}.varyHeaders 必须是最多 ${MAX_VARY_HEADERS} 项的字符串数组`);
    }
    const headers: string[] = [];
    for (const item of value.varyHeaders) {
      if (typeof item !== 'string' || !/^[A-Za-z0-9-]+$/.test(item) || item.length > MAX_HEADER_NAME_LENGTH) {
        throw new ExtensionValidationError(`${field}.varyHeaders 包含非法请求头名`);
      }
      headers.push(item.toLowerCase());
    }
    result.varyHeaders = headers;
  }
  if (value.skipWhen !== undefined && allowSkipWhen) {
    if (typeof value.skipWhen !== 'function') {
      throw new ExtensionValidationError(`${field}.skipWhen 必须是函数`);
    }
    result.skipWhen = value.skipWhen as (data: any) => boolean;
  }

  return result;
};

/** 计算有效限流配置：运行时覆盖 > 模块 defaults > 默认 600 次/分钟；null 表示关闭 */
export const resolveRateLimit = (
  moduleRateLimit: Partial<ExtensionRateLimitConfig> | null | undefined,
  entryRateLimit: Partial<ExtensionRateLimitConfig> | null | undefined
): ExtensionRateLimitConfig | null => {
  if (entryRateLimit === null) {
    return null;
  }
  if (moduleRateLimit === null && entryRateLimit === undefined) {
    return null;
  }

  const base = moduleRateLimit ?? DEFAULT_RATE_LIMIT;
  const merged = { ...base, ...(entryRateLimit ?? {}) };
  if (!isPositiveInt(merged.maxRequests) || !isPositiveInt(merged.windowMs)) {
    throw new ExtensionValidationError('限流配置必须同时包含有效的 maxRequests 与 windowMs');
  }
  return { maxRequests: merged.maxRequests, windowMs: merged.windowMs };
};

/** 计算有效缓存配置：运行时覆盖 > 模块 defaults；默认关闭 */
export const resolveCache = (
  moduleCache: Partial<ExtensionCacheConfig> | null | undefined,
  entryCache: Partial<ExtensionCacheConfig> | null | undefined
): ExtensionEffectiveConfig['cache'] => {
  if (entryCache === null) {
    return null;
  }
  if (moduleCache === null && entryCache === undefined) {
    return null;
  }
  if (moduleCache === undefined && entryCache === undefined) {
    return null;
  }

  const merged: Partial<ExtensionCacheConfig> = {
    ...(moduleCache ?? {}),
    ...(entryCache ?? {}),
  };
  if (!isPositiveInt(merged.ttlSeconds)) {
    throw new ExtensionValidationError('缓存配置必须包含有效的 ttlSeconds（启用缓存时）');
  }
  if (merged.max !== undefined && !isPositiveInt(merged.max)) {
    throw new ExtensionValidationError('缓存 max 必须是正整数');
  }

  return {
    ttlSeconds: merged.ttlSeconds,
    max: merged.max ?? DEFAULT_CACHE_MAX,
    varyHeaders: merged.varyHeaders ?? [],
    ...(typeof merged.skipWhen === 'function' ? { skipWhen: merged.skipWhen } : {}),
  };
};

/** 合并模块 defaults 与运行时覆盖，得到最终有效配置并校验 */
export const resolveEffectiveConfig = (
  id: string,
  defaults: ExtensionDefaults | undefined,
  entry: ExtensionConfigEntry | undefined
): ExtensionEffectiveConfig => {
  const basePath = entry?.basePath !== undefined
    ? normalizeBasePath(entry.basePath, `extensions.${id}.basePath`)
    : normalizeDefaultBasePath(id, defaults?.basePath);

  const rateLimit = resolveRateLimit(defaults?.rateLimit, entry?.rateLimit);
  const cache = resolveCache(defaults?.cache, entry?.cache);

  return { basePath, rateLimit, cache };
};

/** 解析模块 defaults（严格模式：不合法直接使模块加载失败） */
export const parseModuleDefaults = (value: unknown, id: string): ExtensionDefaults => {
  if (value === undefined) {
    return {};
  }
  if (!isPlainObject(value)) {
    throw new ExtensionValidationError(`${id}.defaults 必须是对象`);
  }

  const defaults: ExtensionDefaults = {};
  if (value.basePath !== undefined) {
    defaults.basePath = normalizeBasePath(value.basePath, `${id}.defaults.basePath`);
  }
  try {
    const rateLimit = parseRateLimitInput(value.rateLimit, `${id}.defaults.rateLimit`);
    if (rateLimit !== undefined) {
      defaults.rateLimit = rateLimit;
    }
  } catch (error) {
    throw new ExtensionValidationError((error as Error).message);
  }
  try {
    const cache = parseCacheInput(value.cache, `${id}.defaults.cache`, true);
    if (cache !== undefined) {
      defaults.cache = cache;
    }
  } catch (error) {
    throw new ExtensionValidationError((error as Error).message);
  }

  return defaults;
};

/** 校验扩展模块导出结构 */
export const validateExtensionModule = (value: unknown, id: string): ExtensionModule => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ExtensionValidationError('扩展入口必须 default export 一个对象');
  }
  const mod = value as Record<string, unknown>;
  if (mod.apiVersion !== EXTENSION_API_VERSION) {
    throw new ExtensionValidationError(
      `不支持的 apiVersion：${String(mod.apiVersion)}（当前仅支持 ${EXTENSION_API_VERSION}）`
    );
  }
  if (typeof mod.create !== 'function') {
    throw new ExtensionValidationError('扩展入口必须提供 create(ctx) 函数');
  }
  if (mod.dispose !== undefined && typeof mod.dispose !== 'function') {
    throw new ExtensionValidationError('扩展的 dispose 必须是函数');
  }
  if (mod.name !== undefined && typeof mod.name !== 'string') {
    throw new ExtensionValidationError('扩展的 name 必须是字符串');
  }
  if (mod.description !== undefined && typeof mod.description !== 'string') {
    throw new ExtensionValidationError('扩展的 description 必须是字符串');
  }
  if (mod.version !== undefined && typeof mod.version !== 'string') {
    throw new ExtensionValidationError('扩展的 version 必须是字符串');
  }

  parseModuleDefaults(mod.defaults, id);
  return mod as unknown as ExtensionModule;
};

/** 校验 create(ctx) 的返回值 */
export const validateExtensionHandler = (value: unknown): ExtensionHandler => {
  if (!value || typeof value !== 'object' || typeof (value as { fetch?: unknown }).fetch !== 'function') {
    throw new ExtensionValidationError('create(ctx) 必须返回包含 fetch(request, context) 方法的对象');
  }
  return value as ExtensionHandler;
};

/** 解析运行时配置文件里的单个扩展覆盖项（宽松模式：单字段非法只跳过该字段） */
export const normalizeConfigEntry = (
  raw: unknown,
  id: string,
  warn: (message: string) => void
): ExtensionConfigEntry => {
  if (!isPlainObject(raw)) {
    warn(`扩展配置 ${id} 必须是对象，已忽略`);
    return {};
  }

  const entry: ExtensionConfigEntry = {};
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled === 'boolean') {
      entry.enabled = raw.enabled;
    } else {
      warn(`扩展配置 ${id}.enabled 必须是布尔值，已忽略`);
    }
  }
  if (raw.basePath !== undefined) {
    try {
      const basePath = normalizeBasePath(raw.basePath, `extensions.${id}.basePath`);
      assertBasePathNotReserved(basePath, `extensions.${id}.basePath`);
      entry.basePath = basePath;
    } catch (error) {
      warn(`扩展配置 ${id}.basePath 非法（${(error as Error).message}），已忽略`);
    }
  }
  if (raw.rateLimit !== undefined) {
    try {
      const parsed = parseRateLimitInput(raw.rateLimit, `extensions.${id}.rateLimit`);
      if (parsed !== undefined) {
        entry.rateLimit = parsed;
      }
    } catch (error) {
      warn(`扩展配置 ${id}.rateLimit 非法（${(error as Error).message}），已忽略`);
    }
  }
  if (raw.cache !== undefined) {
    try {
      const parsed = parseCacheInput(raw.cache, `extensions.${id}.cache`, false);
      if (parsed !== undefined) {
        entry.cache = parsed;
      }
    } catch (error) {
      warn(`扩展配置 ${id}.cache 非法（${(error as Error).message}），已忽略`);
    }
  }

  return entry;
};
