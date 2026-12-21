import { jsonForScript } from '../utils/html.js';
import type { Messages } from './types.js';
import { i18n } from './index.js';

export interface ClientI18nPayload {
  locale: string;
  fallbackLocale: string;
  messages: Messages;
  fallbackMessages?: Messages;
}

/**
 * 浏览器端轻量运行时。
 *
 * 与服务器端使用相同的点号路径和 {name} 插值规则，
 * 只暴露 window.__i18n.t(key, params)，不依赖任何第三方库。
 */
export const CLIENT_I18N_RUNTIME = `
(function () {
  var data = window.__I18N_DATA__ || {};
  var current = data.messages || {};
  var fallback = data.fallbackMessages || current;

  function lookup(dict, key) {
    var parts = String(key).split('.');
    var node = dict;
    for (var i = 0; i < parts.length; i += 1) {
      if (node === null || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, parts[i])) {
        return undefined;
      }
      node = node[parts[i]];
    }
    return typeof node === 'string' ? node : undefined;
  }

  function interpolate(template, params) {
    if (!params) return template;
    return template.replace(/\\{([\\w.-]+)\\}/g, function (match, name) {
      if (Object.prototype.hasOwnProperty.call(params, name)) return String(params[name]);
      return match;
    });
  }

  window.__i18n = {
    locale: data.locale || '',
    fallbackLocale: data.fallbackLocale || '',
    t: function (key, params) {
      var template = lookup(current, key);
      if (template === undefined) template = lookup(fallback, key);
      if (template === undefined) template = String(key);
      return interpolate(template, params);
    }
  };
})();
`;

/** 生成可直接嵌入页面的客户端 i18n 初始化脚本 */
export const renderClientI18nScript = (localeCode: string): string => {
  const locale = i18n.resolveLocale(localeCode);
  const payload: ClientI18nPayload = {
    locale: locale.code,
    fallbackLocale: i18n.defaultLocale,
    messages: i18n.getMessages(locale.code),
  };
  if (locale.code !== i18n.defaultLocale) {
    payload.fallbackMessages = i18n.getFallbackMessages();
  }
  return `<script>window.__I18N_DATA__=${jsonForScript(payload)};${CLIENT_I18N_RUNTIME}</script>`;
};
