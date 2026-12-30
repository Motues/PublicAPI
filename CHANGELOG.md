# 更新日志 · Changelog

本文件按版本倒序记录每次发布的内容。中文版在前，英文版紧随其后；本次发布没有内容的分区整块省略。

版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)，并与 `package.json` 的 `version` 一致；日期使用 `YYYY-MM-DD`。

## Unreleased Change

## [0.3.1] - 2026-12-26

#### 新增功能

- 访问日志新增 `from=` 字段，记录发起请求的网站域名（优先取 `Origin`，缺失时回退 `Referer`，均无则为 `-`）。

#### 问题修复

- 修复扩展子应用未透传底层连接环境导致访问日志、限流与扩展中客户端 IP 退化为 `Unknown` 的问题。
- 修复腾讯音乐搜索失效。

#### 其他变更

- 升级 `hono` 与 `marked` 依赖，修复安全漏洞。
- 更新访问日志环境变量说明与示例。

### English

#### Added

- Access logs now include a `from=` field recording the requesting website's domain (prefers `Origin`, falls back to `Referer`, or `-` when neither is present).

#### Fixed

- Fixed client IPs degrading to `Unknown` in access logs, rate limiting, and extensions because extension sub-apps did not pass through the underlying connection environment.
- Fixed Tencent Music search failures.

#### Other changes

- Upgraded the `hono` and `marked` dependencies to fix security vulnerabilities.
- Updated the access log environment variable documentation and examples.

## [0.3.0] - 2026-12-21

#### 新增功能

- 新增外部 API 扩展机制：设置 `EXTENSIONS=open` 后可将纯 ESM 模块作为扩展挂载到主服务，`EXTENSIONS_DIR` 可自定义扩展目录；内置 music / avatar / emoji 接口也统一接入扩展运行时。
- 扩展支持监听目录与配置变化自动热重载，加载失败时保留旧版本，并在在途请求结束后再释放旧实例；管理后台新增扩展状态查询与手动重载。
- 新增自研国际化（i18n）支持，内置简体中文与英文，按 `?lang=` > Cookie > `Accept-Language` 的顺序检测语言，支持插值与缺失键回退。
- 首页、文档页、管理后台页面与前端提示、公开接口及后台 API 错误信息均按当前语言渲染，首页、文档页与后台提供语言切换入口。
- 扩展加载时校验保留路径、保留 ID、重复 `basePath` 与 `apiVersion`，拒绝非法扩展加载。

#### 体验优化

- 每个扩展独立构建并统一应用 CORS、限流、访问日志、调用统计与 LRU 缓存，热重载时整体原子替换。
- 文档按当前语言加载 `README.<locale>.md` 并改写语言切换链接。
- 清理响应缓存时同时移除命名空间映射，便于按新配置重建；网络代理提示新增稳定的 `warningCodes` 供多语言翻译。

#### 其他变更

- README 与各接口、扩展文档新增完整的中文版与英文版。

### English

#### Added

- Added an external API extension mechanism: with `EXTENSIONS=open`, plain ESM modules can be mounted into the main service as extensions, and `EXTENSIONS_DIR` lets you customize the extension directory; the built-in music, avatar, and emoji APIs now also run on the extension runtime.
- Extensions support automatic hot reload when files or extension config change; a failed load keeps the previous version, and old instances are disposed only after in-flight requests drain. The admin panel can now query extension status and trigger a manual reload.
- Added a built-in i18n implementation with Simplified Chinese and English, detecting the language in the order `?lang=` > cookie > `Accept-Language`, with interpolation and fallback for missing keys.
- The home page, docs pages, admin panel UI and prompts, public APIs, and admin API error messages all render in the current language, and the home page, docs, and admin panel provide language switchers.
- Extension loading now validates reserved paths, reserved IDs, duplicate `basePath` values, and `apiVersion`, rejecting invalid extensions.

#### Improved

- Each extension is built independently and uniformly receives CORS, rate limiting, access logging, call analytics, and LRU caching; hot reload replaces the extension atomically.
- Documentation loads `README.<locale>.md` according to the current language and rewrites language switch links.
- Clearing the response cache now also removes namespace mappings so entries can be rebuilt from new settings; network proxy notices now expose stable `warningCodes` for translation.

#### Other changes

- Added complete Chinese and English versions of the README and the docs for each API and extensions.

## [0.2.8] - 2026-12-03

#### 新增功能

- 首页系统信息新增「当前版本」，版本号读取自 `package.json`，点击跳转到对应 GitHub Release（取不到版本时显示 `unknown` 并指向 `releases/latest`）。

#### 体验优化

- 首页版本链接复用主题强调色，浅色 / 深色模式跟随系统。
- 头像上游哨兵探测与真实探测并行执行，判定结果按源缓存 10 分钟；超时、429 等无法判定的情况保持原有行为。

#### 问题修复

- 头像接口新增「上游是否真正支持 `d=404`」的哨兵校验：镜像源若忽略 `d` 参数（无头像也返回 200 + 默认底图），会跳过该源并回退本地生成，不再把默认底图当成真实头像重定向。

### English

#### Added

- The home page system info now shows the "Current version", read from `package.json`, and links to the matching GitHub Release (when unavailable it shows `unknown` and points to `releases/latest`).

#### Improved

- The home page version link reuses the theme accent color and follows the system light/dark mode.
- Avatar upstream sentinel probes run in parallel with real probes, and results are cached per source for 10 minutes; inconclusive cases such as timeouts or 429s keep the previous behavior.

#### Fixed

- Added a sentinel check for whether an upstream avatar mirror actually supports `d=404`: mirrors that ignore `d` (returning 200 with a default image even for users without an avatar) are skipped in favor of locally generated avatars, instead of redirecting to the default image as if it were a real avatar.

## [0.2.7] - 2026-12-02

#### 问题修复

- 修复上游默认头像检测失效导致 `mode=weavatar` / `mode=cravatar` 全部重定向的问题，改用 Gravatar 兼容的 `d=404` 探测（有头像返回 200、无头像返回 404），未命中时恢复 boring-avatars 本地生成。
- 不再依赖 `avatar-from` / `x-avatar-from` 响应头判断头像来源，适配 cravatar 与 weavatar 的响应变化。
- 头像探测响应额外校验 `Content-Type` 为 `image/*`，避免 CDN 返回 200 的 HTML 错误页被误判为有头像；命中后仍以 `d=retro` 重定向。

### English

#### Fixed

- Fixed `mode=weavatar` and `mode=cravatar` always redirecting after upstream default-avatar detection broke, by switching to Gravatar-compatible `d=404` probing (200 when an avatar exists, 404 when it does not) and falling back to locally generated boring-avatars when no custom avatar is found.
- Avatar source detection no longer relies on the `avatar-from` / `x-avatar-from` response headers, adapting to changes from cravatar and weavatar.
- Avatar probe responses now also require `Content-Type` to be `image/*`, preventing a CDN's 200 HTML error page from being mistaken for an avatar; successful hits still redirect with `d=retro`.

## [0.2.6] - 2026-11-18

#### 新增功能

- 访问日志新增 `LOG_ACCESS_HOST` / `LOG_ACCESS_IP` 独立开关，公开接口可按需记录访问域名与客户端 IP（IPv4-mapped 地址显示为普通 IPv4），默认关闭时保持原有日志量不变。

#### 体验优化

- 访问日志仅覆盖 music / avatar / emoji 接口，不记录 `/admin`、静态资源与 `/healthz`，并对记录字段做控制字符清洗与长度限制。

#### 问题修复

- 修复文本表情 `icon` 中引号、`>`、`&` 等颜文字常用字符被转义为 HTML 实体的问题；现在仅中和可能形成 HTML 标签的 `<`，`text` 字段仍完整进行 HTML 转义。

#### 其他变更

- README、`.env.example` 与表情文档同步补充访问日志与转义说明，并新增访问日志开关与颜文字转义测试。

### English

#### Added

- Access logs now have independent `LOG_ACCESS_HOST` and `LOG_ACCESS_IP` switches so public APIs can record the request domain and client IP on demand (IPv4-mapped addresses are shown as plain IPv4); when both are off, log volume stays unchanged.

#### Improved

- Access logs cover only the music, avatar, and emoji APIs, excluding `/admin`, static assets, and `/healthz`, and recorded fields are sanitized for control characters and length-limited.

#### Fixed

- Fixed quotes, `>`, `&`, and other kaomoji characters in text emoji `icon` fields being escaped into HTML entities; only `<` is now neutralized to prevent HTML tags, while the `text` field remains fully HTML-escaped.

#### Other changes

- Updated the README, `.env.example`, and emoji docs with access log and escaping notes, and added tests for the access log switches and kaomoji escaping.

## [0.2.5] - 2026-11-01

#### 新增功能

- 管理后台新增「网络与代理」只读面板，展示生效值、来源与风险提示。
- 新增 `TRUST_PROXY` / `TRUSTED_PROXIES` / `TRUST_CLOUDFLARE` 配置，客户端 IP 默认只信任 socket，可按部署环境显式信任代理。
- 首次初始化必须提供 `ADMIN_SETUP_TOKEN`；会话 TTL 上限 7 天，HTTPS 使用 `__Host-` Cookie，退出登录后轮换会话密钥。
- 新增 `createApp` 应用工厂、`/healthz` 健康检查与优雅退出支持。

#### 体验优化

- 配置读取增加类型与 URL 校验，拦截反斜杠、控制字符与协议相对地址；新增全局安全响应头与请求体大小限制。
- 限流按端点分桶并增加容量上限；后台接口不再挂载 CORS。
- 配置改为原子写入（临时文件 + fsync + rename）；文本表情进行 HTML 转义；响应启用 gzip / br 压缩。
- 音乐接口缓存 key 加入平台维度，失败响应使用短时负缓存，并增加参数范围校验；酷狗 / 酷我 / 网易云部分接口切换为 HTTPS。
- 头像接口对 `variant` / `mode` / `size` / `colors` 做白名单校验，上游探测增加 5 秒超时与并发上限。
- 首页系统时间改为每秒实时刷新；深色模式下页脚 Public API 链接悬停反色为白底黑字。
- Docker 部署改用 pnpm + corepack + frozen lockfile，以非 root 用户运行并增加 HEALTHCHECK。

#### 其他变更

- 补充 `TRUST_PROXY`、`PUBLIC_ORIGIN`、`ADMIN_SETUP_TOKEN`、`DATA_DIR`、`PUBLIC_DIR`、`LOG_LEVEL` 等环境变量说明，更新 `.env.example`。

### English

#### Added

- The admin panel now has a read-only "Network & Proxy" panel showing effective values, their sources, and risk hints.
- Added `TRUST_PROXY`, `TRUSTED_PROXIES`, and `TRUST_CLOUDFLARE` settings; client IPs are trusted only from the socket by default, with proxies trusted explicitly as needed by the deployment.
- First-time setup now requires `ADMIN_SETUP_TOKEN`; session TTL is capped at 7 days, HTTPS uses `__Host-` cookies, and logging out rotates the session secret.
- Added a `createApp` application factory, a `/healthz` health check, and graceful shutdown support.

#### Improved

- Configuration reads now validate types and URLs, rejecting backslashes, control characters, and protocol-relative addresses; added global security response headers and request body size limits.
- Rate limiting is bucketed per endpoint with a capacity limit, and admin endpoints no longer enable CORS.
- Configuration writes are now atomic (temp file + fsync + rename); text emoji are HTML-escaped; responses enable gzip / br compression.
- Music cache keys now include the platform, failed responses get short-lived negative caching, and parameter ranges are validated; some Kugou, Kuwo, and NetEase endpoints now use HTTPS.
- Avatar parameters `variant`, `mode`, `size`, and `colors` are now allowlist-validated, and upstream probes have a 5-second timeout and a concurrency cap.
- The home page system clock now refreshes every second; in dark mode, hovering the footer Public API link inverts it to black text on white.
- Docker deployment now uses pnpm + corepack + a frozen lockfile, runs as a non-root user, and includes a HEALTHCHECK.

#### Other changes

- Documented environment variables including `TRUST_PROXY`, `PUBLIC_ORIGIN`, `ADMIN_SETUP_TOKEN`, `DATA_DIR`, `PUBLIC_DIR`, and `LOG_LEVEL`, and updated `.env.example`.

## [0.2.4] - 2026-11-01

#### 新增功能

- 管理后台新增「调用分析」页签：展示今日 / 累计调用、近一分钟 QPS、近 7 / 30 / 90 天趋势与端点分布，图表为内联 SVG，不新增依赖。
- 计数中间件增加端点维度与最近 60 秒滑动窗口，统计数据落盘至 `data/stats`，端点分布最多保留 90 天。

#### 体验优化

- 首页、文档页与管理后台跟随系统 / 浏览器深色模式自动切换（`prefers-color-scheme`），图表与 404 页面同步适配。
- 趋势图支持悬停高亮当天柱子与整列提示。
- 切换统计区间不再清空图表，改为按区间缓存并丢弃过期响应，消除「整页刷新」的观感。

#### 问题修复

- 修复选中统计区间按钮悬停时文字变白不可见的问题。

### English

#### Added

- The admin panel now has a "Call Analytics" tab showing today's and total calls, one-minute QPS, 7 / 30 / 90-day trends, and endpoint distribution, with inline SVG charts and no new dependencies.
- The counting middleware now tracks endpoint dimensions and a rolling 60-second window, persists stats to `data/stats`, and retains endpoint distribution for up to 90 days.

#### Improved

- The home page, docs pages, and admin panel follow the system / browser dark mode automatically (`prefers-color-scheme`), including charts and the 404 page.
- Trend charts highlight the hovered day's bar and column tooltip.
- Switching the stats range no longer clears the charts; results are cached per range and stale responses discarded, removing the full-page-refresh feel.

#### Fixed

- Fixed the selected stats range button turning its text white and becoming unreadable on hover.

## [0.2.3] - 2026-10-25

#### 体验优化

- 同步上游 Meting 1.6.2，腾讯搜索改用 `search_for_qq_cp` 并兼容新旧 `format` 字段，修复 `_curl` 超时重试失效。

#### 问题修复

- 修复腾讯音乐搜索风控与接口失效：统一迁移到 u 系列网关（u6 主用、u 备用、c 兜底），修复搜索风控 2001、vkey 104009、歌手 404、歌单超时等问题。
- 修复酷我接口失效：改用 `search.kuwo.cn` / `songinfoandlrc` / `pl.svc` / `anti.s`，增加反爬 Cookie、双域名重试与 songinfo 缓存。
- 修复百度音乐接口，改用千千音乐 `api-qianqian.91q.com` 签名接口。
- 音乐接口不再缓存空数组与空详情，避免 30 分钟脏缓存。

### English

#### Improved

- Synced upstream Meting 1.6.2: Tencent search now uses `search_for_qq_cp`, supports both old and new `format` fields, and fixes broken `_curl` timeout retries.

#### Fixed

- Fixed Tencent Music search risk-control and endpoint failures by migrating all endpoints to the u-series gateways (u6 primary, u fallback, c last resort), fixing search risk control 2001, vkey 104009, artist 404, and playlist timeouts.
- Fixed failing Kuwo endpoints by switching to `search.kuwo.cn`, `songinfoandlrc`, `pl.svc`, and `anti.s`, with anti-scraping cookies, dual-domain retries, and songinfo caching.
- Fixed the Baidu music endpoint by switching to the Qianqian Music signed API at `api-qianqian.91q.com`.
- Music APIs no longer cache empty arrays or empty details, avoiding dirty 30-minute cache entries.

## [0.2.2] - 2026-10-25

#### 问题修复

- 修复升级镜像后新增表情分组（如「小红书」）在旧 `data/config/emoji.json` 上不生效的问题：读取数据时自动把内置数据中缺失的分组补齐并写回配置文件。

#### 体验优化

- 仅补缺失分组，不覆盖已有分组与手工调整过的表情项；想彻底隐藏分组可保留该项并将 `container` 置为空数组，空分组不会被补回。
- 配置目录只读时仅在内存中补齐并记录 warning，接口仍能返回新分组。

#### 其他变更

- 表情文档与 README 补充升级、隐藏分组与从零重建的说明；修复 Release 工作流读取标签注释作为发布正文失败的问题。

### English

#### Fixed

- Fixed newly added emoji groups (such as "Xiaohongshu") not taking effect on an old `data/config/emoji.json` after upgrading the image: missing built-in groups are now added and written back to the config on read.

#### Improved

- Only missing groups are added; existing groups and manually adjusted emoji items are preserved. To hide a group completely, keep its entry with an empty `container` array and it will not be restored.
- When the config directory is read-only, missing groups are filled in memory only and a warning is logged; the API still returns the new groups.

#### Other changes

- Documented upgrading, hiding groups, and rebuilding from scratch in the emoji docs and README; fixed the Release workflow failing to read the tag annotation as release notes.

## [0.2.1] - 2026-10-24

#### 新增功能

- 新增「小红书」表情分组（71 张，来自 red-sticker 表情包），图片自托管于 `public/emoji/xiaohongshu/`，接口中按 `?group=小红书` 获取。

#### 体验优化

- 表情同步脚本支持 `textPrefix` 去掉上游表情名前缀，并按文件头识别真实图片格式命名，修正 webp / png 与后缀不一致的问题。
- 记录手工删除的表情到 `scripts/emoji-exclude.json`，同步时一并清理默认数据与 `data/config/emoji.json`。

#### 其他变更

- Docker 镜像发布同时推送 GHCR（`ghcr.io/motues/publicapi`）与 Docker Hub（`motues/publicapi`），未配置 Docker Hub 凭据时自动跳过，并新增 `0.2` 次版本标签。
- Release 工作流改用标签注释作为发布正文，README 补充两个镜像仓库的拉取说明。

### English

#### Added

- Added the "Xiaohongshu" emoji group (71 images from the red-sticker pack), self-hosted at `public/emoji/xiaohongshu/` and available via `?group=小红书`.

#### Improved

- The emoji sync script now supports `textPrefix` to strip upstream emoji name prefixes and names files by detected image format, fixing webp / png mismatches with file extensions.
- Manually deleted emoji are recorded in `scripts/emoji-exclude.json`, and syncing removes them from both the default data and `data/config/emoji.json`.

#### Other changes

- Docker image publishing now pushes to both GHCR (`ghcr.io/motues/publicapi`) and Docker Hub (`motues/publicapi`), skipping Docker Hub when credentials are not configured, and adds a `0.2` minor-version tag.
- The Release workflow now uses the tag annotation as release notes, and the README documents pulling from both registries.

## [0.2.0] - 2026-10-15

#### 新增功能

- 新增表情 API：`/emoji/owo.json`（OwO 格式，兼容 Twikoo / Artalk / Waline），支持 `?group=` 只取单个分组，`/emoji` 为别名；表情图片自托管于 `public/emoji/`，通过 `/static/*` 提供并带 1 天缓存，不依赖第三方图床。
- 管理后台新增「表情数据」面板，可在线编辑 `data/config/emoji.json` 并即时清理接口缓存。
- 新增 `scripts/sync-emoji-assets.mjs` 同步脚本与 `pnpm emoji:sync` / `pnpm emoji:record` 命令，内置默认数据生成到 `src/utils/defaultEmoji.ts`。

#### 体验优化

- LRU 缓存中间件支持 `varyHeaders` 与 `Vary` 响应头，表情接口按 host / `X-Forwarded-*` 区分缓存，避免多域名串用图片地址。
- 表情接口对外访问地址改为后台配置（`data/config/site.json` 的 `emojiBaseUrl`），不再使用 `EMOJI_BASE_URL` 环境变量。
- 首页新增 Emoji API 入口。

#### 其他变更

- 新增 Emoji API 文档 `doc/emoji/README.md`；Dockerfile 复制 `public` 目录；补充 `pnpm-workspace.yaml`；更新 README、`.env.example` 与 `docker-compose.yml`。

### English

#### Added

- Added the Emoji API: `/emoji/owo.json` (OwO format, compatible with Twikoo / Artalk / Waline), with `?group=` to fetch a single group and `/emoji` as an alias; emoji images are self-hosted under `public/emoji/`, served via `/static/*` with 1-day caching, and do not rely on third-party image hosts.
- The admin panel now has an "Emoji Data" panel for editing `data/config/emoji.json` online and immediately clearing the API cache.
- Added the `scripts/sync-emoji-assets.mjs` sync script and `pnpm emoji:sync` / `pnpm emoji:record` commands, generating built-in default data into `src/utils/defaultEmoji.ts`.

#### Improved

- The LRU cache middleware now supports `varyHeaders` and the `Vary` response header, so emoji responses are cached separately by host / `X-Forwarded-*` and image URLs do not leak across domains.
- The public base URL for the Emoji API is now configured in the admin panel (`emojiBaseUrl` in `data/config/site.json`), replacing the `EMOJI_BASE_URL` environment variable.
- Added an Emoji API entry to the home page.

#### Other changes

- Added Emoji API documentation at `doc/emoji/README.md`; the Dockerfile now copies the `public` directory; added `pnpm-workspace.yaml`; updated the README, `.env.example`, and `docker-compose.yml`.

## [0.1.12] - 2026-09-29

#### 新增功能

- 新增 `/admin` 管理后台，可在线修改站点信息、服务目录与音乐 Cookie。
- 支持通过环境变量或本地配置文件配置管理员密码，首页不提供后台入口。

#### 问题修复

- 修复页脚与内容框间距不一致的问题。

#### 其他变更

- 更新文档与环境变量说明。

### English

#### Added

- Added the `/admin` management panel for editing site info, the service directory, and music cookies online.
- Admin passwords can be configured through environment variables or a local config file; the admin panel has no entry point on the home page.

#### Fixed

- Fixed inconsistent spacing between the footer and the content box.

#### Other changes

- Updated the documentation and environment variable reference.

## [0.1.11] - 2026-09-16

#### 问题修复

- 修复请求总数与每日统计不一致的问题。

#### 其他变更

- 更新文档。

### English

#### Fixed

- Fixed the request total being inconsistent with the daily stats.

#### Other changes

- Updated the documentation.

## [0.1.10] - 2026-06-30

#### 新增功能

- 头像接口新增 `gravatar` / `weavatar` 混合模式，按 Weavatar → Cravatar 的顺序探测 Gravatar 头像，命中后重定向，未命中时回退本地生成；`name` 参数支持传入邮箱的 MD5 / SHA256 哈希。

#### 问题修复

- 修正 Weavatar 头像存在性判断逻辑。

#### 其他变更

- 头像文档补充 Gravatar 镜像源与哈希用法说明。

### English

#### Added

- The avatar API now has `gravatar` and `weavatar` mixed modes that probe Gravatar in Weavatar → Cravatar order, redirect on a hit, and fall back to local generation on a miss; `name` accepts MD5 or SHA256 hashes of the email address.

#### Fixed

- Fixed the inverted Weavatar avatar-existence check.

#### Other changes

- Updated the avatar documentation with Gravatar mirror sources and hash usage.

## [0.1.9] - 2026-06-08

#### 体验优化

- 增强统计数据持久化：新增 `forgiveParseErrors` 配置选项，并在收到退出信号时保存统计数据。
- 访问来源改为直接返回原始 `Referer` / `Origin` 头部，不再进行 URL 解析。
- 优化文档页面样式结构，支持长链接自动换行。

### English

#### Improved

- Strengthened stats persistence: added the `forgiveParseErrors` option and flush stats on shutdown signals.
- Request origins now return the raw `Referer` / `Origin` header instead of parsing a URL.
- Cleaned up the docs page styles and added wrapping for long links.

## [0.1.8] - 2026-05-31

#### 体验优化

- 音乐接口缓存时间调整为 30 分钟，头像接口缓存时间调整为 10 分钟。
- 优化首页介绍文字的光标动画效果。
- 增强限流中间件的日志记录。

#### 问题修复

- 修复 IP 获取错误的问题，并新增提取请求根来源（`Referer` / `Origin`）的功能。

### English

#### Improved

- Music API responses are now cached for 30 minutes and avatar API responses for 10 minutes.
- Improved the cursor animation of the home page intro text.
- Enhanced rate limiter logging.

#### Fixed

- Fixed incorrect client IP detection and added extraction of the request origin (`Referer` / `Origin`).

## [0.1.7] - 2026-05-24

#### 问题修复

- 新增时区配置（`Asia/Shanghai`），修复首页时间、日志时间与每日统计日期显示不正确的问题。

### English

#### Fixed

- Added timezone configuration (`Asia/Shanghai`), fixing incorrect times on the home page and in logs as well as the daily stats date boundary.

## [0.1.6] - 2026-05-23

#### 问题修复

- 修复文档路由的 XSS 漏洞，引入 HTML 转义工具函数。

#### 体验优化

- 优化音乐服务实例隔离与参数验证，每个请求使用独立的 Meting 实例，避免并发状态串扰。
- 优化 IP 地址获取逻辑。
- 提升统计中间件性能，并改善并发访问下的计数准确性。

#### 其他变更

- 使用统一日志工具替换 `console` 方法。

### English

#### Fixed

- Fixed an XSS vulnerability in the docs route by introducing an HTML escaping utility.

#### Improved

- Improved music service instance isolation and parameter validation: each request now uses its own Meting instance, preventing concurrent state interference.
- Improved client IP detection.
- Improved stats middleware performance and counting accuracy under concurrent access.

#### Other changes

- Replaced `console` calls with a unified logger.

## [0.1.5] - 2026-05-07

#### 其他变更

- 将 Meting 音乐框架从 JavaScript 迁移为 TypeScript。
- 移除自定义 Docker 网络配置，改用默认网络。

### English

#### Other changes

- Migrated the Meting music framework from JavaScript to TypeScript.
- Removed the custom Docker network configuration in favor of the default network.

## [0.1.4] - 2026-05-05

#### 新增功能

- 音乐接口支持通过音乐 Cookie（含 VIP 权限）访问资源，并新增歌曲信息缓存。

#### 体验优化

- 引入 LRU 缓存机制，歌曲信息缓存 24 小时以提升性能。
- 添加详细日志记录用于调试与监控。
- 接口限流上限统一调整为每分钟 600 次。

#### 其他变更

- 将中间件文件统一移至 `utils/middleware` 目录管理。

### English

#### Added

- Music API requests now support music cookies (including VIP access) and cache song details.

#### Improved

- Added an LRU cache for song details with a 24-hour TTL to improve performance.
- Added detailed logging for debugging and monitoring.
- Raised the rate limit for both APIs to 600 requests per minute.

#### Other changes

- Moved middleware files into the `utils/middleware` directory.

## [0.1.3] - 2026-04-17

#### 新增功能

- 新增 LRU 接口缓存中间件。

#### 体验优化

- 首页增加中文字体支持。
- 头像图片缓存时间从一年调整为一天。

### English

#### Added

- Added an LRU API cache middleware.

#### Improved

- Added Chinese font support to the home page.
- Reduced avatar image caching from one year to one day.

## [0.1.2] - 2026-04-15

#### 新增功能

- 支持网站配置动态加载，可自定义站点名称、描述轮播与页脚信息。

#### 体验优化

- 首页展示动态读取的操作系统信息，并新增开场动画与打字机式描述展示。

#### 其他变更

- 配置文件统一迁移到 `data/config/`，拆分为 `site.json` 与 `services.json`；更新 README 说明。

### English

#### Added

- Added dynamic site configuration for custom site name, rotating descriptions, and footer content.

#### Improved

- The home page now shows the detected operating system and adds an intro overlay with typewriter-style descriptions.

#### Other changes

- Moved configuration files into `data/config/`, split into `site.json` and `services.json`, and updated the README.

## [0.1.1] - 2026-04-15

#### 新增功能

- 首页服务目录支持通过配置文件添加站外链接，修改后热加载即时生效。

#### 体验优化

- 优化首页布局宽度与标题、提示文案。

#### 其他变更

- README 补充服务配置说明。

### English

#### Added

- The home page service directory now supports adding external links via a config file, hot-reloaded as soon as it changes.

#### Improved

- Refined the home page layout width, headings, and hint text.

#### Other changes

- Documented service configuration in the README.

## [0.1.0] - 2026-04-14

#### 新增功能

- 首次发布：提供音乐 API（基于 Meting，支持网易云、QQ 等平台）与头像 API（基于 boring-avatars，集成 Cravatar 镜像源）。
- 提供首页系统信息 / 服务目录页面与接口文档页面。
- 内置 CORS、接口调用量统计与按接口限流，并提供 Docker 部署配置与发布工作流。

### English

#### Added

- Initial release: a Music API built on Meting (supporting NetEase Cloud Music, QQ Music, and other platforms) and an Avatar API built on boring-avatars with Cravatar mirror support.
- Home page with system information and a service directory, plus API documentation pages.
- Built-in CORS, call counting, and per-API rate limiting, along with Docker deployment config and a release workflow.
