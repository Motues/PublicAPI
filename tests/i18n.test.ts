import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import vm from 'node:vm';

const tempRoot = mkdtempSync(join(tmpdir(), 'publicapi-i18n-test-'));

process.env.DATA_DIR = join(tempRoot, 'data');
process.env.ADMIN_PASSWORD = 'test-password-123';
process.env.ADMIN_SESSION_TTL = '999999';
process.env.LOG_LEVEL = 'error';
process.env.ALLOW_ORIGIN = '';
process.env.TRUST_PROXY = 'false';
process.env.TRUSTED_PROXIES = '';
process.env.TRUST_CLOUDFLARE = 'false';
process.env.PUBLIC_ORIGIN = '';

const { createI18n } = await import('../src/i18n/core.ts');
const { i18n } = await import('../src/i18n/index.ts');
const { renderClientI18nScript } = await import('../src/i18n/client.ts');
const { createApp } = await import('../src/app.ts');
const { shutdownStats } = await import('../src/utils/middleware/counter.ts');

const app = createApp();

const flattenKeys = (messages: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(messages).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [prefix + key]
      : flattenKeys(value as Record<string, unknown>, prefix + key + '.')
  );

test('自研 i18n：注册语言、插值、缺失键回退与语言匹配', () => {
  const custom = createI18n({
    defaultLocale: 'zh-CN',
    bundles: [
      {
        code: 'zh-CN',
        name: '简体中文',
        messages: {
          common: { hello: '你好，{name}', only: '仅默认' },
        },
      },
      {
        code: 'en',
        name: 'English',
        htmlLang: 'en',
        messages: {
          common: { hello: 'Hello, {name}' },
        },
      },
      {
        code: 'ja',
        name: '日本語',
        messages: {},
      },
    ],
  });

  assert.equal(custom.t('en', 'common.hello', { name: 'Ada' }), 'Hello, Ada');
  assert.equal(custom.t('ja', 'common.hello', { name: 'Ada' }), '你好，Ada');
  assert.equal(custom.t('en', 'common.only'), '仅默认');
  assert.equal(custom.t('en', 'missing.key'), 'missing.key');
  assert.equal(custom.t('en', 'common.hello'), 'Hello, {name}');
  assert.equal(custom.matchLocale('en-US')?.code, 'en');
  assert.equal(custom.matchLocale('zh_CN')?.code, 'zh-CN');
  assert.equal(custom.matchLocale('ja-JP')?.code, 'ja');
  assert.equal(custom.matchLocale('fr'), undefined);
  assert.equal(custom.resolveLocale('fr').code, 'zh-CN');
  assert.equal(custom.locales.find((item) => item.code === 'en')?.htmlLang, 'en');
  assert.equal(custom.locales.find((item) => item.code === 'zh-CN')?.htmlLang, 'zh-CN');
  assert.deepEqual(custom.parseAcceptLanguage('en;q=0.5, zh-CN;q=0.9, ja;q=0'), ['zh-CN', 'en']);
  assert.equal(custom.detectFromAcceptLanguage('fr-FR, ja;q=0.8, en;q=0.5')?.code, 'ja');
});

test('内置中英文词典键集完整且支持参数插值', () => {
  const zhKeys = flattenKeys(i18n.getMessages('zh-CN'));
  const enKeys = new Set(flattenKeys(i18n.getMessages('en')));
  assert.equal(zhKeys.length > 150, true);
  assert.deepEqual(zhKeys.filter((key) => !enKeys.has(key)), []);
  assert.equal(
    i18n.t('en', 'admin.login.locked', { seconds: 5 }),
    '[LOCKED] Too many failed attempts. Try again in 5 seconds'
  );
  assert.equal(
    i18n.t('zh-CN', 'admin.login.locked', { seconds: 5 }),
    '[LOCKED] 失败次数过多，请在 5 秒后重试'
  );
});

test('浏览器端 i18n 运行时与服务器端规则一致', () => {
  const script = renderClientI18nScript('en');
  assert.equal(script.includes('</script><'), false);
  const code = script.replace(/^<script>/, '').replace(/<\/script>$/, '');
  const sandbox = { window: {} as Record<string, unknown> };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const runtime = sandbox.window.__i18n as {
    locale: string;
    t: (key: string, params?: Record<string, string | number>) => string;
  };
  assert.equal(runtime.locale, 'en');
  assert.equal(
    runtime.t('admin.login.locked', { seconds: 3 }),
    '[LOCKED] Too many failed attempts. Try again in 3 seconds'
  );
  assert.equal(runtime.t('admin.panel.analytics.js.count', { count: 42 }), '42 req');
});

test('首页默认中文，?lang=en 切换为英文并写入语言 Cookie', async () => {
  const zh = await app.request('/');
  assert.equal(zh.status, 200);
  const zhHtml = await zh.text();
  assert.match(zhHtml, /<html lang="zh-CN" dir="ltr">/);
  assert.equal(zhHtml.includes('系统信息'), true);
  assert.equal(zhHtml.includes('href="/?lang=en"'), true);
  assert.equal(zh.headers.get('content-language'), 'zh-CN');
  assert.match(zh.headers.get('vary') ?? '', /Accept-Language/);

  const en = await app.request('/?lang=en');
  assert.equal(en.status, 200);
  const enHtml = await en.text();
  assert.match(enHtml, /<html lang="en" dir="ltr">/);
  assert.equal(enHtml.includes('System Info'), true);
  assert.equal(enHtml.includes('系统信息'), false);
  assert.equal(enHtml.includes('href="/?lang=zh-CN"'), true);
  assert.equal(en.headers.get('content-language'), 'en');
  assert.match(en.headers.get('set-cookie') ?? '', /lang=en/);
});

test('语言检测优先级：查询参数 > Cookie > Accept-Language，非法参数安全回退', async () => {
  const cookie = await app.request('/', {
    headers: { cookie: 'lang=en', 'accept-language': 'zh-CN' },
  });
  assert.equal((await cookie.text()).includes('System Info'), true);

  const query = await app.request('/?lang=zh-CN', {
    headers: { cookie: 'lang=en', 'accept-language': 'en-US' },
  });
  const queryHtml = await query.text();
  assert.equal(queryHtml.includes('系统信息'), true);
  assert.match(query.headers.get('set-cookie') ?? '', /lang=zh-CN/);

  const header = await app.request('/', {
    headers: { 'accept-language': 'zh-CN;q=0.4, en-US;q=0.9' },
  });
  assert.equal((await header.text()).includes('System Info'), true);

  const invalid = await app.request('/?lang=fr', { headers: { cookie: 'lang=en' } });
  assert.equal((await invalid.text()).includes('System Info'), true);
  assert.equal(invalid.headers.get('set-cookie'), null);
});

test('文档按当前语言加载 Markdown，并改写语言切换链接', async () => {
  const en = await app.request('/docs/meting?lang=en');
  const enHtml = await en.text();
  assert.equal(enHtml.includes('<h2>Parameters</h2>'), true);
  assert.equal(enHtml.includes('<h2>参数说明</h2>'), false);
  assert.equal(enHtml.includes('href="/docs/meting?lang=zh-CN"'), true);
  assert.equal(enHtml.includes('← Back to terminal'), true);
  assert.match(enHtml, /<html lang="en" dir="ltr">/);

  const zh = await app.request('/docs/meting?lang=zh-CN');
  const zhHtml = await zh.text();
  assert.equal(zhHtml.includes('<h2>参数说明</h2>'), true);
  assert.equal(zhHtml.includes('href="/docs/meting?lang=en"'), true);
  assert.equal(zhHtml.includes('← 返回系统终端'), true);
  assert.match(zhHtml, /<html lang="zh-CN" dir="ltr">/);

  const persisted = await app.request('/docs/meting', {
    headers: { cookie: 'lang=en' },
  });
  assert.equal((await persisted.text()).includes('<h2>Parameters</h2>'), true);
});

test('文档 404 页面跟随语言', async () => {
  const en = await app.request('/docs/not-found?lang=en');
  assert.equal(en.status, 404);
  const enHtml = await en.text();
  assert.equal(enHtml.includes('No documentation found'), true);
  assert.equal(enHtml.includes('Back to home'), true);
  assert.equal(enHtml.includes('lang="en"'), true);

  const zh = await app.request('/docs/not-found?lang=zh-CN');
  assert.equal(zh.status, 404);
  const zhHtml = await zh.text();
  assert.equal(zhHtml.includes('找不到名为'), true);
  assert.equal(zhHtml.includes('返回首页'), true);
});

test('管理后台登录页、前端运行时与 API 错误支持英文', async () => {
  const page = await app.request('/admin?lang=en');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.equal(html.includes('Administrator password'), true);
  assert.equal(html.includes('Sign in'), true);
  assert.equal(html.includes('href="/admin?lang=zh-CN"'), true);
  assert.equal(html.includes('window.__i18n'), true);
  assert.match(page.headers.get('set-cookie') ?? '', /lang=en/);

  const unauthorized = await app.request('/admin/api/config', {
    headers: { 'accept-language': 'en' },
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(
    (await unauthorized.json() as { error: string }).error,
    'Not signed in or session expired'
  );

  const badLogin = await app.request('/admin/api/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-admin-request': '1',
      'accept-language': 'en',
    },
    body: JSON.stringify({ password: 'wrong-password' }),
  });
  assert.equal(badLogin.status, 401);
  assert.equal((await badLogin.json() as { error: string }).error, 'Incorrect password');
});

after(async () => {
  await shutdownStats();
  rmSync(tempRoot, { recursive: true, force: true });
});
