import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONFIG_DIR } from '../utils/paths.js';
import { atomicWriteFile } from '../utils/atomicFile.js';
import { logger } from '../utils/logger.js';
import type { ExtensionConfigMap } from './types.js';
import { isReservedExtensionId, isValidExtensionId, normalizeConfigEntry } from './validation.js';

/** 扩展运行时覆盖配置文件名 */
export const EXTENSION_CONFIG_FILE = 'extensions.json';

export interface ExtensionConfigReadResult {
  ok: boolean;
  configs: ExtensionConfigMap;
  error?: string;
}

/** 运行时配置路径 */
export const getExtensionConfigPath = (configDir: string = CONFIG_DIR): string =>
  join(configDir, EXTENSION_CONFIG_FILE);

/**
 * 确保配置目录与默认配置文件存在。
 * 目录/文件写入失败只记录日志，不阻止服务启动（文件只读时仍可运行）。
 */
export const ensureExtensionConfigFile = (configPath: string): void => {
  try {
    const dir = dirname(configPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    if (!existsSync(configPath)) {
      writeFileSync(configPath, '{}\n', { encoding: 'utf-8', mode: 0o600 });
      logger.info(`Created default extension config file: ${configPath}`, 'Extensions');
    }
  } catch (error) {
    logger.warn(`Failed to prepare extension config file ${configPath}: ${(error as Error).message}`, 'Extensions');
  }
};

const warnConfig = (message: string): void => {
  logger.warn(message, 'Extensions');
};

/**
 * 读取并宽松解析扩展运行时配置。
 *
 * 文件不存在或内容损坏时返回 ok=false 且 configs={}；调用方（热重载引擎）在运行期
 * 收到失败结果应保留上一次有效配置，避免编辑器保存到一半的瞬间把所有扩展重置为默认状态。
 */
export const readExtensionConfig = (configPath: string = getExtensionConfigPath()): ExtensionConfigReadResult => {
  if (!existsSync(configPath)) {
    return { ok: true, configs: {} };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf-8'));
  } catch (error) {
    const message = `扩展配置文件 ${configPath} 解析失败：${(error as Error).message}`;
    logger.error(message, 'Extensions');
    return { ok: false, configs: {}, error: message };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const message = `扩展配置文件 ${configPath} 必须是 JSON 对象（形如 { "扩展id": { ... } }）`;
    logger.error(message, 'Extensions');
    return { ok: false, configs: {}, error: message };
  }

  const configs: ExtensionConfigMap = Object.create(null) as ExtensionConfigMap;
  for (const [rawId, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
    const id = rawId.trim();
    if (!isValidExtensionId(id)) {
      warnConfig(`扩展配置中存在非法 id "${rawId}"，已忽略`);
      continue;
    }
    if (isReservedExtensionId(id)) {
      warnConfig(`扩展配置中的 "${id}" 与内置接口冲突，内置接口只通过环境变量控制，已忽略该配置`);
      continue;
    }

    const entry = normalizeConfigEntry(rawEntry, id, warnConfig);
    configs[id] = entry;
  }

  return { ok: true, configs };
};

/** 原子写入扩展运行时配置（供测试/未来后台管理使用） */
export const saveExtensionConfigs = (
  configs: ExtensionConfigMap,
  configPath: string = getExtensionConfigPath()
): void => {
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  atomicWriteFile(configPath, `${JSON.stringify(configs, null, 2)}\n`, 0o600);
};
