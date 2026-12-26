import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { Hono } from 'hono';

const tempRoot = mkdtempSync(join(tmpdir(), 'publicapi-extensions-test-'));

process.env.DATA_DIR = join(tempRoot, 'data');
process.env.EXTENSIONS = 'open';
process.env.EXTENSIONS_DIR = join(tempRoot, 'data', 'extensions');
process.env.LOG_LEVEL = 'error';
process.env.LOG_ACCESS_HOST = 'false';
process.env.LOG_ACCESS_IP = 'false';
process.env.TRUST_PROXY = 'false';
process.env.TRUSTED_PROXIES = '';
process.env.TRUST_CLOUDFLARE = 'false';
process.env.PUBLIC_ORIGIN = '';
process.env.ALLOW_ORIGIN = '';
process.env.MUSIC = 'open';
process.env.AVATAR = 'open';
process.env.EMOJI = 'open';
process.env.ADMIN_PASSWORD = 'test-password-123';
process.env.ADMIN_SESSION_TTL = '999999';

const { ExtensionManager, extensionManager } = await import('../src/extensions/manager.ts');
const { createExtensionDispatchMiddleware } = await import('../src/extensions/runtime.ts');
const { createApp } = await import('../src/app.ts');
const { getAnalytics, shutdownStats } = await import('../src/utils/middleware/counter.ts');
const { getClientIP } = await import('../src/utils/ip.ts');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const waitFor = async <T>(fn: () => Promise<T | undefined | false>, timeoutMs = 3000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(25);
  }
  throw lastError ?? new Error('waitFor timeout');
};

const makeCaseDirs = () => {
  const root = mkdtempSync(join(tempRoot, 'case-'));
  mkdirSync(join(root, 'extensions'), { recursive: true });
  mkdirSync(join(root, 'config'), { recursive: true });
  return root;
};

const writeExtension = (root: string, id: string, code: string): void => {
  const dir = join(root, 'extensions', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.mjs'), code);
};

const createManager = (
  root: string,
  overrides: Partial<ConstructorParameters<typeof ExtensionManager>[0]> = {}
) => new ExtensionManager({
  enabled: true,
  extensionsDir: join(root, 'extensions'),
  configDir: join(root, 'config'),
  watch: false,
  debounceMs: 25,
  registerBuiltins: false,
  ...overrides,
});

const buildTestApp = (manager: InstanceType<typeof ExtensionManager>) => {
  const app = new Hono();
  app.use('*', createExtensionDispatchMiddleware(manager));
  app.notFound((c) => c.json({ notFound: true }, 404));
  return app;
};

const simpleExtension = (version: number): string => `
export default {
  apiVersion: 1,
  name: 'Demo API',
  description: 'test extension',
  version: '1.0.0',
  defaults: {
    rateLimit: { maxRequests: 5, windowMs: 60000 },
    cache: { ttlSeconds: 60, max: 10 },
  },
  create() {
    let hits = 0;
    return {
      fetch(request) {
        hits += 1;
        const url = new URL(request.url);
        return Response.json({ v: ${version}, path: url.pathname, q: url.searchParams.get('q'), hits });
      },
    };
  },
};
`;

test('扩展加载、路径剥离、统一中间件与响应缓存', async () => {
  const root = makeCaseDirs();
  writeExtension(root, 'hello', `
export default {
  apiVersion: 1,
  name: 'Hello API',
  description: 'greeting',
  version: '1.2.3',
  defaults: {
    rateLimit: { maxRequests: 5, windowMs: 60000 },
    cache: { ttlSeconds: 60, max: 10 },
  },
  create(ctx) {
    let hits = 0;
    return {
      fetch(request, requestContext) {
        hits += 1;
        const url = new URL(request.url);
        return Response.json({
          path: url.pathname,
          q: url.searchParams.get('q'),
          hits,
          id: requestContext.extensionId,
          basePath: requestContext.basePath,
          ctxId: ctx.extensionId,
        });
      },
    };
  },
};
`);

  const manager = createManager(root);
  await manager.start();
  try {
    const app = buildTestApp(manager);

    const first = await app.request('/hello/ping?q=1');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-ratelimit-limit'), '5');
    assert.equal(first.headers.get('x-cache'), 'MISS');
    const firstBody = await first.json() as Record<string, unknown>;
    assert.deepEqual(firstBody, {
      path: '/ping',
      q: '1',
      hits: 1,
      id: 'hello',
      basePath: '/hello',
      ctxId: 'hello',
    });

    const second = await app.request('/hello/ping?q=1');
    assert.equal(second.headers.get('x-cache'), 'HIT');
    const secondBody = await second.json() as Record<string, unknown>;
    assert.equal(secondBody.hits, 1);

    const third = await app.request('/hello/ping?q=2');
    assert.equal(third.headers.get('x-cache'), 'MISS');
    const thirdBody = await third.json() as Record<string, unknown>;
    assert.equal(thirdBody.hits, 2);
    assert.equal(thirdBody.path, '/ping');

    const rootPath = await app.request('/hello');
    assert.equal(rootPath.status, 200);
    assert.equal((await rootPath.json() as { path: string }).path, '/');

    const fallback = await app.request('/elsewhere');
    assert.equal(fallback.status, 404);

    const status = manager.getStatus();
    const record = status.extensions.find((item) => item.id === 'hello');
    assert.equal(record?.status, 'loaded');
    assert.equal(record?.basePath, '/hello');
    assert.equal(record?.name, 'Hello API');
    assert.equal(record?.version, '1.2.3');
    assert.equal(record?.rateLimit?.maxRequests, 5);
    assert.equal(record?.cache?.max, 10);
  } finally {
    await manager.stop();
  }
});

test('热重载成功、失败保留旧版本、禁用/启用、改名与删除', async () => {
  const root = makeCaseDirs();
  writeExtension(root, 'demo', simpleExtension(1));
  const manager = createManager(root);
  await manager.start();
  try {
    const app = buildTestApp(manager);
    const getVersion = async (path = '/demo/') => {
      const res = await app.request(path);
      return res.status === 200 ? (await res.json() as { v: number }).v : res.status;
    };

    assert.equal(await getVersion(), 1);

    writeExtension(root, 'demo', simpleExtension(2));
    await manager.syncNow();
    assert.equal(await getVersion(), 2);

    // 语法/初始化失败：保留旧版本
    writeExtension(root, 'demo', 'export default { apiVersion: 1, create() { throw new Error("boom"); } };');
    const failedResult = await manager.syncNow();
    assert.equal(failedResult.failed[0]?.id, 'demo');
    assert.equal(await getVersion(), 2);
    const failedStatus = manager.getStatus().extensions.find((item) => item.id === 'demo');
    assert.equal(failedStatus?.status, 'loaded');
    assert.equal(failedStatus?.error !== undefined, true);

    // 修复后自动恢复加载
    writeExtension(root, 'demo', simpleExtension(3));
    await manager.syncNow();
    assert.equal(await getVersion(), 3);
    assert.equal(manager.getStatus().extensions.find((item) => item.id === 'demo')?.error, undefined);

    // 配置禁用 + 改路径
    const configPath = join(root, 'config', 'extensions.json');
    writeFileSync(configPath, JSON.stringify({ demo: { enabled: false } }));
    await manager.syncNow();
    assert.equal(await getVersion(), 404);
    const disabled = manager.getStatus().extensions.find((item) => item.id === 'demo');
    assert.equal(disabled?.status, 'disabled');
    assert.equal(disabled?.enabled, false);

    // 重新启用并修改 basePath（配置变化触发重新加载）
    writeFileSync(configPath, JSON.stringify({ demo: { enabled: true, basePath: '/renamed' } }));
    await manager.syncNow();
    assert.equal(await getVersion('/renamed/'), 3);
    assert.equal(await getVersion('/demo/'), 404);

    // 删除目录后卸载
    rmSync(join(root, 'extensions', 'demo'), { recursive: true, force: true });
    await manager.syncNow();
    assert.equal(await getVersion('/renamed/'), 404);
    assert.equal(manager.getStatus().extensions.some((item) => item.id === 'demo'), false);
  } finally {
    await manager.stop();
  }
});

test('保留路径、保留 id、重复 basePath 与非法 apiVersion 均被拒绝', async () => {
  const root = makeCaseDirs();
  writeExtension(root, 'badpath', `export default { apiVersion: 1, defaults: { basePath: '/admin' }, create() { return { fetch() { return new Response('bad'); } }; } };`);
  writeExtension(root, 'a', `export default { apiVersion: 1, defaults: { basePath: '/same' }, create() { return { fetch() { return Response.json({ id: 'a' }); } }; } };`);
  writeExtension(root, 'b', `export default { apiVersion: 1, defaults: { basePath: '/same' }, create() { return { fetch() { return Response.json({ id: 'b' }); } }; } };`);
  writeExtension(root, 'badversion', `export default { apiVersion: 2, create() { return { fetch() { return new Response('x'); } }; } };`);
  writeExtension(root, 'music', `export default { apiVersion: 1, create() { return { fetch() { return new Response('x'); } }; } };`);
  writeExtension(root, 'badconfig', `export default { apiVersion: 1, create() { return { fetch() { return Response.json({ id: 'badconfig' }); } }; } };`);
  writeFileSync(join(root, 'config', 'extensions.json'), JSON.stringify({
    // basePath 命中宿主保留路径、rateLimit 非法：两个字段应被忽略并回退到默认值
    badconfig: { basePath: '/admin', rateLimit: { maxRequests: -1 } },
  }));

  const manager = createManager(root);
  await manager.start();
  try {
    const status = manager.getStatus().extensions;
    const byId = (id: string) => status.find((item) => item.id === id);

    assert.equal(byId('badpath')?.status, 'failed');
    assert.equal(byId('badpath')?.error?.includes('保留'), true);
    assert.equal(byId('badversion')?.status, 'failed');
    assert.equal(byId('badversion')?.error?.includes('apiVersion'), true);
    assert.equal(byId('music'), undefined);

    const loaded = status.filter((item) => item.status === 'loaded').map((item) => item.id).sort();
    assert.deepEqual(loaded, ['a', 'badconfig']);
    assert.equal(byId('b')?.status, 'failed');
    assert.equal(byId('b')?.error?.includes('冲突'), true);

    // 非法的 basePath / rateLimit 配置字段被忽略，回退到模块默认与默认限流
    assert.equal(byId('badconfig')?.basePath, '/badconfig');
    assert.equal(byId('badconfig')?.rateLimit?.maxRequests, 600);

    const app = buildTestApp(manager);
    assert.equal((await app.request('/same/a')).status, 200);
    assert.equal((await app.request('/badconfig')).status, 200);
  } finally {
    await manager.stop();
  }
});

test('在途请求排空后才调用旧版本 dispose', async () => {
  const root = makeCaseDirs();
  const slowModule = `export default {
    apiVersion: 1,
    create() {
      return {
        async fetch() {
          globalThis.__slowExtension.started();
          await globalThis.__slowExtension.wait;
          return Response.json({ v: 1 });
        },
      };
    },
    dispose() {
      globalThis.__slowExtension.disposed += 1;
    },
  };`;
  const fastModule = `export default {
    apiVersion: 1,
    create() {
      return { fetch() { return Response.json({ v: 2 }); } };
    },
    dispose() {
      globalThis.__slowExtension.disposed += 1;
    },
  };`;

  let resolveStarted: (() => void) | undefined;
  let resolveWait: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  const state = {
    started: () => resolveStarted?.(),
    wait: new Promise<void>((resolve) => {
      resolveWait = resolve;
    }),
    disposed: 0,
  };
  (globalThis as any).__slowExtension = state;

  writeExtension(root, 'slow', slowModule);
  const manager = createManager(root);
  await manager.start();
  try {
    const app = buildTestApp(manager);
    const pending = app.request('/slow/');
    await Promise.race([
      started,
      sleep(1500).then(() => { throw new Error('等待慢请求启动超时'); }),
    ]);

    writeExtension(root, 'slow', fastModule);
    await manager.syncNow();
    assert.equal(state.disposed, 0);

    resolveWait?.();
    const oldResponse = await pending;
    assert.equal((await oldResponse.json() as { v: number }).v, 1);

    await waitFor(async () => state.disposed === 1);
    assert.equal(state.disposed, 1);

    const fresh = await app.request('/slow/');
    assert.equal((await fresh.json() as { v: number }).v, 2);
  } finally {
    await manager.stop();
    delete (globalThis as any).__slowExtension;
  }
});

test('文件监听与配置热重载自动生效', async () => {
  const root = makeCaseDirs();
  writeExtension(root, 'auto', simpleExtension(1));
  const manager = createManager(root, { watch: true, debounceMs: 25 });
  await manager.start();
  try {
    const app = buildTestApp(manager);
    const getVersion = async (path = '/auto/') => {
      const res = await app.request(path);
      return res.status === 200 ? (await res.json() as { v: number }).v : 0;
    };

    assert.equal(await getVersion(), 1);

    writeExtension(root, 'auto', simpleExtension(2));
    assert.equal(await waitFor(async () => (await getVersion()) === 2), true);

    writeFileSync(join(root, 'config', 'extensions.json'), JSON.stringify({ auto: { basePath: '/auto2' } }));
    assert.equal(await waitFor(async () => (await getVersion('/auto2/')) === 2), true);
    assert.equal(await getVersion('/auto/'), 0);
  } finally {
    await manager.stop();
  }
});

test('内置 music/avatar/emoji 通过扩展运行时保持兼容', async () => {
  const app = createApp();

  const music = await app.request('/music', { headers: { origin: 'https://example.com' } });
  assert.equal(music.status, 400);
  assert.equal(music.headers.get('x-ratelimit-limit'), '600');
  assert.equal(music.headers.get('access-control-allow-origin'), '*');
  assert.equal(music.headers.get('x-frame-options'), 'DENY');
  assert.equal((await music.json() as { error: string }).error, 'id is a required parameter');

  const avatar = await app.request('/avatar?name=test&mode=generate');
  assert.equal(avatar.status, 200);
  assert.equal(avatar.headers.get('content-type')?.includes('image/svg+xml'), true);
  assert.equal(avatar.headers.get('x-cache'), 'MISS');
  assert.equal(avatar.headers.get('cache-control'), 'public, max-age=86400');
  const avatarBody = await avatar.text();
  assert.equal(avatarBody.startsWith('<svg'), true);

  const avatarHit = await app.request('/avatar?name=test&mode=generate');
  assert.equal(avatarHit.headers.get('x-cache'), 'HIT');
  assert.equal(avatarHit.headers.get('cache-control'), 'public, max-age=86400');

  const emoji = await app.request('/emoji/owo.json');
  assert.equal(emoji.status, 200);
  assert.equal(emoji.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(emoji.headers.get('x-cache'), 'MISS');
  const emojiHit = await app.request('/emoji/owo.json');
  assert.equal(emojiHit.headers.get('x-cache'), 'HIT');
  assert.equal(emojiHit.headers.get('cache-control'), 'public, max-age=3600');

  const analytics = getAnalytics(1);
  const endpointNames = analytics.endpoints.map((item) => item.name);
  assert.equal(endpointNames.includes('music'), true);
  assert.equal(endpointNames.includes('avatar'), true);
  assert.equal(endpointNames.includes('emoji'), true);
});

test('管理后台扩展接口鉴权、状态查询与手动重载', async () => {
  const extDir = join(process.env.EXTENSIONS_DIR!, 'hello');
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, 'index.mjs'), simpleExtension(1));

  await extensionManager.start();
  const app = createApp();

  const unauthorized = await app.request('/admin/api/extensions');
  assert.equal(unauthorized.status, 401);

  const login = await app.request('/admin/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-request': '1' },
    body: JSON.stringify({ password: 'test-password-123' }),
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  assert.equal(cookie.startsWith('public_api_admin_session='), true);

  const statusRes = await app.request('/admin/api/extensions', { headers: { cookie } });
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json() as {
    enabled: boolean;
    extensions: Array<{ id: string; kind: string; status: string }>;
  };
  assert.equal(status.enabled, true);
  assert.equal(status.extensions.some((item) => item.id === 'hello' && item.kind === 'external' && item.status === 'loaded'), true);
  assert.equal(status.extensions.some((item) => item.id === 'music' && item.kind === 'builtin' && item.status === 'loaded'), true);

  const reload = await app.request('/admin/api/extensions/reload', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-admin-request': '1' },
    body: JSON.stringify({ id: 'hello' }),
  });
  assert.equal(reload.status, 200);
  const reloadBody = await reload.json() as { ok: boolean; reloaded: string[]; failed: unknown[] };
  assert.equal(reloadBody.ok, true);
  assert.deepEqual(reloadBody.reloaded, ['hello']);
  assert.deepEqual(reloadBody.failed, []);

  const reloadBuiltin = await app.request('/admin/api/extensions/reload', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-admin-request': '1' },
    body: JSON.stringify({ id: 'music' }),
  });
  assert.equal(reloadBuiltin.status, 400);

  const reloadUnknown = await app.request('/admin/api/extensions/reload', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-admin-request': '1' },
    body: JSON.stringify({ id: 'missing' }),
  });
  assert.equal(reloadUnknown.status, 404);

  const page = await app.request('/admin', { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.equal((await page.text()).includes('data-tab="extensions"'), true);

  const extensionResponse = await app.request('/hello/ping');
  assert.equal(extensionResponse.status, 200);
});

test('扩展分发保留 socket 环境以便识别客户端 IP', async () => {
  const sub = new Hono();
  sub.get('/whoami', (c) => c.json({ ip: getClientIP(c) }));

  const app = new Hono();
  app.use('*', createExtensionDispatchMiddleware({
    match: (path) => (path === '/whoami' ? { app: sub } : undefined),
  }));

  const res = await app.fetch(new Request('http://example.test/whoami'), {
    incoming: { socket: { remoteAddress: '203.0.113.9', remotePort: 12345, remoteFamily: 'IPv4' } },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ip: '203.0.113.9' });
});

after(async () => {
  await extensionManager.stop();
  await shutdownStats();
  rmSync(tempRoot, { recursive: true, force: true });
});
