# API 扩展（热重载）

> [English](./README.md) | **简体中文**

PublicAPI 支持把第三方 API 服务以「扩展」的形式挂载到主服务中：把扩展模块放进指定目录，设置 `EXTENSIONS=open` 后即可自动加载；新增、修改、删除扩展文件或修改扩展配置后无需重启进程即可生效。

> **安全提示**：扩展代码运行在与主服务相同的 Node.js 进程内，拥有与服务相同的权限（可读写数据目录、读取环境变量、发起网络请求等）。请只放置你信任的代码，不要允许不可信用户向扩展目录写入文件。当前不支持多租户沙箱隔离。

## 快速开始

1. 在环境变量中启用扩展机制（默认关闭）：

```bash
EXTENSIONS=open
# 可选：扩展目录，默认 <DATA_DIR>/extensions（容器内默认 /app/data/extensions）
# EXTENSIONS_DIR=./data/extensions
```

2. 创建一个扩展目录，例如 `data/extensions/hello/`，放入入口文件 `index.mjs`（或 `index.js`）：

```js
export default {
  apiVersion: 1,
  name: 'Hello API',
  description: '示例扩展',
  version: '1.0.0',
  defaults: {
    basePath: '/hello',
    rateLimit: { maxRequests: 120, windowMs: 60 * 1000 },
    cache: { ttlSeconds: 60, max: 100 },
  },
  create(ctx) {
    return {
      async fetch(request, requestContext) {
        const url = new URL(request.url); // 路径已剥离 basePath
        if (url.pathname === '/ping') {
          return Response.json({ ok: true, name: url.searchParams.get('name') || 'world' });
        }
        return new Response('Not Found', { status: 404 });
      },
    };
  },
  dispose() {
    // 清理定时器/连接等资源
  },
};
```

3. 请求 `GET /hello/ping?name=test`，返回 `{"ok":true,"name":"test"}`。

完整示例见仓库 `doc/extensions/example/index.mjs`（Docker 镜像中位于 `/app/doc/extensions/example/index.mjs`）。

## 入口文件与模块格式

- 每个扩展一个目录：`<EXTENSIONS_DIR>/<id>/`，`id` 即扩展标识。
- 入口文件名支持 `index.mjs` 与 `index.js`；两者同时存在时优先使用 `index.mjs`。
- 推荐使用 `index.mjs`：无论扩展目录是否位于项目包内，都会被 Node.js 识别为原生 ES Module。
- `index.js` 依赖最近的 `package.json` 中 `"type": "module"`。默认目录 `<DATA_DIR>/extensions` 位于项目包内（仓库根目录 `package.json` 已声明 `type: module`），可直接使用 `index.js`；如果通过 `EXTENSIONS_DIR` 把扩展放到项目包外，请使用 `index.mjs` 或在扩展目录放置声明 `type: module` 的 `package.json`。
- 扩展在运行时是纯 JavaScript，不支持直接加载 TypeScript 源码；如需类型检查，可自行使用 TypeScript/esbuild 等工具预先打包成单个 JS 文件。
- 扩展必须 `export default` 一个符合下述契约的对象；入口模块允许使用 Node.js 内置模块与 Web 标准 API（`fetch`、`Request`、`Response`、`URL` 等）。若需要第三方 npm 包，请把依赖安装在扩展目录自己的 `node_modules` 下，或预先打包进单个文件。

## 模块契约

```ts
export default {
  apiVersion: 1,                 // 必填，当前仅支持 1
  name?: string,                 // 展示名称，默认使用目录 id
  description?: string,          // 展示描述
  version?: string,              // 扩展版本号（仅展示）
  defaults?: {                   // 可选，挂载与限流/缓存默认值
    basePath?: string,           // 默认挂载路径，默认 /<id>
    rateLimit?: { maxRequests?: number; windowMs?: number } | null,
    cache?: { ttlSeconds?: number; max?: number; varyHeaders?: string[]; skipWhen?: (data: any) => boolean } | null,
  },
  create(ctx): {                 // 必填；可返回 Promise
    fetch(request: Request, requestContext): Response | Promise<Response>;
  },
  dispose?(): void | Promise<void>; // 可选；热重载替换/禁用/删除/进程退出时调用
};
```

### ctx（模块初始化上下文）

| 字段 | 说明 |
| --- | --- |
| `apiVersion` | 宿主扩展契约版本（当前为 `1`） |
| `extensionId` | 扩展 id（目录名） |
| `dataDir` | 数据目录绝对路径（`DATA_DIR`） |
| `logger` | 带 `Ext:<id>` 标签的日志接口：`debug/info/warn/error` |
| `config` | 加载时的有效配置只读副本：`basePath`、`rateLimit`、`cache` |

`create(ctx)` 每个扩展版本调用一次；配置变化触发重载时会重新创建模块和 handler，因此 `ctx.config` 始终是当前有效配置。

### fetch(request, requestContext)

- `request` 是标准 Web `Request`，路径已剥离扩展的 `basePath`（例如 `basePath=/hello` 时，`/hello/ping?x=1` 传入的路径为 `/ping`，查询参数不变）。
- 方法、请求头、请求体和查询参数保持不变；支持 POST/PUT 等非 GET 请求。
- `requestContext`：`{ extensionId, basePath, clientIP, logger }`。其中 `clientIP` 遵循 `TRUST_PROXY` / `TRUSTED_PROXIES` / `TRUST_CLOUDFLARE` 配置。
- 必须返回 `Response`（或 Promise.resolve(Response)）；抛出的异常会被宿主捕获并记录日志，向客户端返回统一的 `{"message":"Internal Server Error"}` 500 JSON，不影响其他扩展。
- 扩展不需要依赖 Hono；如需路由框架，可自行打包（避免依赖宿主内部模块）。

## 挂载路径与冲突规则

- `basePath` 必须以 `/` 开头、不能是根路径 `/`，末尾多余的 `/` 会被去掉；只允许字母、数字、`-`、`_`、`.`、`~`、`/`。
- 默认路径为 `/<id>`。
- 宿主保留路径不能使用（也不能位于其下）：`/`、`/admin`、`/static`、`/docs`、`/healthz`、`/music`、`/avatar`、`/emoji`。
- 扩展 `id` 只能使用小写字母、数字和连字符，以字母或数字开头，最长 32 个字符；内置 id `music`、`avatar`、`emoji` 保留。
- 不同扩展的 `basePath` 不能相同或互相包含（如 `/a` 与 `/a/b` 冲突）；冲突时新扩展加载失败并保留旧版本/不加载。

## 运行时配置

扩展的启用状态、挂载路径、限流与缓存可以在 `data/config/extensions.json` 中按扩展 id 覆盖（文件不存在时首次启动会自动创建为 `{}`）：

```json
{
  "hello": {
    "enabled": true,
    "basePath": "/hello",
    "rateLimit": { "maxRequests": 120, "windowMs": 60000 },
    "cache": { "ttlSeconds": 60, "max": 100, "varyHeaders": ["host"] }
  }
}
```

字段说明（均可省略，省略时沿用模块 `defaults`）：

- `enabled`：是否启用，默认 `true`；设为 `false` 时不加载/卸载该扩展，且不会执行其模块代码。
- `basePath`：覆盖默认挂载路径。
- `rateLimit`：覆盖限流；设置为 `null` 显式关闭；默认 600 次 / 60 秒。
- `cache`：覆盖响应缓存；设置为 `null` 关闭；启用时 `ttlSeconds` 必须为正整数，`max` 默认 200，`varyHeaders` 默认 `[]`。`skipWhen` 只能是模块 `defaults` 中的函数，不能写在 JSON 中。

配置优先级：**`extensions.json` 覆盖值 > 模块 `defaults` > 宿主默认值**。修改 `extensions.json` 会自动热重载对应扩展并清理该扩展的响应缓存；JSON 解析失败或单字段非法时保留上一次有效配置/默认值并在日志中提示。修改配置只会重新加载外部扩展，不会影响内置接口的环境变量开关。

> 扩展目录和配置文件路径由环境变量 `EXTENSIONS_DIR` 与 `DATA_DIR` 决定，环境变量本身仍需重启服务才会生效；扩展代码与 `extensions.json` 支持热重载。

## 统一中间件与行为

每个扩展自动获得与内置公开接口一致的能力，顺序如下：

1. 全局安全响应头与压缩（根应用）
2. 访问日志（`LOG_ACCESS_HOST` 或 `LOG_ACCESS_IP` 开启时；使用原始完整路径）
3. CORS（沿用全局 `ALLOW_ORIGIN`，不使用 Cookie/credentials，允许 GET/OPTIONS）
4. 限流（scope 为扩展 id，默认 600 次/分钟，响应带 `X-RateLimit-*` 与 429 JSON）
5. 调用统计（端点名 = 扩展 id；可在后台「调用分析」看到；统计目录 `data/stats/`）
6. LRU 响应缓存（仅当配置启用；namespace 为扩展 id；缓存 GET 200/302 响应，命中带 `X-Cache: HIT`，保留 `Cache-Control` 等可缓存响应头）
7. 扩展 `fetch` handler

注意：

- 缓存键包含完整 URL（含 basePath 与查询参数）以及 `varyHeaders` 指定的请求头；`Cache-Control` 等响应头由扩展 handler 自行设置。
- 扩展重载/配置变更/禁用/删除时会清理该扩展的缓存，避免新代码命中旧响应。
- 扩展请求计入总调用量与端点分布；后台「清理接口缓存」会一并清理扩展缓存。

## 热重载

### 触发条件

- 新增/删除扩展目录；
- 修改入口文件（`index.mjs` / `index.js`）；
- 修改 `data/config/extensions.json`（如启用状态、`basePath`、限流、缓存）；
- 管理后台 `POST /admin/api/extensions/reload` 手动重载；
- 文件监听不可用（部分容器/网络卷）时可使用后台「手动重载全部扩展」或该接口兜底。

### 行为

- 目录与文件监听基于 Node.js 原生 `fs.watch`（不需要额外依赖），变更做约 250ms 防抖后同步。
- 每次重载先完整导入模块、校验契约与路径冲突、调用 `create(ctx)` 构建新的扩展子应用，全部成功后才原子替换当前版本。
- **失败回滚**：新版本加载/校验/初始化失败时，记录错误并在管理后台状态中展示，继续使用旧版本响应请求（状态仍为 `loaded` 并带 `error`）；首次加载失败则为 `failed`，不影响其他扩展与内置接口。
- 目录删除或 `enabled: false` 会卸载扩展（请求返回 404，除非其他路由匹配）；正在处理的旧请求继续使用旧版本完成，引用计数归零后再调用 `dispose()`。
- 进程优雅退出时关闭监听器并等待清理扩展资源。
- 修改入口文件后会清理该扩展的响应缓存；重载不会中断其他扩展和宿主路由。

### 局限

- Node.js 的 ESM 模块缓存按 URL 缓存：**只有入口文件会被重新执行**。入口相对导入的辅助文件、以及 npm 依赖本身的更新不会在热重载时自动重新加载。第一阶段要求扩展入口自包含（单文件，或使用打包工具预先打包成单文件）；更新宿主或扩展自己的 npm 依赖后请重启服务。
- 旧模块的全局副作用（定时器、监听器、未关闭连接、写文件等）不会自动回收，必须在 `dispose()` 中清理。
- 扩展与主进程同权限，热重载不是安全边界。

## 管理后台与接口

后台 `/admin` 的「[EXT] API 扩展」面板只读展示：

- 外部扩展机制是否启用、扩展目录与配置文件路径；
- 内置接口与外部扩展的启用状态、加载状态（`loaded` / `failed` / `disabled`）、`basePath`、版本、加载/重载时间、错误信息；
- 「刷新状态」与「手动重载全部扩展」按钮。

接口（均需管理员登录，写操作需同源校验与 `X-Admin-Request: 1` 请求头）：

- `GET /admin/api/extensions`：返回扩展状态快照。
- `POST /admin/api/extensions/reload`：手动重载外部扩展；请求体可为空对象（重载全部外部扩展），或 `{ "id": "hello" }` 只重载指定外部扩展。返回 `{ "ok": true, "reloaded": [...], "failed": [{ "id": "...", "error": "..." }] }`；内置扩展不支持热重载（返回 400）。

## 部署

### Docker Compose

默认扩展目录位于数据卷下：宿主机 `./data/extensions/`（容器内 `/app/data/extensions/`）。把扩展放到宿主机后，在 `docker-compose.yml` 中设置 `EXTENSIONS=open` 并重启容器即可：

```yaml
environment:
  - EXTENSIONS=open
  # 可选；默认 /app/data/extensions
  # - EXTENSIONS_DIR=/app/data/extensions
volumes:
  - ./data:/app/data
```

- 镜像入口脚本会在以 root 启动时修正 `/app/data` 属主，然后降权到 `node` 用户运行；扩展文件需要对容器内 `node` 用户可读（建议普通文件权限）。
- 如果使用额外挂载或自定义 `EXTENSIONS_DIR`，请确保该目录对容器用户可读；目录不可写时扩展仍可加载，只是无法自动生成默认 `extensions.json` 或热重载临时文件（本实现不会写入扩展目录）。
- 扩展目录位于数据卷内会随数据目录一起持久化；`data/` 在 `.gitignore` 中，不随仓库提交。

### Node.js

```bash
EXTENSIONS=open pnpm start
# 或者开发模式
EXTENSIONS=open pnpm dev
```

扩展文件直接放在 `./data/extensions/<id>/`（默认）即可；也可以设置 `EXTENSIONS_DIR` 指向其他目录。使用 `pnpm dev`（tsx watch）时，默认扩展目录位于项目包内，`index.js` / `index.mjs` 均可正常热重载；若扩展目录在项目包外，请使用 `index.mjs`。

## 故障排查

- 查看服务端日志中 `[Extensions]` / `[Ext:<id>]` 标签，或管理后台「API 扩展」面板的错误信息。
- 状态为 `failed`：常见原因是缺少 `index.mjs` / `index.js`、不是普通文件（不支持符号链接）、模块语法错误、未 default export 对象、`apiVersion` 不是 `1`、缺少 `create(ctx)`、返回的 handler 缺少 `fetch`、`basePath` 占用保留路径或与其他扩展冲突、默认配置非法。
- 状态为 `loaded` 但带错误：新版本重载失败，服务仍在使用旧版本；修复文件/配置后会自动再次尝试。
- 修改 `extensions.json` 后未生效：确认 JSON 格式合法且扩展 id 与目录名一致；查看日志中的配置解析警告。
- 入口文件修改后行为未变：确认没有依赖入口相对导入的辅助文件（热重载只重新执行入口文件）；必要时重启服务或使用单文件打包。
- 自定义 `EXTENSIONS_DIR` 在项目包外时 `index.js` 报语法错误：改用 `index.mjs` 或在扩展目录添加 `{"type":"module"}` 的 `package.json`。
