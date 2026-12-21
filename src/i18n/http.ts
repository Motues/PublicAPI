import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { escapeHtml } from '../utils/html.js';
import { i18n } from './index.js';
import type { LocaleDefinition, Translator } from './types.js';

/** 语言 Cookie 名称；显式通过 ?lang= 切换后持久化一年 */
export const LOCALE_COOKIE = 'lang';

const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export interface RequestLocale {
  locale: LocaleDefinition;
  code: string;
  htmlLang: string;
  dir: 'ltr' | 'rtl';
  t: Translator;
}

const isSecureRequest = (c: Context): boolean => {
  if (new URL(c.req.url).protocol === 'https:') {
    return true;
  }
  const forwarded = (c.req.header('x-forwarded-proto') ?? '').split(',')[0]?.trim().toLowerCase();
  return forwarded === 'https';
};

const toRequestLocale = (locale: LocaleDefinition): RequestLocale => ({
  locale,
  code: locale.code,
  htmlLang: locale.htmlLang ?? locale.code,
  dir: locale.dir ?? 'ltr',
  t: i18n.translator(locale.code),
});

const detectLocale = (c: Context): LocaleDefinition => {
  const queryLocale = c.req.query('lang');
  const fromQuery = queryLocale ? i18n.matchLocale(queryLocale) : undefined;
  if (fromQuery) {
    return fromQuery;
  }

  const fromCookie = i18n.matchLocale(getCookie(c, LOCALE_COOKIE));
  if (fromCookie) {
    return fromCookie;
  }

  const header = c.req.header('accept-language');
  if (header) {
    const fromHeader = i18n.detectFromAcceptLanguage(header);
    if (fromHeader) {
      return fromHeader;
    }
  }

  return i18n.resolveLocale();
};

/**
 * 只读取请求语言，不写响应头/Cookie。
 * 适合 API 返回本地化错误信息时使用。
 */
export const getRequestLocale = (c: Context): RequestLocale =>
  toRequestLocale(detectLocale(c));

/**
 * 解析页面请求语言，并按「?lang= > Cookie > Accept-Language > 默认语言」
 * 的优先级生效；显式 ?lang= 会写入 Cookie 以便后续页面保持语言。
 */
export const resolveRequestLocale = (c: Context): RequestLocale => {
  const queryLocale = c.req.query('lang');
  const explicit = queryLocale ? i18n.matchLocale(queryLocale) : undefined;
  if (explicit) {
    setCookie(c, LOCALE_COOKIE, explicit.code, {
      path: '/',
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: 'Lax',
      secure: isSecureRequest(c),
    });
  }

  const current = toRequestLocale(explicit ?? detectLocale(c));
  c.header('Content-Language', current.htmlLang);
  c.header('Vary', 'Accept-Language, Cookie');
  return current;
};

/** 生成保留当前路径与其它查询参数、只替换 lang 的切换链接 */
export const localeSwitchUrl = (requestUrl: string, localeCode: string): string => {
  const url = new URL(requestUrl);
  url.searchParams.set('lang', localeCode);
  return `${url.pathname}${url.search}${url.hash}`;
};

/** 渲染语言切换器；当前语言使用 aria-current 标记，所有语言都保留可点击链接 */
export const renderLanguageSwitcher = (c: Context, current: RequestLocale): string => {
  const links = i18n.locales
    .map((locale) => {
      const htmlLang = locale.htmlLang ?? locale.code;
      const href = localeSwitchUrl(c.req.url, locale.code);
      const active = locale.code === current.code;
      const label = escapeHtml(locale.name);
      const title = escapeHtml(
        current.t('common.switchToLanguage', { language: locale.name })
      );
      return `<a class="lang-link${active ? ' active' : ''}" href="${escapeHtml(href)}" lang="${escapeHtml(htmlLang)}" hreflang="${escapeHtml(htmlLang)}" title="${title}"${active ? ' aria-current="true"' : ''}>${label}</a>`;
    });

  const separator = '<span class="lang-sep" aria-hidden="true">|</span>';
  return `<nav class="lang-switch" aria-label="${escapeHtml(current.t('common.language'))}">${links.join(separator)}</nav>`;
};

export const htmlLangAttributes = (current: RequestLocale): string =>
  `lang="${escapeHtml(current.htmlLang)}" dir="${escapeHtml(current.dir)}"`;
