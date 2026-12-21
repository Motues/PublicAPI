import type { Context } from 'hono';
import { getMetingCookieStatus, loadEmojiData, loadServices, loadSiteConfig } from '../../utils/dataLoader.js';
import { getStats } from '../../utils/middleware/counter.js';
import {
  canUseSetupPage,
  getLoginLockStatus,
  getPasswordSource,
  getSessionTtlMinutes,
  getSetupToken,
  isAuthenticated,
  isPasswordFromEnv,
  type PasswordSource,
} from '../../utils/adminAuth.js';
import { getSystemInfo } from '../../utils/systemInfo.js';
import { getNetworkInfo, type NetworkInfo } from '../../utils/networkInfo.js';
import { escapeHtml, jsonForScript } from '../../utils/html.js';
import { renderClientI18nScript } from '../../i18n/client.js';
import {
  htmlLangAttributes,
  renderLanguageSwitcher,
  resolveRequestLocale,
  type RequestLocale,
} from '../../i18n/http.js';
import type { Translator } from '../../i18n/types.js';

/**
 * 管理后台页面 /admin
 *
 * 未配置密码时展示初始化页面（仅本机/内网），已配置密码时展示登录页，
 * 登录后展示控制台。页面风格与首页保持一致，首页不提供任何入口链接。
 */

const PAGE_STYLE = `
  :root {
    color-scheme: light dark;
    --bg-color: #ffffff;
    --surface-color: #ffffff;
    --text-color: #24292e;
    --muted-color: #666666;
    --subtle-color: #888888;
    --border-color: #333333;
    --line-color: #dddddd;
    --card-border: #eeeeee;
    --accent-color: #067ece;
    --accent-hover: #045b9c;
    --accent-contrast: #ffffff;
    --code-bg: #f6f8fa;
    --control-bg: #ffffff;
    --control-border: #dddddd;
    --hover-bg: #333333;
    --hover-text: #ffffff;
    --soft-bg: #fafafa;
    --soft-bg-strong: #f0f0f0;
    --badge-bg: #f0f0f0;
    --badge-text: #000000;
    --notice-text: #444444;
    --success-color: #28a745;
    --danger-color: #dd4c4c;
    --danger-contrast: #ffffff;
  }

  @media (prefers-color-scheme: dark) {
    :root {
      --bg-color: #0d1117;
      --surface-color: #161b22;
      --text-color: #c9d1d9;
      --muted-color: #8b949e;
      --subtle-color: #8b949e;
      --border-color: #30363d;
      --line-color: #30363d;
      --card-border: #30363d;
      --accent-color: #58a6ff;
      --accent-hover: #79c0ff;
      --accent-contrast: #0d1117;
      --code-bg: #161b22;
      --control-bg: #0d1117;
      --control-border: #30363d;
      --hover-bg: #21262d;
      --hover-text: #f0f6fc;
      --soft-bg: #161b22;
      --soft-bg-strong: #21262d;
      --badge-bg: #21262d;
      --badge-text: #e6edf3;
      --notice-text: #c9d1d9;
      --success-color: #3fb950;
      --danger-color: #f85149;
      --danger-contrast: #0d1117;
    }

    /* 页脚 Public API 链接在深色模式下反转为白底黑字，与浅色模式相反 */
    .footer a:hover { color: #000000; background-color: #ffffff; border-bottom-color: #ffffff; }
  }

  body { max-width: 780px; margin: 40px auto; padding: 20px; font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace, 'Noto Serif SC', -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif; background-color: var(--bg-color); color: var(--text-color); line-height: 1.5; }
  .box { border: 1px solid var(--border-color); padding: 20px; margin-bottom: 25px; position: relative; }
  .box-title { position: absolute; top: -12px; left: 20px; background: var(--bg-color); padding: 0 10px; font-size: 14px; font-weight: bold; }
  .sys-header { text-align: center; margin-bottom: 20px; }
  .sys-title { font-size: 24px; margin: 10px 0; border-bottom: 2px solid var(--accent-color); display: inline-block; }
  .sys-desc { font-size: 14px; color: var(--muted-color); min-height: 20px; margin-top: 8px; }
  .stats-info { margin-top: 15px; padding-top: 15px; border-top: 1px dashed var(--line-color); }
  .stats-info .stats-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 14px; gap: 10px; }
  .stats-label::before { content: "> "; color: var(--accent-color); font-weight: bold; }
  .stats-value b { color: var(--badge-text); background: var(--badge-bg); padding: 0 6px; border-radius: 2px; }
  .field { margin-bottom: 14px; }
  .field > .stats-label { display: block; font-size: 14px; margin-bottom: 6px; }
  input[type=text], input[type=password], textarea, select { font-family: inherit; font-size: 14px; color: inherit; border: 1px solid var(--control-border); background: var(--control-bg); padding: 6px 8px; width: 100%; box-sizing: border-box; border-radius: 0; }
  input[type=text]:focus, input[type=password]:focus, textarea:focus, select:focus { outline: none; border-color: var(--accent-color); }
  textarea { resize: vertical; min-height: 80px; line-height: 1.5; }
  .actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 15px; }
  .btn { font-family: inherit; font-size: 13px; border: 1px solid var(--border-color); background: var(--control-bg); color: var(--text-color); padding: 6px 14px; cursor: pointer; transition: all 0.2s ease; text-decoration: none; display: inline-block; }
  .btn:hover { background: var(--hover-bg); color: var(--hover-text); }
  .btn.primary { border-color: var(--accent-color); color: var(--accent-color); }
  .btn.primary:hover { background: var(--accent-color); color: var(--accent-contrast); }
  .btn.danger { border-color: var(--danger-color); color: var(--danger-color); }
  .btn.danger:hover { background: var(--danger-color); color: var(--danger-contrast); }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .msg { font-size: 13px; min-height: 18px; color: var(--muted-color); }
  .msg.ok { color: var(--success-color); }
  .msg.err { color: var(--danger-color); }
  .hint { margin-top: 12px; font-size: 13px; color: var(--subtle-color); }
  .notice { border-left: 3px solid var(--accent-color); background: var(--code-bg); padding: 10px 14px; font-size: 13px; color: var(--notice-text); margin-bottom: 15px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 25px; }
  .tab { font-family: inherit; font-size: 13px; border: 1px solid var(--control-border); background: var(--control-bg); color: inherit; padding: 8px 14px; cursor: pointer; transition: all 0.2s ease; }
  .tab:hover { border-color: var(--border-color); background: var(--soft-bg); }
  .tab.active { border-color: var(--border-color); background: var(--soft-bg); font-weight: bold; box-shadow: inset 0 -2px 0 var(--accent-color); }
  .panel { display: none; }
  .panel.active { display: block; }
  .svc-head, .svc-row { display: grid; grid-template-columns: 1fr 1.4fr auto auto; gap: 8px; align-items: center; }
  .svc-head { font-size: 12px; color: var(--subtle-color); margin-bottom: 6px; }
  .svc-row { margin-bottom: 8px; }
  .svc-row select { width: auto; }
  .svc-row .btn { white-space: nowrap; }
  .stat-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 15px 0; }
  .stat-card { border: 1px solid var(--card-border); padding: 10px 12px; }
  .stat-card-label { font-size: 12px; color: var(--subtle-color); }
  .stat-card-value { font-size: 22px; font-weight: bold; margin-top: 4px; }
  .stat-card-value small { font-size: 12px; font-weight: normal; color: var(--subtle-color); margin-left: 2px; }
  .range.active { border-color: var(--border-color); background: var(--soft-bg); color: var(--text-color); font-weight: bold; box-shadow: inset 0 -2px 0 var(--accent-color); }
  .range.active:hover { background: var(--soft-bg-strong); color: var(--text-color); }
  .chart svg { width: 100%; height: auto; display: block; }
  .chart-empty { font-size: 13px; color: var(--subtle-color); padding: 24px 0; text-align: center; }
  .chart-grid { stroke: var(--line-color); }
  .chart-axis { fill: var(--subtle-color); }
  .chart-hit { fill: var(--soft-bg-strong); opacity: 0; pointer-events: all; }
  .chart-bar { fill: var(--accent-color); transition: fill 0.15s ease, opacity 0.15s ease; }
  .chart-col:hover .chart-hit { opacity: 0.55; }
  .chart-col:hover .chart-bar { fill: var(--accent-hover); opacity: 1; }
  .bar-row { display: grid; grid-template-columns: 96px minmax(0, 1fr) 84px 56px; gap: 10px; align-items: center; font-size: 13px; margin-bottom: 8px; }
  .bar-name { font-weight: bold; }
  .bar-track { height: 14px; background: var(--soft-bg-strong); border: 1px solid var(--card-border); }
  .bar-fill { display: block; height: 100%; background: var(--accent-color); }
  .bar-value, .bar-share { text-align: right; color: var(--muted-color); white-space: nowrap; }
  .footer { margin-top: 25px; padding: 15px; border: 1px solid var(--border-color); text-align: center; font-size: 12px; color: var(--muted-color); }
  .footer a { color: var(--text-color); text-decoration: none; font-weight: bold; border-bottom: 1px solid var(--line-color); padding: 0 2px; transition: 0.2s; }
  .footer a:hover { color: var(--hover-text); background-color: var(--hover-bg); border-bottom-color: var(--hover-bg); }
  .footer-lang { margin-top: 8px; }
  .lang-switch { display: inline-flex; align-items: center; gap: 6px; }
  .lang-switch .lang-link { color: inherit; text-decoration: none; opacity: 0.75; font-weight: normal; border: 0; padding: 0; background: none; }
  .lang-switch .lang-link:hover { color: inherit; background: none; border: 0; opacity: 1; text-decoration: underline; }
  .lang-switch .lang-link.active { opacity: 1; font-weight: bold; }
  .lang-switch .lang-sep { opacity: 0.4; }
  hr { border: 0; border-top: 1px dashed var(--line-color); margin: 20px 0; }
  @media (max-width: 640px) { .svc-head { display: none; } .svc-row { grid-template-columns: 1fr; border: 1px dashed var(--line-color); padding: 10px; } .stat-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } .bar-row { grid-template-columns: 72px minmax(0, 1fr) 64px; } .bar-share { display: none; } }
`;

/** 客户端公共方法 */
const CLIENT_HELPERS = `
  function tr(key, params) {
    return window.__i18n ? window.__i18n.t(key, params) : key;
  }

  function setMsg(el, text, ok) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (ok === true ? ' ok' : ok === false ? ' err' : '');
  }

  async function adminFetch(path, options) {
    const opts = options || {};
    const res = await fetch('/admin/api' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });

    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }

    if (res.status === 401) {
      location.reload();
      return null;
    }
    if (!res.ok) {
      const err = new Error(data.error || tr('admin.js.requestFailed', { status: res.status }));
      err.retryAfter = data.retryAfter || 0;
      throw err;
    }
    return data;
  }
`;

const LOGIN_SCRIPT = `
(function () {
  ${CLIENT_HELPERS}

  const form = document.getElementById('login-form');
  if (!form) return;

  const input = document.getElementById('login-password');
  const button = document.getElementById('login-submit');
  const msg = document.getElementById('login-msg');
  let locked = false;

  function startCountdown(seconds) {
    locked = true;
    let left = seconds;
    button.disabled = true;
    input.disabled = true;
    setMsg(msg, tr('admin.login.locked', { seconds: left }), false);
    const timer = setInterval(function () {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        locked = false;
        button.disabled = false;
        input.disabled = false;
        setMsg(msg, tr('admin.login.js.retry'), null);
        return;
      }
      setMsg(msg, tr('admin.login.locked', { seconds: left }), false);
    }, 1000);
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (locked) return;

    button.disabled = true;
    setMsg(msg, tr('admin.login.js.verifying'), null);

    try {
      await adminFetch('/login', { method: 'POST', body: { password: input.value } });
      setMsg(msg, tr('admin.login.js.success'), true);
      location.reload();
    } catch (error) {
      if (error.retryAfter > 0) {
        startCountdown(error.retryAfter);
        return;
      }
      setMsg(msg, '[FAIL] ' + error.message, false);
      button.disabled = false;
      input.value = '';
      input.focus();
    }
  });
})();
`;

const SETUP_SCRIPT = `
(function () {
  ${CLIENT_HELPERS}

  const form = document.getElementById('setup-form');
  if (!form) return;

  const passwordInput = document.getElementById('setup-password');
  const confirmInput = document.getElementById('setup-confirm');
  const tokenInput = document.getElementById('setup-token');
  const button = document.getElementById('setup-submit');
  const msg = document.getElementById('setup-msg');

  form.addEventListener('submit', async function (event) {
    event.preventDefault();

    if (passwordInput.value !== confirmInput.value) {
      setMsg(msg, tr('admin.setup.js.passwordMismatch'), false);
      return;
    }
    if (tokenInput && tokenInput.value.trim() === '') {
      setMsg(msg, tr('admin.setup.js.tokenRequired'), false);
      tokenInput.focus();
      return;
    }

    button.disabled = true;
    setMsg(msg, tr('admin.setup.js.saving'), null);

    try {
      await adminFetch('/setup', {
        method: 'POST',
        body: {
          password: passwordInput.value,
          confirmPassword: confirmInput.value,
          setupToken: tokenInput ? tokenInput.value.trim() : '',
        },
      });
      setMsg(msg, tr('admin.setup.js.success'), true);
      location.reload();
    } catch (error) {
      setMsg(msg, '[FAIL] ' + error.message, false);
      button.disabled = false;
    }
  });
})();
`;

const PANEL_SCRIPT = `
(function () {
  ${CLIENT_HELPERS}

  const boot = JSON.parse(document.getElementById('bootstrap').textContent || '{}');

  // ---- 标签切换 ----
  const tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  const panels = Array.prototype.slice.call(document.querySelectorAll('.panel'));

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (item) { item.classList.toggle('active', item === tab); });
      panels.forEach(function (panel) { panel.classList.toggle('active', panel.dataset.panel === tab.dataset.tab); });
    });
  });

  // ---- 退出登录 ----
  const logoutButton = document.getElementById('logout');
  if (logoutButton) {
    logoutButton.addEventListener('click', async function () {
      logoutButton.disabled = true;
      try { await adminFetch('/logout', { method: 'POST' }); } catch (e) { /* 忽略 */ }
      location.href = '/admin';
    });
  }

  // ---- 站点信息 ----
  const site = boot.site || { siteName: '', description: [], footer: '' };
  const siteNameInput = document.getElementById('site-name');
  const siteDescriptionInput = document.getElementById('site-description');
  const siteFooterInput = document.getElementById('site-footer');

  if (siteNameInput) {
    siteNameInput.value = site.siteName || '';
    siteDescriptionInput.value = (site.description || []).join('\\n');
    siteFooterInput.value = site.footer || '';
  }

  const siteForm = document.getElementById('site-form');
  if (siteForm) {
    siteForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const msg = document.getElementById('site-msg');
      const descriptions = siteDescriptionInput.value.split('\\n').map(function (line) { return line.trim(); }).filter(function (line) { return line !== ''; });

      if (descriptions.length === 0) {
        setMsg(msg, tr('admin.panel.site.js.descriptionRequired'), false);
        return;
      }

      setMsg(msg, tr('admin.panel.site.js.saving'), null);
      try {
        await adminFetch('/config/site', {
          method: 'PUT',
          body: {
            siteName: siteNameInput.value,
            description: descriptions,
            footer: siteFooterInput.value,
          },
        });
        setMsg(msg, tr('admin.panel.site.js.saved'), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
    });
  }

  // ---- 服务目录 ----
  const servicesBody = document.getElementById('services-body');

  function createServiceRow(service) {
    const row = document.createElement('div');
    row.className = 'svc-row';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'svc-name';
    nameInput.placeholder = tr('admin.panel.services.js.namePlaceholder');
    nameInput.maxLength = 100;

    const urlInput = document.createElement('input');
    urlInput.type = 'text';
    urlInput.className = 'svc-url';
    urlInput.placeholder = 'https://example.com';
    urlInput.maxLength = 500;

    const statusSelect = document.createElement('select');
    statusSelect.className = 'svc-status';
    ['open', 'closed'].forEach(function (value) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      statusSelect.appendChild(option);
    });

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'btn danger svc-del';
    removeButton.textContent = tr('admin.panel.services.js.delete');
    removeButton.addEventListener('click', function () { row.remove(); });

    nameInput.value = (service && service.name) || '';
    urlInput.value = (service && service.url) || '';
    statusSelect.value = (service && service.status) === 'closed' ? 'closed' : 'open';

    row.appendChild(nameInput);
    row.appendChild(urlInput);
    row.appendChild(statusSelect);
    row.appendChild(removeButton);
    return row;
  }

  if (servicesBody) {
    (boot.services || []).forEach(function (service) {
      servicesBody.appendChild(createServiceRow(service));
    });

    const addButton = document.getElementById('add-service');
    addButton.addEventListener('click', function () {
      servicesBody.appendChild(createServiceRow(null));
      const rows = servicesBody.querySelectorAll('.svc-name');
      const last = rows[rows.length - 1];
      if (last) last.focus();
    });

    const saveButton = document.getElementById('save-services');
    saveButton.addEventListener('click', async function () {
      const msg = document.getElementById('services-msg');
      const services = Array.prototype.slice.call(servicesBody.querySelectorAll('.svc-row')).map(function (row) {
        return {
          name: row.querySelector('.svc-name').value.trim(),
          url: row.querySelector('.svc-url').value.trim(),
          status: row.querySelector('.svc-status').value,
        };
      }).filter(function (service) { return service.name !== '' || service.url !== ''; });

      const invalid = services.find(function (service) { return service.name === '' || service.url === ''; });
      if (invalid) {
        setMsg(msg, tr('admin.panel.services.js.nameAndUrlRequired'), false);
        return;
      }

      saveButton.disabled = true;
      setMsg(msg, tr('admin.panel.services.js.saving'), null);
      try {
        await adminFetch('/config/services', { method: 'PUT', body: { services: services } });
        setMsg(msg, tr('admin.panel.services.js.saved', { count: services.length }), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
      saveButton.disabled = false;
    });
  }

  // ---- 音乐设置 ----
  const cookieInput = document.getElementById('meting-cookie');
  if (cookieInput) {
    let cookieStatus = boot.meting || {};
    function updateCookieHint() {
      cookieInput.value = '';
      cookieInput.placeholder = cookieStatus.cookieConfigured
        ? tr('admin.panel.meting.js.configuredPlaceholder', { preview: cookieStatus.cookiePreview || '****' })
        : 'MUSIC_U=...; __csrf=...';
    }
    updateCookieHint();

    const saveMetingButton = document.getElementById('save-meting');
    saveMetingButton.addEventListener('click', async function () {
      const msg = document.getElementById('meting-msg');
      saveMetingButton.disabled = true;
      setMsg(msg, tr('admin.panel.meting.js.saving'), null);
      try {
        const payload = await adminFetch('/config/meting', {
          method: 'PUT',
          body: { cookie: cookieInput.value.trim() },
        });
        cookieStatus = (payload && payload.data) || {};
        updateCookieHint();
        setMsg(msg, tr('admin.panel.meting.js.saved'), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
      saveMetingButton.disabled = false;
    });

    const clearMetingButton = document.getElementById('clear-meting');
    if (clearMetingButton) {
      clearMetingButton.addEventListener('click', async function () {
        const msg = document.getElementById('meting-msg');
        clearMetingButton.disabled = true;
        setMsg(msg, tr('admin.panel.meting.js.clearing'), null);
        try {
          const payload = await adminFetch('/config/meting', {
            method: 'PUT',
            body: { clear: true },
          });
          cookieStatus = (payload && payload.data) || {};
          updateCookieHint();
          setMsg(msg, tr('admin.panel.meting.js.cleared'), true);
        } catch (error) {
          setMsg(msg, '[FAIL] ' + error.message, false);
        }
        clearMetingButton.disabled = false;
      });
    }
  }

  // ---- 表情接口设置 ----
  const baseUrlInput = document.getElementById('emoji-base-url');
  if (baseUrlInput) {
    baseUrlInput.value = (boot.site && boot.site.emojiBaseUrl) || '';

    const saveBaseUrlButton = document.getElementById('save-emoji-base-url');
    saveBaseUrlButton.addEventListener('click', async function () {
      const msg = document.getElementById('emoji-base-url-msg');
      saveBaseUrlButton.disabled = true;
      setMsg(msg, tr('admin.panel.meting.js.saving'), null);
      try {
        const payload = await adminFetch('/config/site', {
          method: 'PUT',
          body: { emojiBaseUrl: baseUrlInput.value },
        });
        baseUrlInput.value = (payload && payload.data && payload.data.emojiBaseUrl) || '';
        setMsg(msg, tr('admin.panel.emoji.js.saved'), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
      saveBaseUrlButton.disabled = false;
    });
  }

  // ---- 表情数据 ----
  const emojiEditor = document.getElementById('emoji-editor');
  if (emojiEditor) {
    const emojiMsg = document.getElementById('emoji-msg');
    emojiEditor.value = JSON.stringify(boot.emoji || {}, null, 2);

    const formatEmojiButton = document.getElementById('format-emoji');
    if (formatEmojiButton) {
      formatEmojiButton.addEventListener('click', function () {
        try {
          emojiEditor.value = JSON.stringify(JSON.parse(emojiEditor.value), null, 2);
          setMsg(emojiMsg, tr('admin.panel.emoji.js.formatted'), true);
        } catch (error) {
          setMsg(emojiMsg, tr('admin.panel.emoji.js.jsonError', { message: error.message }), false);
        }
      });
    }

    const reloadEmojiButton = document.getElementById('reload-emoji');
    if (reloadEmojiButton) {
      reloadEmojiButton.addEventListener('click', async function () {
        reloadEmojiButton.disabled = true;
        setMsg(emojiMsg, tr('admin.panel.emoji.reloading'), null);
        try {
          const config = await adminFetch('/config');
          emojiEditor.value = JSON.stringify((config && config.emoji) || {}, null, 2);
          setMsg(emojiMsg, tr('admin.panel.emoji.js.reloaded'), true);
        } catch (error) {
          setMsg(emojiMsg, '[FAIL] ' + error.message, false);
        }
        reloadEmojiButton.disabled = false;
      });
    }

    const saveEmojiButton = document.getElementById('save-emoji');
    saveEmojiButton.addEventListener('click', async function () {
      let parsed;
      try {
        parsed = JSON.parse(emojiEditor.value);
      } catch (error) {
        setMsg(emojiMsg, tr('admin.panel.emoji.js.jsonError', { message: error.message }), false);
        return;
      }

      saveEmojiButton.disabled = true;
      setMsg(emojiMsg, tr('admin.panel.emoji.js.saving'), null);
      try {
        await adminFetch('/config/emoji', { method: 'PUT', body: { emoji: parsed } });
        setMsg(emojiMsg, tr('admin.panel.emoji.js.saved'), true);
      } catch (error) {
        setMsg(emojiMsg, '[FAIL] ' + error.message, false);
      }
      saveEmojiButton.disabled = false;
    });
  }

  // ---- 调用分析 ----
  const analyticsTab = document.querySelector('.tab[data-tab="analytics"]');
  const trendChart = document.getElementById('trend-chart');
  const endpointChart = document.getElementById('endpoint-chart');

  if (analyticsTab && trendChart && endpointChart) {
    const analyticsMsg = document.getElementById('analytics-msg');
    const todayEl = document.getElementById('stat-today');
    const totalEl = document.getElementById('stat-total');
    const qpsEl = document.getElementById('stat-qps');
    const uptimeEl = document.getElementById('stat-uptime');
    const refreshButton = document.getElementById('refresh-analytics');
    const rangeButtons = Array.prototype.slice.call(document.querySelectorAll('.range'));
    let analyticsDays = 30;
    let analyticsLoaded = false;

    function formatNumber(value) {
      return String(value).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
    }

    function escapeText(value) {
      return String(value).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    }

    function formatUptime(seconds) {
      const days = Math.floor(seconds / 86400);
      const hours = Math.floor((seconds % 86400) / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      if (days > 0) return tr('admin.panel.analytics.js.daysHours', { days: days, hours: hours });
      if (hours > 0) return tr('admin.panel.analytics.js.hoursMinutes', { hours: hours, minutes: minutes });
      return tr('admin.panel.analytics.js.minutes', { minutes: minutes });
    }

    function endpointLabel(name) {
      const labels = { music: 'Music API', avatar: 'Avatar API', emoji: 'Emoji API' };
      return labels[name] || name;
    }

    function renderTrend(daily) {
      if (!daily || daily.length === 0) {
        trendChart.innerHTML = '<div class="chart-empty">' + tr('admin.panel.analytics.js.noData') + '</div>';
        return;
      }

      const width = 720;
      const height = 220;
      const padLeft = 46;
      const padRight = 8;
      const padTop = 12;
      const padBottom = 34;
      const plotWidth = width - padLeft - padRight;
      const plotHeight = height - padTop - padBottom;
      const maxCount = Math.max.apply(null, daily.map(function (item) { return item.count; }).concat([1]));
      const barWidth = plotWidth / daily.length;
      const gap = barWidth > 14 ? Math.min(6, barWidth * 0.3) : 1;
      const labelStep = Math.max(1, Math.ceil(daily.length / 7));
      let grid = '';
      let bars = '';
      let labels = '';

      for (let i = 0; i <= 4; i += 1) {
        const y = padTop + (plotHeight * i) / 4;
        const value = Math.round(maxCount - (maxCount * i) / 4);
        grid += '<line x1="' + padLeft + '" y1="' + y.toFixed(1) + '" x2="' + (width - padRight) + '" y2="' + y.toFixed(1) + '" class="chart-grid" stroke-width="1" />';
        grid += '<text x="' + (padLeft - 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" class="chart-axis">' + formatNumber(value) + '</text>';
      }

      daily.forEach(function (item, index) {
        const barHeight = (item.count / maxCount) * plotHeight;
        const columnX = padLeft + index * barWidth;
        const x = columnX + gap / 2;
        const y = padTop + plotHeight - barHeight;
        const rectWidth = Math.max(barWidth - gap, 1);

        // 每列包一层 <g>，用透明矩形覆盖整列，hover 时高亮该天的柱子
        bars += '<g class="chart-col">';
        bars += '<title>' + tr('admin.panel.analytics.js.dayCount', { date: item.date, count: formatNumber(item.count) }) + '</title>';
        bars += '<rect class="chart-hit" x="' + columnX.toFixed(1) + '" y="' + padTop + '" width="' + barWidth.toFixed(1) + '" height="' + plotHeight + '" />';
        bars += '<rect class="chart-bar" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + rectWidth.toFixed(1) + '" height="' + barHeight.toFixed(1) + '" opacity="0.85" />';
        bars += '</g>';

        if (index % labelStep === 0 || index === daily.length - 1) {
          labels += '<text x="' + (x + rectWidth / 2).toFixed(1) + '" y="' + (height - 12) + '" text-anchor="middle" font-size="10" class="chart-axis">' + item.date.slice(5) + '</text>';
        }
      });

      trendChart.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + tr('admin.panel.analytics.js.trendAria') + '">' + grid + bars + labels + '</svg>';
    }

    function renderEndpoints(endpoints) {
      if (!endpoints || endpoints.length === 0) {
        endpointChart.innerHTML = '<div class="chart-empty">' + tr('admin.panel.analytics.js.noEndpoints') + '</div>';
        return;
      }

      endpointChart.innerHTML = endpoints.map(function (endpoint) {
        const percent = Math.max(endpoint.share * 100, 0.5);
        return '<div class="bar-row">' +
          '<span class="bar-name">' + escapeText(endpointLabel(endpoint.name)) + '</span>' +
          '<span class="bar-track"><span class="bar-fill" style="width:' + percent.toFixed(1) + '%"></span></span>' +
          '<span class="bar-value">' + tr('admin.panel.analytics.js.count', { count: formatNumber(endpoint.count) }) + '</span>' +
          '<span class="bar-share">' + (endpoint.share * 100).toFixed(1) + '%</span>' +
          '</div>';
      }).join('');
    }

    const analyticsCache = {};
    let analyticsRequest = 0;

    function renderAnalytics(data, cached) {
      todayEl.textContent = formatNumber(data.today);
      totalEl.textContent = formatNumber(data.total);
      qpsEl.innerHTML = data.qps.toFixed(2) + ' <small>req/s</small>';
      uptimeEl.textContent = formatUptime(data.uptimeSeconds);
      renderTrend(data.daily);
      renderEndpoints(data.endpoints);
      setMsg(
        analyticsMsg,
        tr('admin.panel.analytics.js.rangeSummary', {
          days: data.days,
          total: formatNumber(data.rangeTotal),
          cached: cached ? tr('admin.panel.analytics.js.cached') : '',
        }),
        true
      );
    }

    async function loadAnalytics(days, force) {
      analyticsDays = days;
      rangeButtons.forEach(function (button) {
        button.classList.toggle('active', Number(button.dataset.days) === days);
      });

      // 任何一次区间切换都让在途请求失效，避免旧响应覆盖新选择
      const requestId = ++analyticsRequest;

      // 已加载过的区间直接复用，切换时无需等待网络
      if (!force && analyticsCache[days]) {
        renderAnalytics(analyticsCache[days], true);
        if (refreshButton) refreshButton.disabled = false;
        return;
      }

      // 切换区间时保留已有图表，避免面板高度塌缩造成“整页刷新”的观感
      if (refreshButton) refreshButton.disabled = true;
      setMsg(analyticsMsg, tr('admin.panel.analytics.js.loading'), null);

      try {
        const data = await adminFetch('/analytics?days=' + days);
        if (requestId !== analyticsRequest) return; // 已有更新的请求，丢弃过期响应
        analyticsCache[days] = data;
        analyticsLoaded = true;
        renderAnalytics(data, false);
      } catch (error) {
        if (requestId !== analyticsRequest) return;
        setMsg(analyticsMsg, '[FAIL] ' + error.message, false);
        if (trendChart.querySelector('svg') === null) {
          trendChart.innerHTML = '<div class="chart-empty">' + tr('admin.panel.analytics.js.loadFailed') + '</div>';
          endpointChart.innerHTML = '<div class="chart-empty">' + tr('admin.panel.analytics.js.loadFailed') + '</div>';
        }
      } finally {
        if (requestId === analyticsRequest && refreshButton) refreshButton.disabled = false;
      }
    }

    analyticsTab.addEventListener('click', function () {
      if (!analyticsLoaded) loadAnalytics(analyticsDays);
    });

    rangeButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        loadAnalytics(Number(button.dataset.days));
      });
    });

    if (refreshButton) {
      refreshButton.addEventListener('click', function () {
        loadAnalytics(analyticsDays, true);
      });
    }
  }

  // ---- API 扩展 ----
  const extensionsTab = document.querySelector('.tab[data-tab="extensions"]');
  const extensionsBody = document.getElementById('extensions-body');
  if (extensionsTab && extensionsBody) {
    const extensionsMsg = document.getElementById('extensions-msg');
    const refreshExtensionsButton = document.getElementById('refresh-extensions');
    const reloadExtensionsButton = document.getElementById('reload-extensions');
    let extensionsLoaded = false;

    function renderExtensions(data) {
      extensionsBody.innerHTML = '';
      const summary = document.createElement('div');
      summary.className = 'hint';
      summary.textContent = (data.enabled
          ? tr('admin.panel.extensions.js.summaryEnabled')
          : tr('admin.panel.extensions.js.summaryDisabled')) +
        tr('admin.panel.extensions.js.summaryDir') + (data.extensionsDir || '-') +
        tr('admin.panel.extensions.js.summaryConfig') + (data.configPath || '-');
      extensionsBody.appendChild(summary);

      const list = data.extensions || [];
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'hint';
        empty.textContent = tr('admin.panel.extensions.js.empty');
        extensionsBody.appendChild(empty);
        if (reloadExtensionsButton) reloadExtensionsButton.disabled = !data.enabled;
        return;
      }

      list.forEach(function (item) {
        const row = document.createElement('div');
        row.className = 'stats-row';
        row.style.alignItems = 'flex-start';
        const label = document.createElement('span');
        label.className = 'stats-label';
        label.textContent = item.id + (item.kind === 'builtin' ? tr('admin.panel.extensions.js.builtin') : '') + ' · ' + item.status;
        const value = document.createElement('span');
        value.className = 'stats-value';
        value.style.textAlign = 'right';
        value.textContent = item.basePath + (item.version ? ' · v' + item.version : '');
        if (item.status === 'failed' || item.error) value.style.color = 'var(--danger-color)';
        row.appendChild(label);
        row.appendChild(value);
        extensionsBody.appendChild(row);

        const detail = document.createElement('div');
        detail.className = 'hint';
        detail.style.marginTop = '-4px';
        detail.style.marginBottom = '10px';
        const parts = [];
        if (item.name) parts.push(item.name);
        if (item.description) parts.push(item.description);
        if (item.enabled === false) parts.push(tr('admin.panel.extensions.js.disabled'));
        if (item.loadedAt) parts.push(tr('admin.panel.extensions.js.loadedAt', { time: item.loadedAt }));
        if (item.lastReloadAt) parts.push(tr('admin.panel.extensions.js.lastReloadAt', { time: item.lastReloadAt }));
        if (item.error) parts.push(tr('admin.panel.extensions.js.error', { message: item.error }));
        detail.textContent = parts.join(' · ') || '-';
        if (item.error) detail.style.color = 'var(--danger-color)';
        extensionsBody.appendChild(detail);
      });

      if (reloadExtensionsButton) reloadExtensionsButton.disabled = !data.enabled;
    }

    async function loadExtensions() {
      try {
        const data = await adminFetch('/extensions');
        if (data) {
          renderExtensions(data);
          setMsg(extensionsMsg, '', null);
        }
      } catch (error) {
        setMsg(extensionsMsg, '[FAIL] ' + error.message, false);
      }
    }

    extensionsTab.addEventListener('click', function () {
      if (!extensionsLoaded) {
        extensionsLoaded = true;
        loadExtensions();
      }
    });

    if (refreshExtensionsButton) {
      refreshExtensionsButton.addEventListener('click', function () {
        loadExtensions();
      });
    }

    if (reloadExtensionsButton) {
      reloadExtensionsButton.addEventListener('click', async function () {
        setMsg(extensionsMsg, tr('admin.panel.extensions.js.reloading'), null);
        reloadExtensionsButton.disabled = true;
        try {
          const result = await adminFetch('/extensions/reload', { method: 'POST', body: {} });
          const failed = (result && result.failed) || [];
          const reloaded = (result && result.reloaded) || [];
          if (failed.length > 0) {
            setMsg(
              extensionsMsg,
              tr('admin.panel.extensions.js.reloadFailed', {
                reloaded: reloaded.length,
                failed: failed.length,
                details: failed.map(function (item) { return item.id + ' (' + item.error + ')'; }).join('; '),
              }),
              false
            );
          } else {
            setMsg(extensionsMsg, tr('admin.panel.extensions.js.reloaded', { count: reloaded.length }), true);
          }
          await loadExtensions();
        } catch (error) {
          setMsg(extensionsMsg, '[FAIL] ' + error.message, false);
          reloadExtensionsButton.disabled = false;
        }
      });
    }
  }

  // ---- 修改密码 ----
  const passwordForm = document.getElementById('password-form');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const msg = document.getElementById('password-msg');
      const currentInput = document.getElementById('password-current');
      const newInput = document.getElementById('password-new');
      const confirmInput = document.getElementById('password-confirm');

      if (newInput.value !== confirmInput.value) {
        setMsg(msg, tr('admin.panel.security.js.mismatch'), false);
        return;
      }

      setMsg(msg, tr('admin.panel.security.js.saving'), null);
      try {
        await adminFetch('/password', {
          method: 'POST',
          body: {
            currentPassword: currentInput.value,
            newPassword: newInput.value,
            confirmPassword: confirmInput.value,
          },
        });
        currentInput.value = '';
        newInput.value = '';
        confirmInput.value = '';
        setMsg(msg, tr('admin.panel.security.js.updated'), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
    });
  }

  // ---- 清理缓存 ----
  const clearCacheButton = document.getElementById('clear-cache');
  if (clearCacheButton) {
    clearCacheButton.addEventListener('click', async function () {
      const msg = document.getElementById('cache-msg');
      clearCacheButton.disabled = true;
      setMsg(msg, tr('admin.panel.security.clearCacheJs.clearing'), null);
      try {
        const data = await adminFetch('/cache/clear', { method: 'POST' });
        setMsg(msg, tr('admin.panel.security.clearCacheJs.cleared', {
          responses: data.clearedResponses,
          songs: data.clearedSongs,
        }), true);
      } catch (error) {
        setMsg(msg, '[FAIL] ' + error.message, false);
      }
      clearCacheButton.disabled = false;
    });
  }
})();
`;

/** 页面外壳，复用首页的终端风格 */
const pageShell = (
  c: Context,
  currentLocale: RequestLocale,
  title: string,
  body: string,
  script: string,
): string => `<!DOCTYPE html>
<html ${htmlLangAttributes(currentLocale)}>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d1117">
  <meta name="robots" content="noindex, nofollow">
  <title>${title}</title>
  <style>${PAGE_STYLE}</style>
</head>
<body>
${body}
  <div class="footer">
    © ${new Date().getFullYear()} <a href="https://github.com/Motues/PublicAPI" target="_blank">Public API</a>
    <br>
    <span style="opacity: 0.8; margin-top: 8px; display: inline-block;">
      ${escapeHtml(currentLocale.t('admin.footerNote'))}
    </span>
    <div class="footer-lang">${renderLanguageSwitcher(c, currentLocale)}</div>
  </div>
${renderClientI18nScript(currentLocale.code)}
${script ? `  <script>${script}</script>` : ''}
</body>
</html>`;

const passwordSourceLabel = (source: PasswordSource, tr: Translator): string => {
  switch (source) {
    case 'env-password':
      return tr('admin.passwordSources.envPassword');
    case 'env-hash':
      return tr('admin.passwordSources.envHash');
    case 'file':
      return 'data/config/admin.json';
    default:
      return tr('admin.passwordSources.unset');
  }
};

/** 登录视图 */
const loginView = (siteName: string, lockSeconds: number, tr: Translator): string => `
  <div class="box">
    <div class="box-title">${escapeHtml(tr('admin.login.boxTitle'))}</div>
    <div class="sys-header">
      <div class="sys-title">${siteName}</div>
      <div class="sys-desc">${escapeHtml(tr('admin.login.desc'))}</div>
    </div>
    <form id="login-form">
      <div class="field">
        <label class="stats-label" for="login-password">${escapeHtml(tr('admin.login.passwordLabel'))}</label>
        <input id="login-password" type="password" autocomplete="current-password" autofocus>
      </div>
      <div class="actions">
        <button class="btn primary" type="submit" id="login-submit">${escapeHtml(tr('admin.login.submit'))}</button>
        <span class="msg" id="login-msg">${lockSeconds > 0 ? escapeHtml(tr('admin.login.locked', { seconds: lockSeconds })) : ''}</span>
      </div>
    </form>
    <div class="hint">${escapeHtml(tr('admin.login.hint'))}</div>
  </div>
`;

/** 初始化密码视图（仅本机/内网） */
const setupView = (siteName: string, tr: Translator): string => `
  <div class="box">
    <div class="box-title">${escapeHtml(tr('admin.setup.boxTitle'))}</div>
    <div class="sys-header">
      <div class="sys-title">${siteName}</div>
      <div class="sys-desc">${escapeHtml(tr('admin.setup.desc'))}</div>
    </div>
    <div class="notice">
      ${escapeHtml(tr('admin.setup.noticeLine1', { file: 'data/config/admin.json' })).replace('data/config/admin.json', '<b>data/config/admin.json</b>')}<br>
      ${escapeHtml(tr('admin.setup.noticeLine2', { token: 'Admin setup token', env: 'ADMIN_SETUP_TOKEN' }))
        .replace('Admin setup token', '<b>Admin setup token</b>')
        .replace('ADMIN_SETUP_TOKEN', '<code>ADMIN_SETUP_TOKEN</code>')}
    </div>
    <form id="setup-form">
      <div class="field">
        <label class="stats-label" for="setup-token">${escapeHtml(tr('admin.setup.tokenLabel'))}</label>
        <input id="setup-token" type="text" autocomplete="off" spellcheck="false" autofocus>
      </div>
      <div class="field">
        <label class="stats-label" for="setup-password">${escapeHtml(tr('admin.setup.passwordLabel'))}</label>
        <input id="setup-password" type="password" autocomplete="new-password">
      </div>
      <div class="field">
        <label class="stats-label" for="setup-confirm">${escapeHtml(tr('admin.setup.confirmLabel'))}</label>
        <input id="setup-confirm" type="password" autocomplete="new-password">
      </div>
      <div class="actions">
        <button class="btn primary" type="submit" id="setup-submit">${escapeHtml(tr('admin.setup.submit'))}</button>
        <span class="msg" id="setup-msg"></span>
      </div>
    </form>
  </div>
`;

/** 未配置密码但来源不安全的提示视图 */
const setupBlockedView = (siteName: string, tr: Translator): string => `
  <div class="box">
    <div class="box-title">${escapeHtml(tr('admin.setupBlocked.boxTitle'))}</div>
    <div class="sys-header">
      <div class="sys-title">${siteName}</div>
      <div class="sys-desc">${escapeHtml(tr('admin.setupBlocked.desc'))}</div>
    </div>
    <div class="notice">
      ${escapeHtml(tr('admin.setupBlocked.notice'))}
    </div>
    <div class="field">
      <label class="stats-label">${escapeHtml(tr('admin.setupBlocked.envLabel'))}</label>
      <textarea rows="3" readonly>${escapeHtml(tr('admin.setupBlocked.sample'))}</textarea>
    </div>
    <div class="hint">
      ${escapeHtml(tr('admin.setupBlocked.hint'))}
    </div>
  </div>
`;

interface PanelOptions {
  site: { siteName: string; description: string[]; footer: string; emojiBaseUrl: string };
  services: unknown;
  meting: unknown;
  emoji: unknown;
  passwordSource: PasswordSource;
  passwordFromEnv: boolean;
  sessionTtlMinutes: number;
  stats: { total: number; today: number };
  system: { osName: string; nodeVersion: string };
  network: NetworkInfo;
}

/** 控制台视图 */
const panelView = (options: PanelOptions, tr: Translator): string => {
  const { site, passwordSource, passwordFromEnv, sessionTtlMinutes, stats, system, network } = options;

  const networkRows = network.settings.map((setting) => {
    const source = setting.source === '环境变量'
      ? tr('admin.panel.network.sourceEnv')
      : tr('admin.panel.network.sourceDefault');
    const value = setting.value === '（空）'
      ? tr('admin.panel.network.empty')
      : setting.value.startsWith('（空')
        ? tr('admin.panel.network.emptyDerived')
        : setting.value;
    const description = tr('admin.panel.network.settings.' + setting.key + '.description');
    return `
    <div class="stats-row">
      <span class="stats-label">${escapeHtml(setting.key)}</span>
      <span class="stats-value"><b>${escapeHtml(value)}</b> <small style="color: var(--subtle-color);">${escapeHtml(source)}</small></span>
    </div>
    <div class="hint" style="margin-top: -4px; margin-bottom: 10px;">${escapeHtml(description)}</div>`;
  }).join('');

  const networkWarnings = network.warningCodes.length > 0
    ? `<div class="notice" style="border-left-color: var(--danger-color); color: var(--danger-color);">
        ${network.warningCodes.map((code) => `<div>⚠ ${escapeHtml(tr('admin.panel.network.warnings.' + code))}</div>`).join('')}
      </div>`
    : '';

  const bootstrap = jsonForScript({
    site,
    services: options.services,
    meting: options.meting,
    emoji: options.emoji,
  });

  const securityBody = passwordFromEnv
    ? `<div class="notice">
        ${tr('admin.panel.security.envControlled', { source: escapeHtml(passwordSourceLabel(passwordSource, tr)) })}
       </div>`
    : `<form id="password-form">
        <div class="field">
          <label class="stats-label" for="password-current">${escapeHtml(tr('admin.panel.security.currentPassword'))}</label>
          <input id="password-current" type="password" autocomplete="current-password">
        </div>
        <div class="field">
          <label class="stats-label" for="password-new">${escapeHtml(tr('admin.panel.security.newPassword'))}</label>
          <input id="password-new" type="password" autocomplete="new-password">
        </div>
        <div class="field">
          <label class="stats-label" for="password-confirm">${escapeHtml(tr('admin.panel.security.confirmPassword'))}</label>
          <input id="password-confirm" type="password" autocomplete="new-password">
        </div>
        <div class="actions">
          <button class="btn primary" type="submit">${escapeHtml(tr('admin.panel.security.update'))}</button>
          <span class="msg" id="password-msg"></span>
        </div>
        <div class="hint">${escapeHtml(tr('admin.panel.security.hint'))}</div>
      </form>`;

  return `
  <div class="box">
    <div class="box-title">${escapeHtml(tr('admin.panel.boxTitle'))}</div>
    <div class="sys-header">
      <div class="sys-title">${escapeHtml(site.siteName || tr('admin.defaultSiteName'))}</div>
      <div class="sys-desc">${escapeHtml(tr('admin.panel.desc'))}</div>
    </div>
    <div>${escapeHtml(tr('admin.panel.authStatus'))} <span style="float:right; color: var(--success-color);">${escapeHtml(tr('admin.panel.authOk'))}</span></div>
    <div>${escapeHtml(tr('admin.panel.passwordSource'))} <span style="float:right">${escapeHtml(passwordSourceLabel(passwordSource, tr))}</span></div>
    <div>${escapeHtml(tr('admin.panel.sessionTtl'))} <span style="float:right">${escapeHtml(tr('admin.panel.sessionTtlValue', { minutes: sessionTtlMinutes }))}</span></div>
    <div class="stats-info">
      <div class="stats-row">
        <span class="stats-label">${escapeHtml(tr('admin.panel.totalRequests'))}</span>
        <span class="stats-value"><b>${stats.total}</b>${escapeHtml(tr('home.requestCountSuffix'))}</span>
      </div>
      <div class="stats-row">
        <span class="stats-label">${escapeHtml(tr('admin.panel.todayRequests'))}</span>
        <span class="stats-value"><b>${stats.today}</b>${escapeHtml(tr('home.requestCountSuffix'))}</span>
      </div>
      <div class="stats-row">
        <span class="stats-label">${escapeHtml(tr('admin.panel.os'))}</span>
        <span class="stats-value">${escapeHtml(system.osName)}</span>
      </div>
      <div class="stats-row">
        <span class="stats-label">${escapeHtml(tr('admin.panel.runtime'))}</span>
        <span class="stats-value">Node ${escapeHtml(system.nodeVersion)} / Hono</span>
      </div>
    </div>
    <div class="actions">
      <a class="btn" href="/" target="_blank">${escapeHtml(tr('admin.panel.viewHome'))}</a>
      <button class="btn danger" type="button" id="logout">${escapeHtml(tr('admin.panel.logout'))}</button>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" type="button" data-tab="site">${escapeHtml(tr('admin.panel.tabs.site'))}</button>
    <button class="tab" type="button" data-tab="services">${escapeHtml(tr('admin.panel.tabs.services'))}</button>
    <button class="tab" type="button" data-tab="meting">${escapeHtml(tr('admin.panel.tabs.meting'))}</button>
    <button class="tab" type="button" data-tab="emoji">${escapeHtml(tr('admin.panel.tabs.emoji'))}</button>
    <button class="tab" type="button" data-tab="extensions">${escapeHtml(tr('admin.panel.tabs.extensions'))}</button>
    <button class="tab" type="button" data-tab="analytics">${escapeHtml(tr('admin.panel.tabs.analytics'))}</button>
    <button class="tab" type="button" data-tab="network">${escapeHtml(tr('admin.panel.tabs.network'))}</button>
    <button class="tab" type="button" data-tab="security">${escapeHtml(tr('admin.panel.tabs.security'))}</button>
  </div>

  <div class="panel active" data-panel="site">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.site.boxTitle'))}</div>
      <form id="site-form">
        <div class="field">
          <label class="stats-label" for="site-name">${escapeHtml(tr('admin.panel.site.nameLabel'))}</label>
          <input id="site-name" type="text" maxlength="100" placeholder="Public API Server">
        </div>
        <div class="field">
          <label class="stats-label" for="site-description">${escapeHtml(tr('admin.panel.site.descriptionLabel'))}</label>
          <textarea id="site-description" rows="7" spellcheck="false" placeholder="A public API server for everyone."></textarea>
        </div>
        <div class="field">
          <label class="stats-label" for="site-footer">${escapeHtml(tr('admin.panel.site.footerLabel'))}</label>
          <input id="site-footer" type="text" maxlength="300" placeholder="${escapeHtml(tr('admin.panel.site.footerPlaceholder'))}">
        </div>
        <div class="actions">
          <button class="btn primary" type="submit">${escapeHtml(tr('admin.panel.site.save'))}</button>
          <span class="msg" id="site-msg"></span>
        </div>
      </form>
    </div>
  </div>

  <div class="panel" data-panel="services">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.services.boxTitle'))}</div>
      <div class="svc-head">
        <span>${escapeHtml(tr('admin.panel.services.name'))}</span>
        <span>${escapeHtml(tr('admin.panel.services.url'))}</span>
        <span>${escapeHtml(tr('admin.panel.services.status'))}</span>
        <span></span>
      </div>
      <div id="services-body"></div>
      <div class="actions">
        <button class="btn" type="button" id="add-service">${escapeHtml(tr('admin.panel.services.add'))}</button>
        <button class="btn primary" type="button" id="save-services">${escapeHtml(tr('admin.panel.services.save'))}</button>
        <span class="msg" id="services-msg"></span>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.services.hint'))}</div>
    </div>
  </div>

  <div class="panel" data-panel="meting">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.meting.boxTitle'))}</div>
      <div class="field">
        <label class="stats-label" for="meting-cookie">${escapeHtml(tr('admin.panel.meting.cookieLabel'))}</label>
        <textarea id="meting-cookie" rows="7" spellcheck="false" placeholder="MUSIC_U=...; __csrf=..."></textarea>
      </div>
      <div class="actions">
        <button class="btn primary" type="button" id="save-meting">${escapeHtml(tr('admin.panel.meting.save'))}</button>
        <button class="btn" type="button" id="clear-meting">${escapeHtml(tr('admin.panel.meting.clear'))}</button>
        <span class="msg" id="meting-msg"></span>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.meting.hint'))}</div>
    </div>
  </div>

  <div class="panel" data-panel="emoji">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.emoji.baseUrlTitle'))}</div>
      <div class="field">
        <label class="stats-label" for="emoji-base-url">${escapeHtml(tr('admin.panel.emoji.baseUrlLabel'))}</label>
        <input id="emoji-base-url" type="text" maxlength="500" placeholder="https://api.example.com">
      </div>
      <div class="actions">
        <button class="btn primary" type="button" id="save-emoji-base-url">${escapeHtml(tr('admin.panel.emoji.baseUrlSave'))}</button>
        <span class="msg" id="emoji-base-url-msg"></span>
      </div>
      <div class="hint">${tr('admin.panel.emoji.baseUrlHint')}</div>
    </div>
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.emoji.dataTitle'))}</div>
      <div class="notice">${tr('admin.panel.emoji.dataNotice')}</div>
      <div class="field">
        <label class="stats-label" for="emoji-editor">${escapeHtml(tr('admin.panel.emoji.editorLabel'))}</label>
        <textarea id="emoji-editor" rows="18" spellcheck="false"></textarea>
      </div>
      <div class="actions">
        <button class="btn" type="button" id="format-emoji">${escapeHtml(tr('admin.panel.emoji.format'))}</button>
        <button class="btn" type="button" id="reload-emoji">${escapeHtml(tr('admin.panel.emoji.reload'))}</button>
        <button class="btn primary" type="button" id="save-emoji">${escapeHtml(tr('admin.panel.emoji.save'))}</button>
        <span class="msg" id="emoji-msg"></span>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.emoji.hint'))}</div>
    </div>
  </div>

  <div class="panel" data-panel="extensions">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.extensions.boxTitle'))}</div>
      <div class="notice">${tr('admin.panel.extensions.notice')}</div>
      <div id="extensions-body"><div class="hint">${escapeHtml(tr('admin.panel.extensions.loading'))}</div></div>
      <div class="actions">
        <button class="btn" type="button" id="refresh-extensions">${escapeHtml(tr('admin.panel.extensions.refresh'))}</button>
        <button class="btn primary" type="button" id="reload-extensions">${escapeHtml(tr('admin.panel.extensions.reload'))}</button>
        <span class="msg" id="extensions-msg"></span>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.extensions.hint'))}</div>
    </div>
  </div>

  <div class="panel" data-panel="analytics">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.analytics.boxTitle'))}</div>
      <div class="notice">${tr('admin.panel.analytics.notice')}</div>
      <div class="stat-cards">
        <div class="stat-card">
          <div class="stat-card-label">${escapeHtml(tr('admin.panel.analytics.today'))}</div>
          <div class="stat-card-value" id="stat-today">-</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${escapeHtml(tr('admin.panel.analytics.total'))}</div>
          <div class="stat-card-value" id="stat-total">-</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${escapeHtml(tr('admin.panel.analytics.lastMinute'))}</div>
          <div class="stat-card-value" id="stat-qps">-</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${escapeHtml(tr('admin.panel.analytics.uptime'))}</div>
          <div class="stat-card-value" id="stat-uptime">-</div>
        </div>
      </div>
      <div class="actions">
        <span class="stats-label">${escapeHtml(tr('admin.panel.analytics.rangeLabel'))}</span>
        <button class="btn range" type="button" data-days="7">${escapeHtml(tr('admin.panel.analytics.range7'))}</button>
        <button class="btn range active" type="button" data-days="30">${escapeHtml(tr('admin.panel.analytics.range30'))}</button>
        <button class="btn range" type="button" data-days="90">${escapeHtml(tr('admin.panel.analytics.range90'))}</button>
        <button class="btn" type="button" id="refresh-analytics">${escapeHtml(tr('admin.panel.analytics.refresh'))}</button>
        <span class="msg" id="analytics-msg"></span>
      </div>
      <div class="field">
        <span class="stats-label">${escapeHtml(tr('admin.panel.analytics.trend'))}</span>
        <div class="chart" id="trend-chart"><div class="chart-empty">${escapeHtml(tr('admin.panel.analytics.chartEmpty'))}</div></div>
      </div>
      <div class="field">
        <span class="stats-label">${escapeHtml(tr('admin.panel.analytics.endpoints'))}</span>
        <div id="endpoint-chart"><div class="chart-empty">${escapeHtml(tr('admin.panel.analytics.chartEmpty'))}</div></div>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.analytics.hint'))}</div>
    </div>
  </div>

  <div class="panel" data-panel="network">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.network.boxTitle'))}</div>
      <div class="notice">${tr('admin.panel.network.notice')}</div>
      ${networkWarnings}
      ${networkRows}
      <div class="hint">${tr('admin.panel.network.hint')}</div>
    </div>
  </div>

  <div class="panel" data-panel="security">
    <div class="box">
      <div class="box-title">${escapeHtml(tr('admin.panel.security.boxTitle'))}</div>
      ${securityBody}
      <hr>
      <div class="actions">
        <button class="btn" type="button" id="clear-cache">${escapeHtml(tr('admin.panel.security.clearCache'))}</button>
        <span class="msg" id="cache-msg"></span>
      </div>
      <div class="hint">${escapeHtml(tr('admin.panel.security.clearCacheHint'))}</div>
    </div>
  </div>

  <script type="application/json" id="bootstrap">${bootstrap}</script>
`;
};

export const adminPage = async (c: Context) => {
  const currentLocale = resolveRequestLocale(c);
  const tr = currentLocale.t;
  const siteConfig = loadSiteConfig();
  const siteName = escapeHtml(siteConfig.siteName || tr('admin.defaultSiteName'));
  const passwordSource = getPasswordSource();

  // 管理后台页面不缓存
  c.header('Cache-Control', 'no-store');

  if (isAuthenticated(c)) {
    const stats = await getStats();
    const system = getSystemInfo();

    return c.html(pageShell(c, currentLocale, tr('admin.titles.admin', { site: siteName }), panelView({
      site: {
        siteName: siteConfig.siteName,
        description: siteConfig.description,
        footer: siteConfig.footer,
        emojiBaseUrl: siteConfig.emojiBaseUrl,
      },
      services: loadServices(),
      meting: getMetingCookieStatus(),
      emoji: loadEmojiData(),
      passwordSource,
      passwordFromEnv: isPasswordFromEnv(),
      sessionTtlMinutes: getSessionTtlMinutes(),
      stats,
      system: { osName: system.osName, nodeVersion: system.nodeVersion },
      network: getNetworkInfo(),
    }, tr), PANEL_SCRIPT));
  }

  if (passwordSource === 'unset') {
    if (canUseSetupPage(c)) {
      // 确保随机令牌已生成并打印到日志，管理员需要它才能完成初始化
      getSetupToken();
      return c.html(pageShell(
        c,
        currentLocale,
        tr('admin.titles.setup', { site: siteName }),
        setupView(siteName, tr),
        SETUP_SCRIPT
      ));
    }

    return c.html(pageShell(
      c,
      currentLocale,
      tr('admin.titles.setup', { site: siteName }),
      setupBlockedView(siteName, tr),
      ''
    ));
  }

  return c.html(pageShell(
    c,
    currentLocale,
    tr('admin.titles.admin', { site: siteName }),
    loginView(siteName, getLoginLockStatus(c).retryAfterSeconds, tr),
    LOGIN_SCRIPT
  ));
};
