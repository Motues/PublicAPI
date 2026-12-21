import { createI18n } from './core.js';
import { localeBundles } from './locales/index.js';

export const DEFAULT_LOCALE = 'zh-CN';

/** 全局 i18n 实例；词典在 locales/index.ts 中注册 */
export const i18n = createI18n({
  defaultLocale: DEFAULT_LOCALE,
  bundles: localeBundles,
});

/** 服务端便捷翻译函数：t(locale, key, params) */
export const t = i18n.t;

export type { MessageSchema } from './locales/zh-CN.js';
export type {
  LocaleBundle,
  LocaleDefinition,
  LocaleDirection,
  Messages,
  TranslateParams,
  Translator,
} from './types.js';
export {
  createI18n,
  interpolateMessage,
  lookupMessage,
  parseAcceptLanguage,
} from './core.js';
export type { I18n } from './core.js';
