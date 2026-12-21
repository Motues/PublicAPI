import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  ConfigValidationError,
  loadEmojiData,
  loadServices,
  loadSiteConfig,
  getMetingCookieStatus,
  saveEmojiData,
  saveMetingSettings,
  saveServices,
  saveSiteConfig,
} from '../../utils/dataLoader.js';
import {
  canUseSetupPage,
  clearSessionCookie,
  createSessionToken,
  getLoginLockStatus,
  getPasswordSource,
  getSessionTtlMinutes,
  isAuthenticated,
  isPasswordFromEnv,
  recordLoginFailure,
  requireAdminAuth,
  requireSameOrigin,
  resetLoginFailures,
  rotateSessionSecret,
  saveAdminPassword,
  setSessionCookie,
  verifyAdminPassword,
  verifySetupToken,
} from '../../utils/adminAuth.js';
import { getAnalytics, getStats } from '../../utils/middleware/counter.js';
import { clearResponseCache } from '../../utils/middleware/lruCache.js';
import { createRateLimitMiddleware } from '../../utils/middleware/rateLimiter.js';
import { clearMusicInfoCache } from '../../controllers/musicController.js';
import { getSystemInfo } from '../../utils/systemInfo.js';
import { logger } from '../../utils/logger.js';
import { extensionManager } from '../../extensions/manager.js';
import { ExtensionValidationError } from '../../extensions/types.js';
import { getRequestLocale } from '../../i18n/http.js';
import type { Translator } from '../../i18n/types.js';

/**
 * 管理后台接口，挂载于 /admin/api
 *
 * 所有写操作都经过 requireSameOrigin（同源校验 + X-Admin-Request 请求头），
 * 除登录/初始化外的接口都需要有效会话。
 */
const adminApi = new Hono();

const makeBodyLimit = (maxSize: number) => bodyLimit({
  maxSize,
  onError: (c) => c.json({
    error: getRequestLocale(c).t('api.bodyTooLarge', { size: Math.floor(maxSize / 1024 / 1024) }),
  }, 413),
});

const defaultBodyLimit = makeBodyLimit(1 * 1024 * 1024);
const emojiBodyLimit = makeBodyLimit(12 * 1024 * 1024);

// 登录/初始化做全局限流（不按 IP），避免伪造 XFF 后无限尝试，也防止 scrypt 打满线程池
const loginRateLimit = createRateLimitMiddleware({
  maxRequests: 30,
  windowMs: 60 * 1000,
  scope: 'admin-login',
  keyGenerator: () => 'global',
});
const setupRateLimit = createRateLimitMiddleware({
  maxRequests: 10,
  windowMs: 60 * 1000,
  scope: 'admin-setup',
  keyGenerator: () => 'global',
});

// 后台接口一律限制请求体，避免未授权请求用超大 JSON 打满内存；
// 表情配置允许 12MB（5000 个表情 × 单项 2KB 的理论上限）。
adminApi.use('*', async (c, next) => {
  const limit = c.req.path.endsWith('/config/emoji') ? emojiBodyLimit : defaultBodyLimit;
  return limit(c, next);
});

adminApi.use('*', requireSameOrigin);

// 管理接口一律不缓存
adminApi.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

/** 安全地读取 JSON 请求体 */
const readJsonBody = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    const body = await c.req.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // 空 body 或非法 JSON 均视为空对象，由具体字段校验给出提示
  }
  return {};
};

/** 统一的配置写入响应处理 */
const writeConfig = (c: Context, action: () => unknown) => {
  try {
    return c.json({ ok: true, data: action() });
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      return c.json({ error: error.message }, 400);
    }

    logger.error('Failed to save config from admin panel:', error, 'Admin');
    return c.json({ error: getRequestLocale(c).t('api.configSaveFailed') }, 500);
  }
};

const getPasswordLengthError = (
  password: string,
  fieldKey: 'passwordField' | 'newPasswordField',
  tr: Translator
): string | null => {
  const field = tr(`api.${fieldKey}`);
  if (password.length < 8) {
    return tr('api.passwordTooShort', { field });
  }
  if (password.length > 128) {
    return tr('api.passwordTooLong', { field });
  }
  return null;
};

// ---------------------------------------------------------------------------
// 会话
// ---------------------------------------------------------------------------

/** 查询会话与初始化状态 */
adminApi.get('/session', (c) => {
  const passwordSource = getPasswordSource();
  const authenticated = isAuthenticated(c);

  return c.json({
    authenticated,
    passwordSource,
    passwordFromEnv: isPasswordFromEnv(),
    needsSetup: passwordSource === 'unset',
    canSetup: passwordSource === 'unset' ? canUseSetupPage(c) : false,
    sessionTtlMinutes: getSessionTtlMinutes(),
    lock: getLoginLockStatus(c),
  });
});

/** 首次初始化管理员密码（仅在完全未配置密码时可用） */
adminApi.post('/setup', setupRateLimit, async (c) => {
  const tr = getRequestLocale(c).t;
  if (getPasswordSource() !== 'unset') {
    return c.json({ error: tr('api.passwordAlreadyConfigured') }, 409);
  }

  if (!canUseSetupPage(c)) {
    return c.json({
      error: tr('api.setupRestricted'),
    }, 403);
  }

  const body = await readJsonBody(c);
  const setupToken = typeof body.setupToken === 'string'
    ? body.setupToken
    : c.req.header('x-admin-setup-token') ?? '';

  if (!verifySetupToken(setupToken)) {
    logger.warn('Rejected admin setup with invalid token', 'Admin');
    return c.json({
      error: tr('api.invalidSetupToken'),
    }, 403);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  const lengthError = getPasswordLengthError(password, 'passwordField', tr);
  if (lengthError) {
    return c.json({ error: lengthError }, 400);
  }
  if (password !== confirmPassword) {
    return c.json({ error: tr('api.passwordMismatch') }, 400);
  }

  try {
    saveAdminPassword(password);
  } catch (error) {
    logger.error('Failed to persist admin password:', error, 'Admin');
    return c.json({ error: tr('api.passwordSaveFailed') }, 500);
  }

  const { token, expiresAt } = createSessionToken();
  setSessionCookie(c, token, expiresAt);
  logger.info('Admin password initialized via setup page', 'Admin');

  return c.json({ ok: true, authenticated: true, expiresAt });
});

/** 登录 */
adminApi.post('/login', loginRateLimit, async (c) => {
  const tr = getRequestLocale(c).t;
  const passwordSource = getPasswordSource();
  if (passwordSource === 'unset') {
    return c.json({
      error: tr('api.passwordNotConfigured'),
      needsSetup: true,
      canSetup: canUseSetupPage(c),
    }, 409);
  }

  const lock = getLoginLockStatus(c);
  if (lock.locked) {
    c.header('Retry-After', String(lock.retryAfterSeconds));
    return c.json({
      error: tr('api.loginLocked', { seconds: lock.retryAfterSeconds }),
      retryAfter: lock.retryAfterSeconds,
    }, 429);
  }

  const body = await readJsonBody(c);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!(await verifyAdminPassword(password))) {
    const after = recordLoginFailure(c);
    logger.warn('Failed admin login attempt', 'Admin');
    return c.json({
      error: after.locked ? tr('api.loginLockedPermanent') : tr('api.wrongPassword'),
      remainingAttempts: after.remainingAttempts,
      locked: after.locked,
      retryAfter: after.retryAfterSeconds,
    }, after.locked ? 429 : 401);
  }

  resetLoginFailures(c);
  const { token, expiresAt } = createSessionToken();
  setSessionCookie(c, token, expiresAt);
  logger.info('Admin logged in', 'Admin');

  return c.json({ ok: true, authenticated: true, expiresAt });
});

/** 退出登录；已登录时轮换会话密钥，使其他设备上的会话一并失效 */
adminApi.post('/logout', (c) => {
  const wasAuthenticated = isAuthenticated(c);
  clearSessionCookie(c);

  if (wasAuthenticated) {
    try {
      if (!rotateSessionSecret()) {
        logger.info('Session secret is fixed by ADMIN_SESSION_SECRET; other sessions cannot be revoked', 'Admin');
      }
    } catch (error) {
      logger.error('Failed to rotate session secret on logout:', error, 'Admin');
    }
  }

  return c.json({ ok: true, authenticated: false });
});

/** 修改密码（密码由环境变量控制时不可用） */
adminApi.post('/password', requireAdminAuth, async (c) => {
  const tr = getRequestLocale(c).t;
  if (isPasswordFromEnv()) {
    return c.json({
      error: tr('api.passwordEnvControlled'),
    }, 400);
  }

  const body = await readJsonBody(c);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (!(await verifyAdminPassword(currentPassword))) {
    return c.json({ error: tr('api.currentPasswordIncorrect') }, 400);
  }

  const lengthError = getPasswordLengthError(newPassword, 'newPasswordField', tr);
  if (lengthError) {
    return c.json({ error: lengthError }, 400);
  }
  if (newPassword !== confirmPassword) {
    return c.json({ error: tr('api.newPasswordMismatch') }, 400);
  }
  if (await verifyAdminPassword(newPassword)) {
    return c.json({ error: tr('api.samePassword') }, 400);
  }

  try {
    saveAdminPassword(newPassword);
    rotateSessionSecret();
  } catch (error) {
    logger.error('Failed to update admin password:', error, 'Admin');
    return c.json({ error: tr('api.passwordSaveFailed') }, 500);
  }

  const { token, expiresAt } = createSessionToken();
  setSessionCookie(c, token, expiresAt);

  return c.json({ ok: true, expiresAt });
});

// ---------------------------------------------------------------------------
// 配置读写
// ---------------------------------------------------------------------------

/** 读取全部可管理配置 */
adminApi.get('/config', requireAdminAuth, (c) => {
  return c.json({
    site: loadSiteConfig(),
    services: loadServices(),
    meting: getMetingCookieStatus(),
    emoji: loadEmojiData(),
  });
});

/** 保存站点配置（含表情接口对外地址，改动后清理表情接口缓存） */
adminApi.put('/config/site', requireAdminAuth, async (c) => {
  const body = await readJsonBody(c);
  return writeConfig(c, () => {
    const saved = saveSiteConfig({
      siteName: body.siteName,
      description: body.description,
      footer: body.footer,
      emojiBaseUrl: body.emojiBaseUrl,
    });

    // 表情接口对外地址决定返回的图片绝对地址，变更后需要让已缓存的响应失效
    if (body.emojiBaseUrl !== undefined) {
      const clearedResponses = clearResponseCache();
      logger.info(`Emoji base URL updated, cleared ${clearedResponses} responses`, 'Admin');
    }

    return saved;
  });
});

/** 保存服务目录 */
adminApi.put('/config/services', requireAdminAuth, async (c) => {
  const body = await readJsonBody(c);
  return writeConfig(c, () => saveServices(body.services));
});

/** 保存音乐接口设置（保存后清理音乐相关缓存） */
adminApi.put('/config/meting', requireAdminAuth, async (c) => {
  const body = await readJsonBody(c);
  return writeConfig(c, () => {
    const clearCookie = body.clear === true;
    const submittedCookie = typeof body.cookie === 'string' ? body.cookie : undefined;
    // 空字符串表示“保持原值”，显式 clear 才会清空；避免用掩码值覆盖真实 Cookie
    const cookie = clearCookie
      ? ''
      : (submittedCookie && submittedCookie.trim() !== '' ? submittedCookie : undefined);

    const saved = saveMetingSettings({ cookie });
    const clearedResponses = clearResponseCache();
    const clearedSongs = clearMusicInfoCache();
    logger.info(`Meting config updated, cleared ${clearedResponses} responses / ${clearedSongs} song details`, 'Admin');
    return getMetingCookieStatus(saved);
  });
});

/** 保存表情数据（OwO 格式，保存后清理表情接口缓存） */
adminApi.put('/config/emoji', requireAdminAuth, async (c) => {
  const body = await readJsonBody(c);
  return writeConfig(c, () => {
    const saved = saveEmojiData(body.emoji);
    const clearedResponses = clearResponseCache();
    logger.info(`Emoji config updated, cleared ${clearedResponses} responses`, 'Admin');
    return saved;
  });
});

// ---------------------------------------------------------------------------
// 运行状态
// ---------------------------------------------------------------------------

/** 运行状态与请求统计 */
adminApi.get('/status', requireAdminAuth, async (c) => {
  const stats = await getStats();
  const system = getSystemInfo();

  return c.json({
    stats,
    passwordSource: getPasswordSource(),
    site: loadSiteConfig().siteName,
    system: {
      osName: system.osName,
      platform: system.platform,
      arch: system.arch,
      hostname: system.hostname,
      nodeVersion: system.nodeVersion,
      cpus: system.cpus,
      totalMemory: system.totalMemory,
      freeMemory: system.freeMemory,
      isDocker: system.isDocker,
    },
    processUptimeSeconds: Math.floor(process.uptime()),
  });
});

/** 调用分析（按日趋势、端点分布、实时 QPS） */
adminApi.get('/analytics', requireAdminAuth, (c) => {
  const requested = Number(c.req.query('days'));
  const days = [7, 30, 90].includes(requested) ? requested : 30;

  return c.json(getAnalytics(days));
});

/** 手动清理接口缓存 */
adminApi.post('/cache/clear', requireAdminAuth, (c) => {
  const clearedResponses = clearResponseCache();
  const clearedSongs = clearMusicInfoCache();

  return c.json({ ok: true, clearedResponses, clearedSongs });
});

// ---------------------------------------------------------------------------
// API 扩展（只读状态 + 手动重载兜底）
// ---------------------------------------------------------------------------

/** 查询扩展加载状态（内置接口 + 外部扩展） */
adminApi.get('/extensions', requireAdminAuth, (c) => {
  return c.json(extensionManager.getStatus());
});

/** 手动重载外部扩展；不传 id 时重载全部外部扩展 */
adminApi.post('/extensions/reload', requireAdminAuth, async (c) => {
  const tr = getRequestLocale(c).t;
  const body = await readJsonBody(c);
  const rawId = typeof body.id === 'string' ? body.id.trim() : '';
  const id = rawId === '' ? undefined : rawId;
  const status = extensionManager.getStatus();

  if (!status.enabled) {
    return c.json({ error: tr('api.extensionsDisabled') }, 400);
  }

  if (id !== undefined) {
    const record = status.extensions.find((item) => item.id === id);
    if (!record) {
      return c.json({ error: tr('api.extensionNotFound', { id }) }, 404);
    }
    if (record.kind === 'builtin') {
      return c.json({ error: tr('api.builtinNotReloadable') }, 400);
    }
  }

  try {
    const result = await extensionManager.reload(id);
    logger.info(
      `Manual extension reload${id ? ` (${id})` : ''}: ${result.reloaded.length} reloaded, ${result.failed.length} failed`,
      'Admin'
    );
    return c.json({ ok: result.failed.length === 0, ...result });
  } catch (error) {
    if (error instanceof ExtensionValidationError) {
      return c.json({ error: error.message }, 400);
    }
    logger.error('Failed to reload extensions:', error, 'Admin');
    return c.json({ error: tr('api.extensionReloadFailed') }, 500);
  }
});

export default adminApi;
