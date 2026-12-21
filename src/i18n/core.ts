import type {
  LocaleBundle,
  LocaleDefinition,
  Messages,
  TranslateParams,
  Translator,
} from './types.js';

export interface CreateI18nOptions {
  defaultLocale: string;
  bundles: LocaleBundle[];
}

export interface AcceptLanguageEntry {
  tag: string;
  quality: number;
  index: number;
}

const own = (object: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(object, key);

const normalizeTag = (input: string): string =>
  input.trim().replace(/_/g, '-').toLowerCase();

/** 按点号路径查找嵌套词典；非字符串或不存在都返回 undefined */
export const lookupMessage = (messages: Messages, key: string): string | undefined => {
  if (key === '') {
    return undefined;
  }

  let node: string | Messages | undefined = messages;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !own(node, part)) {
      return undefined;
    }
    node = node[part];
  }

  return typeof node === 'string' ? node : undefined;
};

/** 将 {name} 形式的占位符替换为参数；缺少参数时保留原文，避免出现 undefined */
export const interpolateMessage = (template: string, params?: TranslateParams): string => {
  if (!params) {
    return template;
  }

  return template.replace(/\{([\w.-]+)\}/g, (match, name: string) =>
    own(params, name) ? String(params[name]) : match
  );
};

/** 解析 Accept-Language，按权重从高到低返回语言标签 */
export const parseAcceptLanguage = (header: string): string[] =>
  header
    .split(',')
    .map((part, index): AcceptLanguageEntry => {
      const [rawTag, ...rawParams] = part.trim().split(';');
      const tag = (rawTag ?? '').trim();
      let quality = 1;
      for (const param of rawParams) {
        const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param);
        if (match) {
          const parsed = Number(match[1]);
          if (Number.isFinite(parsed)) {
            quality = parsed;
          }
        }
      }
      return { tag, quality, index };
    })
    .filter((entry) => entry.tag !== '' && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map((entry) => entry.tag);

export const createI18n = ({ defaultLocale, bundles }: CreateI18nOptions) => {
  if (bundles.length === 0) {
    throw new Error('At least one locale bundle is required');
  }

  const bundleMap = new Map<string, LocaleBundle>();
  for (const bundle of bundles) {
    const normalized = normalizeTag(bundle.code);
    if (bundleMap.has(normalized)) {
      throw new Error(`Duplicate locale code: ${bundle.code}`);
    }
    bundleMap.set(normalized, bundle);
  }

  const defaultBundle = bundleMap.get(normalizeTag(defaultLocale));
  if (!defaultBundle) {
    throw new Error(`Default locale "${defaultLocale}" is not registered`);
  }

  const localeDefinitions: LocaleDefinition[] = bundles.map((bundle) => ({
    code: bundle.code,
    name: bundle.name,
    htmlLang: bundle.htmlLang ?? bundle.code,
    dir: bundle.dir ?? 'ltr',
  }));

  const matchLocale = (input: string | null | undefined): LocaleDefinition | undefined => {
    if (!input) {
      return undefined;
    }

    const normalized = normalizeTag(input.split(',')[0] ?? '');
    if (normalized === '' || normalized === '*') {
      return undefined;
    }

    const exact = bundleMap.get(normalized);
    if (exact) {
      return localeDefinitions.find((item) => item.code === exact.code);
    }

    const language = normalized.split('-')[0] ?? normalized;
    const languageExact = localeDefinitions.find(
      (item) => normalizeTag(item.code) === language
    );
    if (languageExact) {
      return languageExact;
    }

    return localeDefinitions.find(
      (item) => normalizeTag(item.code).split('-')[0] === language
    );
  };

  const resolveLocale = (input?: string | null): LocaleDefinition =>
    matchLocale(input) ?? localeDefinitions.find((item) => item.code === defaultBundle.code)!;

  const getBundle = (localeCode: string): LocaleBundle =>
    bundleMap.get(normalizeTag(resolveLocale(localeCode).code)) ?? defaultBundle;

  const getMessages = (localeCode: string): Messages => getBundle(localeCode).messages;

  const detectFromAcceptLanguage = (header: string): LocaleDefinition | undefined => {
    for (const tag of parseAcceptLanguage(header)) {
      const matched = matchLocale(tag);
      if (matched) {
        return matched;
      }
    }
    return undefined;
  };

  const translate = (localeCode: string, key: string, params?: TranslateParams): string => {
    const bundle = getBundle(localeCode);
    let template = lookupMessage(bundle.messages, key);
    if (template === undefined && bundle.code !== defaultBundle.code) {
      template = lookupMessage(defaultBundle.messages, key);
    }
    if (template === undefined) {
      template = key;
    }
    return interpolateMessage(template, params);
  };

  const translator = (localeCode: string): Translator => {
    const resolved = resolveLocale(localeCode);
    return (key, params) => translate(resolved.code, key, params);
  };

  return {
    defaultLocale: defaultBundle.code,
    locales: localeDefinitions,
    matchLocale,
    resolveLocale,
    detectFromAcceptLanguage,
    parseAcceptLanguage,
    getMessages,
    getFallbackMessages: (): Messages => defaultBundle.messages,
    has: (localeCode: string, key: string): boolean =>
      lookupMessage(getBundle(localeCode).messages, key) !== undefined,
    t: translate,
    translator,
  };
};

export type I18n = ReturnType<typeof createI18n>;
