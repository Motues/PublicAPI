import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, watch, type Dirent, type FSWatcher } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Hono } from 'hono';
import { config } from '../utils/config.js';
import { CONFIG_DIR, DATA_DIR, EXTENSIONS_DIR } from '../utils/paths.js';
import { logger } from '../utils/logger.js';
import { clearResponseCache } from '../utils/middleware/lruCache.js';
import { getBuiltinExtensions, type BuiltinExtensionDefinition } from './builtins.js';
import {
  EXTENSION_CONFIG_FILE,
  ensureExtensionConfigFile,
  getExtensionConfigPath,
  readExtensionConfig,
} from './config.js';
import {
  buildExtensionApp,
  createExtensionLogger,
  type ExtensionDispatcher,
} from './runtime.js';
import {
  EXTENSION_API_VERSION,
  ExtensionValidationError,
  type ExtensionConfigEntry,
  type ExtensionConfigMap,
  type ExtensionContext,
  type ExtensionEffectiveConfig,
  type ExtensionHandler,
  type ExtensionKind,
  type ExtensionModule,
  type ExtensionReloadResult,
  type ExtensionStatus,
  type ExtensionStatusEntry,
  type ExtensionStatusValue,
} from './types.js';
import {
  assertBasePathNotReserved,
  isValidExtensionId,
  isReservedExtensionId,
  parseModuleDefaults,
  resolveEffectiveConfig,
  validateExtensionHandler,
  validateExtensionModule,
} from './validation.js';

export interface ExtensionManagerOptions {
  /** 是否启用外部扩展扫描与监听；默认读取 EXTENSIONS=open */
  enabled?: boolean;
  /** 外部扩展根目录；默认 EXTENSIONS_DIR / DATA_DIR/extensions */
  extensionsDir?: string;
  /** 运行时配置目录；默认 CONFIG_DIR */
  configDir?: string;
  /** 是否监听文件变化（测试可关闭） */
  watch?: boolean;
  /** 文件变化防抖时间（毫秒） */
  debounceMs?: number;
  /** 是否注册内置 music/avatar/emoji 扩展（测试可关闭） */
  registerBuiltins?: boolean;
  /** 传给扩展 ctx.dataDir 的数据目录 */
  dataDir?: string;
}

interface ResolvedOptions {
  enabled: boolean;
  extensionsDir: string;
  configDir: string;
  configPath: string;
  watch: boolean;
  debounceMs: number;
  registerBuiltins: boolean;
  dataDir: string;
}

interface ActiveEntry {
  id: string;
  kind: ExtensionKind;
  name: string;
  description: string;
  version?: string;
  basePath: string;
  config: ExtensionEffectiveConfig;
  module: ExtensionModule;
  handler: ExtensionHandler;
  app: Hono;
  source: string;
  loadedAt: number;
  refs: number;
  retired: boolean;
  disposed: boolean;
}

interface BuiltinMeta {
  name: string;
  description: string;
  version?: string;
  config: ExtensionEffectiveConfig;
}

interface ExternalRecord {
  id: string;
  dirPath: string;
  entryPath: string;
  enabled: boolean;
  status: ExtensionStatusValue;
  basePath: string;
  name: string;
  description: string;
  version?: string;
  rateLimit: ExtensionEffectiveConfig['rateLimit'];
  cache: ExtensionEffectiveConfig['cache'];
  source: string;
  entry?: ActiveEntry;
  loadedAt?: number;
  lastAttemptAt?: number;
  lastReloadAt?: number;
  lastError?: string;
  successKey?: string;
  lastAttemptKey?: string;
}

interface DirInfo {
  dirPath: string;
  entryPath: string;
}

const MAX_ERROR_LENGTH = 500;
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 300;
const MAX_VERSION_LENGTH = 64;

const describeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH)}…` : message;
};

const trimText = (value: unknown, fallback: string, maxLength: number): string => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed === '' ? fallback : trimmed.slice(0, maxLength);
};

const isoOrUndefined = (value: number | undefined): string | undefined =>
  value === undefined ? undefined : new Date(value).toISOString();

const serializeCache = (cache: ExtensionEffectiveConfig['cache']): { ttlSeconds: number; max: number; varyHeaders: string[] } | null =>
  cache
    ? { ttlSeconds: cache.ttlSeconds, max: cache.max, varyHeaders: [...cache.varyHeaders] }
    : null;

const pathsOverlap = (a: string, b: string): boolean =>
  a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/**
 * API 扩展管理器。
 *
 * 负责：
 * - 注册内置扩展（music / avatar / emoji）
 * - 扫描 EXTENSIONS_DIR，动态加载外部扩展模块
 * - 通过 fs.watch + 防抖实现代码与配置的热重载，失败时保留旧版本
 * - 维护扩展状态，供管理后台查询与手动重载
 * - 在扩展替换/停止时按请求引用计数安全调用 dispose()
 */
export class ExtensionManager implements ExtensionDispatcher {
  private readonly options: ResolvedOptions;
  private readonly builtinDefs = new Map<string, BuiltinExtensionDefinition>();
  private readonly builtinMeta = new Map<string, BuiltinMeta>();
  private readonly active = new Map<string, ActiveEntry>();
  private readonly external = new Map<string, ExternalRecord>();
  private readonly warnedReservedIds = new Set<string>();

  private configs: ExtensionConfigMap = Object.create(null) as ExtensionConfigMap;
  private started = false;
  private importSeq = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private disposals = new Set<Promise<void>>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private rootWatcher?: FSWatcher;
  private configWatcher?: FSWatcher;
  private readonly dirWatchers = new Map<string, FSWatcher>();

  constructor(options: ExtensionManagerOptions = {}) {
    const configDir = options.configDir ?? CONFIG_DIR;
    this.options = {
      enabled: options.enabled ?? config.extensionsOpen,
      extensionsDir: options.extensionsDir ?? EXTENSIONS_DIR,
      configDir,
      configPath: getExtensionConfigPath(configDir),
      watch: options.watch ?? true,
      debounceMs: options.debounceMs ?? 250,
      registerBuiltins: options.registerBuiltins ?? true,
      dataDir: options.dataDir ?? DATA_DIR,
    };

    if (this.options.registerBuiltins) {
      this.registerBuiltins();
    }
  }

  // -------------------------------------------------------------------------
  // 生命周期
  // -------------------------------------------------------------------------

  /** 启动外部扩展扫描、首次加载与文件监听（不阻塞失败） */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    if (!this.options.enabled) {
      logger.debug('External extensions disabled (set EXTENSIONS=open to enable)', 'Extensions');
      return;
    }

    try {
      mkdirSync(this.options.extensionsDir, { recursive: true, mode: 0o700 });
    } catch (error) {
      logger.warn(`Failed to create extensions directory ${this.options.extensionsDir}: ${describeError(error)}`, 'Extensions');
    }

    ensureExtensionConfigFile(this.options.configPath);
    const initialRead = readExtensionConfig(this.options.configPath);
    this.configs = initialRead.ok ? initialRead.configs : (Object.create(null) as ExtensionConfigMap);

    await this.syncNow();

    if (this.options.watch) {
      this.startWatchers();
    }

    const loaded = Array.from(this.external.values()).filter((record) => record.status === 'loaded').length;
    if (loaded > 0) {
      logger.info(`Loaded ${loaded} external API extension(s) from ${this.options.extensionsDir}`, 'Extensions');
    }
  }

  /** 停止监听并清理资源（优雅退出/测试收尾） */
  async stop(): Promise<void> {
    this.started = false;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.closeWatchers();

    await this.chain.catch(() => undefined);

    for (const entry of Array.from(this.active.values())) {
      entry.retired = true;
      await this.disposeEntry(entry);
    }
    this.active.clear();
    this.external.clear();

    await Promise.all(Array.from(this.disposals));
  }

  // -------------------------------------------------------------------------
  // 查询与手动重载
  // -------------------------------------------------------------------------

  /** 按请求路径查找命中 basePath 的已启用扩展 */
  match(path: string): ActiveEntry | undefined {
    for (const entry of this.active.values()) {
      if (path === entry.basePath || path.startsWith(`${entry.basePath}/`)) {
        return entry;
      }
    }
    return undefined;
  }

  /** 执行一次同步（配置/目录/入口文件变化检测），供监听器、启动与手动重载共用 */
  syncNow(options: { forceAll?: boolean; forceIds?: string[] } = {}): Promise<ExtensionReloadResult> {
    if (!this.options.enabled) {
      return Promise.resolve({ reloaded: [], failed: [] });
    }
    return this.enqueue(() => this.doSync(options));
  }

  /**
   * 手动重载扩展。
   * 不传 id 时强制重新扫描目录并重载全部外部扩展；传 id 时只强制重载指定外部扩展。
   */
  async reload(id?: string): Promise<ExtensionReloadResult> {
    if (!this.options.enabled) {
      throw new ExtensionValidationError('API 扩展机制未启用（请设置 EXTENSIONS=open）');
    }
    if (id !== undefined) {
      if (!isValidExtensionId(id)) {
        throw new ExtensionValidationError('扩展 id 不合法');
      }
      if (isReservedExtensionId(id)) {
        throw new ExtensionValidationError('内置扩展不支持热重载');
      }
      return this.enqueue(() => this.doSync({ forceIds: [id] }));
    }
    return this.enqueue(() => this.doSync({ forceAll: true }));
  }

  /** 当前扩展状态快照（用于管理后台） */
  getStatus(): ExtensionStatus {
    const extensions: ExtensionStatusEntry[] = [];

    for (const def of this.builtinDefs.values()) {
      const active = this.active.get(def.id);
      if (active) {
        extensions.push(this.activeToStatus(active, {
          loadedAt: isoOrUndefined(active.loadedAt),
          source: 'builtin',
        }));
      } else {
        const meta = this.builtinMeta.get(def.id);
        extensions.push({
          id: def.id,
          kind: 'builtin',
          name: meta?.name ?? def.id,
          description: meta?.description ?? '',
          ...(meta?.version ? { version: meta.version } : {}),
          enabled: false,
          status: 'disabled',
          basePath: meta?.config.basePath ?? `/${def.id}`,
          rateLimit: meta?.config.rateLimit ? { ...meta.config.rateLimit } : null,
          cache: serializeCache(meta?.config.cache ?? null),
          source: 'builtin',
        });
      }
    }

    for (const id of Array.from(this.external.keys()).sort()) {
      const record = this.external.get(id)!;
      if (record.status === 'loaded' && record.entry) {
        extensions.push(this.activeToStatus(record.entry, {
          loadedAt: isoOrUndefined(record.loadedAt ?? record.entry.loadedAt),
          lastAttemptAt: isoOrUndefined(record.lastAttemptAt),
          lastReloadAt: isoOrUndefined(record.lastReloadAt),
          error: record.lastError,
          source: record.source,
        }));
      } else {
        extensions.push({
          id: record.id,
          kind: 'external',
          name: record.name,
          description: record.description,
          ...(record.version ? { version: record.version } : {}),
          enabled: record.enabled,
          status: record.status,
          basePath: record.basePath,
          rateLimit: record.rateLimit ? { ...record.rateLimit } : null,
          cache: serializeCache(record.cache),
          lastAttemptAt: isoOrUndefined(record.lastAttemptAt),
          error: record.lastError,
          source: record.source,
        });
      }
    }

    return {
      enabled: this.options.enabled,
      extensionsDir: this.options.extensionsDir,
      configPath: this.options.configPath,
      extensions,
    };
  }

  // -------------------------------------------------------------------------
  // 内置扩展
  // -------------------------------------------------------------------------

  private registerBuiltins(): void {
    for (const def of getBuiltinExtensions()) {
      this.builtinDefs.set(def.id, def);
      try {
        const module = validateExtensionModule(def.module, def.id);
        const meta = this.buildBuiltinMeta(def.id, module);
        this.builtinMeta.set(def.id, meta);

        if (!def.enabled) continue;

        const context = this.buildContext(def.id, meta.config);
        const handler = validateExtensionHandler(module.create(context));
        const entry = this.createActiveEntry({
          id: def.id,
          kind: 'builtin',
          module,
          handler,
          config: meta.config,
          source: 'builtin',
        });
        this.active.set(def.id, entry);
      } catch (error) {
        logger.error(`Failed to register builtin extension ${def.id}: ${describeError(error)}`, error, 'Extensions');
      }
    }
  }

  private buildBuiltinMeta(id: string, module: ExtensionModule): BuiltinMeta {
    const defaults = parseModuleDefaults(module.defaults, id);
    const config = resolveEffectiveConfig(id, defaults, undefined);
    return {
      name: trimText(module.name, id, MAX_NAME_LENGTH),
      description: trimText(module.description, '', MAX_DESCRIPTION_LENGTH),
      ...(typeof module.version === 'string' && module.version.trim() !== ''
        ? { version: module.version.trim().slice(0, MAX_VERSION_LENGTH) }
        : {}),
      config,
    };
  }

  // -------------------------------------------------------------------------
  // 同步与热重载
  // -------------------------------------------------------------------------

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  private scheduleSync(): void {
    if (!this.started || !this.options.watch) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.enqueue(() => this.doSync({})).catch((error) => {
        logger.error(`Extension sync failed: ${describeError(error)}`, error, 'Extensions');
      });
    }, this.options.debounceMs);
    this.debounceTimer.unref?.();
  }

  private async doSync(options: { forceAll?: boolean; forceIds?: string[] }): Promise<ExtensionReloadResult> {
    const result: ExtensionReloadResult = { reloaded: [], failed: [] };
    if (!this.options.enabled) return result;

    const configRead = readExtensionConfig(this.options.configPath);
    if (configRead.ok) {
      this.configs = configRead.configs;
    }

    const dirs = this.scanExtensionDirs();

    // 处理已删除的目录
    for (const id of Array.from(this.external.keys())) {
      if (!dirs.has(id)) {
        await this.deactivateExternal(id, '扩展目录已删除');
        this.closeDirWatcher(id);
        this.external.delete(id);
      }
    }

    // 按 id 排序，保证同一批冲突时结果稳定
    const ids = Array.from(dirs.keys()).sort();
    for (const id of ids) {
      const info = dirs.get(id)!;
      this.ensureDirWatcher(id, info.dirPath);

      const configEntry = this.configs[id];
      const enabled = configEntry?.enabled !== false;
      const record = this.external.get(id);

      if (!enabled) {
        if (record?.entry) {
          await this.deactivateExternal(id, '配置已禁用');
        }
        this.external.set(id, this.makeDisabledRecord(id, info, record, configEntry));
        continue;
      }

      const force = Boolean(options.forceAll || options.forceIds?.includes(id));
      const entryFile = this.readEntryFile(info.entryPath);
      const attemptKey = `${info.entryPath}|${entryFile.ok ? entryFile.hash : 'missing'}|${JSON.stringify(configEntry ?? {})}`;

      if (!force && record) {
        if (record.status === 'loaded' && record.entry && record.successKey === attemptKey) {
          continue;
        }
        if (record.lastAttemptKey === attemptKey) {
          continue;
        }
      }

      if (!entryFile.ok) {
        this.recordFailure(id, info, record, entryFile.error, attemptKey, configEntry, result);
        continue;
      }

      await this.tryLoadExternal(id, info, record, configEntry, attemptKey, result);
    }

    return result;
  }

  /** 扫描扩展目录：只接受普通目录，跳过符号链接和保留/非法 id */
  private scanExtensionDirs(): Map<string, DirInfo> {
    const result = new Map<string, DirInfo>();
    let entries: Dirent[];
    try {
      entries = readdirSync(this.options.extensionsDir, { withFileTypes: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        logger.warn(`Failed to read extensions directory ${this.options.extensionsDir}: ${describeError(error)}`, 'Extensions');
      }
      return result;
    }

    for (const dirent of entries) {
      if (!dirent.isDirectory()) continue;
      const id = dirent.name;
      if (!isValidExtensionId(id)) {
        continue;
      }
      if (isReservedExtensionId(id)) {
        if (!this.warnedReservedIds.has(id)) {
          this.warnedReservedIds.add(id);
          logger.warn(`扩展目录 ${id} 与内置接口 id 冲突，已忽略`, 'Extensions');
        }
        continue;
      }
      const dirPath = join(this.options.extensionsDir, id);
      result.set(id, { dirPath, entryPath: this.resolveEntryPath(dirPath) });
    }

    return result;
  }

  /**
   * 解析扩展入口文件：优先 index.mjs，其次 index.js。
   * index.mjs 无论如何都被 Node 识别为 ESM；index.js 依赖最近的 package.json type=module
   *（默认 data/extensions 位于项目包内，满足该条件）。同时存在时以 index.mjs 为准。
   */
  private resolveEntryPath(dirPath: string): string {
    for (const name of ['index.mjs', 'index.js']) {
      const candidate = join(dirPath, name);
      try {
        const stat = lstatSync(candidate);
        if (stat.isFile() || stat.isSymbolicLink()) {
          return candidate;
        }
      } catch {
        // 文件不存在，继续尝试下一个候选名
      }
    }
    return join(dirPath, 'index.js');
  }

  private readEntryFile(entryPath: string): { ok: true; hash: string } | { ok: false; error: string } {
    try {
      const stat = lstatSync(entryPath);
      if (!stat.isFile()) {
        return { ok: false, error: 'index.js 必须是普通文件（不支持目录或符号链接）' };
      }
      const content = readFileSync(entryPath);
      return { ok: true, hash: createHash('sha1').update(content).digest('hex') };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return { ok: false, error: '缺少入口文件 index.mjs 或 index.js' };
      }
      return { ok: false, error: `无法读取入口文件：${describeError(error)}` };
    }
  }

  private async tryLoadExternal(
    id: string,
    info: DirInfo,
    record: ExternalRecord | undefined,
    configEntry: ExtensionConfigEntry | undefined,
    attemptKey: string,
    result: ExtensionReloadResult
  ): Promise<void> {
    const now = Date.now();
    const oldEntry = record?.entry;
    let module: ExtensionModule | undefined;

    try {
      const modUrl = pathToFileURL(info.entryPath);
      modUrl.searchParams.set('v', `${++this.importSeq}-${now}`);
      const imported = await import(modUrl.href) as { default?: unknown };
      if (!('default' in imported)) {
        throw new ExtensionValidationError('扩展入口必须 default export 一个对象');
      }

      module = validateExtensionModule(imported.default, id);
      const defaults = parseModuleDefaults(module.defaults, id);
      const effective = resolveEffectiveConfig(id, defaults, configEntry);
      assertBasePathNotReserved(effective.basePath, `extensions.${id}.basePath`);

      const conflict = this.findBasePathConflict(id, effective.basePath);
      if (conflict) {
        throw new ExtensionValidationError(`basePath ${effective.basePath} 与已启用的扩展 ${conflict} 冲突`);
      }

      const context = this.buildContext(id, effective);
      const handler = validateExtensionHandler(await module.create(context));

      // 替换旧版本前清空该扩展的响应缓存，避免新代码继续命中旧缓存
      if (oldEntry) {
        clearResponseCache(id);
      }

      const entry = this.createActiveEntry({
        id,
        kind: 'external',
        module,
        handler,
        config: effective,
        source: info.entryPath,
      });

      const loadedAt = record?.loadedAt ?? now;
      const nextRecord: ExternalRecord = {
        id,
        dirPath: info.dirPath,
        entryPath: info.entryPath,
        enabled: true,
        status: 'loaded',
        basePath: effective.basePath,
        name: trimText(module.name, id, MAX_NAME_LENGTH),
        description: trimText(module.description, '', MAX_DESCRIPTION_LENGTH),
        ...(typeof module.version === 'string' && module.version.trim() !== ''
          ? { version: module.version.trim().slice(0, MAX_VERSION_LENGTH) }
          : {}),
        rateLimit: effective.rateLimit,
        cache: effective.cache,
        source: info.entryPath,
        entry,
        loadedAt,
        lastAttemptAt: now,
        ...(oldEntry ? { lastReloadAt: now } : {}),
        successKey: attemptKey,
        lastAttemptKey: attemptKey,
      };

      this.external.set(id, nextRecord);
      this.active.set(id, entry);
      if (oldEntry) {
        this.retireEntry(oldEntry);
      }

      result.reloaded.push(id);
      logger.info(
        `${oldEntry ? 'Reloaded' : 'Loaded'} API extension ${id} at ${effective.basePath}`,
        'Extensions'
      );
    } catch (error) {
      if (module?.dispose) {
        try {
          await module.dispose();
        } catch (disposeError) {
          logger.warn(`Extension ${id} dispose failed after load error: ${describeError(disposeError)}`, 'Extensions');
        }
      }
      this.recordFailure(id, info, record, describeError(error), attemptKey, configEntry, result, error);
    }
  }

  private recordFailure(
    id: string,
    info: DirInfo,
    record: ExternalRecord | undefined,
    message: string,
    attemptKey: string,
    configEntry: ExtensionConfigEntry | undefined,
    result: ExtensionReloadResult,
    rawError?: unknown
  ): void {
    const now = Date.now();
    result.failed.push({ id, error: message });

    if (record?.entry) {
      // 保留旧版本继续服务，同时记录最近一次失败原因
      record.lastAttemptAt = now;
      record.lastAttemptKey = attemptKey;
      record.lastError = message;
      logger.error(
        `Failed to reload API extension ${id}, keeping previous version: ${message}`,
        rawError ?? undefined,
        'Extensions'
      );
      return;
    }

    const failedRecord: ExternalRecord = {
      id,
      dirPath: info.dirPath,
      entryPath: info.entryPath,
      enabled: true,
      status: 'failed',
      basePath: configEntry?.basePath ?? record?.basePath ?? `/${id}`,
      name: record?.name ?? id,
      description: record?.description ?? '',
      ...(record?.version ? { version: record.version } : {}),
      rateLimit: record?.rateLimit ?? null,
      cache: record?.cache ?? null,
      source: info.entryPath,
      lastAttemptAt: now,
      lastAttemptKey: attemptKey,
      lastError: message,
    };
    this.external.set(id, failedRecord);
    logger.error(`Failed to load API extension ${id}: ${message}`, rawError ?? undefined, 'Extensions');
  }

  private makeDisabledRecord(
    id: string,
    info: DirInfo,
    previous: ExternalRecord | undefined,
    configEntry?: ExtensionConfigEntry
  ): ExternalRecord {
    return {
      id,
      dirPath: info.dirPath,
      entryPath: info.entryPath,
      enabled: false,
      status: 'disabled',
      basePath: configEntry?.basePath ?? previous?.basePath ?? `/${id}`,
      name: previous?.name ?? id,
      description: previous?.description ?? '',
      ...(previous?.version ? { version: previous.version } : {}),
      rateLimit: previous?.rateLimit ?? null,
      cache: previous?.cache ?? null,
      source: info.entryPath,
    };
  }

  /** 卸载外部扩展（禁用/删除目录），清理缓存并等待在途请求结束后释放模块资源 */
  private async deactivateExternal(id: string, reason: string): Promise<void> {
    const record = this.external.get(id);
    const entry = record?.entry ?? this.active.get(id);
    if (entry) {
      this.active.delete(id);
      clearResponseCache(id);
      this.retireEntry(entry);
    } else {
      this.active.delete(id);
    }
    if (record) {
      record.entry = undefined;
      logger.info(`Unloaded API extension ${id}: ${reason}`, 'Extensions');
    }
  }

  private findBasePathConflict(id: string, basePath: string): string | undefined {
    for (const entry of this.active.values()) {
      if (entry.id === id) continue;
      if (pathsOverlap(entry.basePath, basePath)) {
        return entry.id;
      }
    }
    return undefined;
  }

  private buildContext(id: string, effective: ExtensionEffectiveConfig): ExtensionContext {
    return {
      apiVersion: EXTENSION_API_VERSION,
      extensionId: id,
      dataDir: this.options.dataDir,
      logger: createExtensionLogger(id),
      config: {
        basePath: effective.basePath,
        rateLimit: effective.rateLimit ? { ...effective.rateLimit } : null,
        cache: effective.cache
          ? {
              ttlSeconds: effective.cache.ttlSeconds,
              max: effective.cache.max,
              varyHeaders: [...effective.cache.varyHeaders],
            }
          : null,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 活跃条目的创建、追踪与释放
  // -------------------------------------------------------------------------

  private createActiveEntry(params: {
    id: string;
    kind: ExtensionKind;
    module: ExtensionModule;
    handler: ExtensionHandler;
    config: ExtensionEffectiveConfig;
    source: string;
  }): ActiveEntry {
    const meta = {
      name: trimText(params.module.name, params.id, MAX_NAME_LENGTH),
      description: trimText(params.module.description, '', MAX_DESCRIPTION_LENGTH),
      ...(typeof params.module.version === 'string' && params.module.version.trim() !== ''
        ? { version: params.module.version.trim().slice(0, MAX_VERSION_LENGTH) }
        : {}),
    };

    const entry = {
      id: params.id,
      kind: params.kind,
      name: meta.name,
      description: meta.description,
      ...(meta.version ? { version: meta.version } : {}),
      basePath: params.config.basePath,
      config: params.config,
      module: params.module,
      handler: params.handler,
      app: undefined as unknown as Hono,
      source: params.source,
      loadedAt: Date.now(),
      refs: 0,
      retired: false,
      disposed: false,
    } as ActiveEntry;

    const trackedHandler: ExtensionHandler = {
      fetch: async (request, requestContext) => {
        entry.refs += 1;
        try {
          return await params.handler.fetch(request, requestContext);
        } finally {
          entry.refs -= 1;
          if (entry.retired && entry.refs === 0) {
            void this.disposeEntry(entry);
          }
        }
      },
    };

    entry.handler = trackedHandler;
    entry.app = buildExtensionApp({
      id: entry.id,
      kind: entry.kind,
      handler: trackedHandler,
      config: entry.config,
    });
    return entry;
  }

  /** 旧版本退役：等待在途请求排空后再调用模块的 dispose() */
  private retireEntry(entry: ActiveEntry): void {
    entry.retired = true;
    if (entry.refs === 0) {
      void this.disposeEntry(entry);
    }
  }

  private disposeEntry(entry: ActiveEntry): Promise<void> {
    if (entry.disposed) {
      return Promise.resolve();
    }
    entry.disposed = true;
    const task = (async () => {
      try {
        if (typeof entry.module.dispose === 'function') {
          await entry.module.dispose();
        }
      } catch (error) {
        logger.error(`Extension ${entry.id} dispose failed: ${describeError(error)}`, error, 'Extensions');
      }
    })();
    this.disposals.add(task);
    void task.finally(() => {
      this.disposals.delete(task);
    });
    return task;
  }

  // -------------------------------------------------------------------------
  // 状态转换辅助
  // -------------------------------------------------------------------------

  private activeToStatus(
    entry: ActiveEntry,
    extra: {
      loadedAt?: string;
      lastAttemptAt?: string;
      lastReloadAt?: string;
      error?: string;
      source: string;
    }
  ): ExtensionStatusEntry {
    return {
      id: entry.id,
      kind: entry.kind,
      name: entry.name,
      description: entry.description,
      ...(entry.version ? { version: entry.version } : {}),
      enabled: true,
      status: 'loaded',
      basePath: entry.basePath,
      rateLimit: entry.config.rateLimit ? { ...entry.config.rateLimit } : null,
      cache: serializeCache(entry.config.cache),
      ...(extra.loadedAt ? { loadedAt: extra.loadedAt } : {}),
      ...(extra.lastAttemptAt ? { lastAttemptAt: extra.lastAttemptAt } : {}),
      ...(extra.lastReloadAt ? { lastReloadAt: extra.lastReloadAt } : {}),
      ...(extra.error ? { error: extra.error } : {}),
      source: extra.source,
    };
  }

  // -------------------------------------------------------------------------
  // 文件监听
  // -------------------------------------------------------------------------

  private startWatchers(): void {
    this.rootWatcher = this.safeWatch(this.options.extensionsDir, (_event, filename) => {
      // 目录被整个替换/重命名时旧目录的监听会失效，先关闭对应监听让同步时重新挂载
      if (filename === null) {
        for (const id of Array.from(this.dirWatchers.keys())) {
          this.closeDirWatcher(id);
        }
      } else if (isValidExtensionId(filename)) {
        this.closeDirWatcher(filename);
      }
      this.scheduleSync();
    });

    const configDir = dirname(this.options.configPath);
    try {
      mkdirSync(configDir, { recursive: true, mode: 0o700 });
    } catch {
      // 目录不可创建时 watch 会失败并记录日志，不影响手动重载
    }
    this.configWatcher = this.safeWatch(configDir, (_event, filename) => {
      if (filename === null || filename === EXTENSION_CONFIG_FILE) {
        this.scheduleSync();
      }
    });
  }

  private ensureDirWatcher(id: string, dirPath: string): void {
    if (!this.options.watch || this.dirWatchers.has(id)) return;
    const watcher = this.safeWatch(dirPath, () => {
      this.scheduleSync();
    });
    if (watcher) {
      this.dirWatchers.set(id, watcher);
    }
  }

  private closeDirWatcher(id: string): void {
    const watcher = this.dirWatchers.get(id);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      this.dirWatchers.delete(id);
    }
  }

  private closeWatchers(): void {
    for (const watcher of [this.rootWatcher, this.configWatcher]) {
      if (watcher) {
        try {
          watcher.close();
        } catch {
          // ignore
        }
      }
    }
    this.rootWatcher = undefined;
    this.configWatcher = undefined;
    for (const id of Array.from(this.dirWatchers.keys())) {
      this.closeDirWatcher(id);
    }
  }

  private safeWatch(
    path: string,
    listener: (eventType: string, filename: string | null) => void
  ): FSWatcher | undefined {
    try {
      const watcher = watch(path, (eventType, filename) => {
        listener(eventType, filename === null ? null : filename.toString());
      });
      watcher.on('error', (error) => {
        logger.warn(`Extension watcher error for ${path}: ${describeError(error)}`, 'Extensions');
      });
      watcher.unref?.();
      return watcher;
    } catch (error) {
      logger.warn(`Failed to watch ${path}: ${describeError(error)}`, 'Extensions');
      return undefined;
    }
  }
}

/** 生产环境单例：内置扩展在构造时注册，外部扩展在 index.ts 中 await start() 后加载 */
export const extensionManager = new ExtensionManager();
