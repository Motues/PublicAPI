# PublicAPI

> **English** | [简体中文](./README.zh-CN.md)

A collection of self-hosted API endpoints.

## API Overview

### [Meting](doc/meting/README.md)

Music API built on [Meting](https://github.com/metowolf/meting), supporting NetEase Cloud Music, QQ Music, and other platforms.

### [Boring Avatar](doc/boring-avatar/README.md)

Avatar generation API built on [Boring Avatars](https://github.com/boringdesigners/boring-avatars), with support for Gravatar mirror sources ([WeAvatar](https://weavatar.com/) and [Cravatar](https://cravatar.com/)).

### [Emoji](doc/emoji/README.md)

Provides OwO-format emoji data (inspired by [owo.imaegoo.com/owo.json](https://owo.imaegoo.com/owo.json)), compatible with custom emoji packs in comment systems such as Twikoo, Artalk, and Waline. Image assets live in `public/emoji/`, are distributed with the repository, and are self-hosted without relying on third-party image hosts.

### [API Extensions (Hot Reload)](doc/extensions/README.md)

The built-in music, avatar, and emoji APIs all run on the standard extension contract and middleware chain. You can also add third-party APIs as pure ESM JavaScript modules under `data/extensions/<id>/` and set `EXTENSIONS=open`; the main service mounts their routes automatically and applies CORS, rate limiting, access logging, call analytics, and LRU caching uniformly. Adding, modifying, or deleting modules, or editing `data/config/extensions.json`, triggers a hot reload without restarting the process (if a load fails, the previous version is kept).

Extensions run in the main process with the same privileges as the service. Only install code you trust. For the full contract, configuration options, hot-reload behavior, deployment, and troubleshooting, see the [API Extensions documentation](doc/extensions/README.md).

## Deployment

### Docker Compose

```bash
wget https://raw.githubusercontent.com/Motues/PublicAPI/main/docker-compose.yml
docker compose up -d
```

The image is published to two official registries with identical contents. Choose whichever is more accessible from your network:

| Registry | Image |
| --- | --- |
| GitHub Container Registry (GHCR) | `ghcr.io/motues/publicapi` |
| Docker Hub | `motues/publicapi` |

> The image entrypoint first corrects the ownership of `/app/data`, then drops privileges to run as the `node` user. If you override `entrypoint` or use read-only mounts, make sure the data directory is writable. The build uses `pnpm-lock.yaml` and `corepack` to avoid dependency drift.

### Node.js

```bash
git clone https://github.com/Motues/PublicAPI.git
cd PublicAPI
cp .env.example .env # adjust environment variables for your setup
pnpm install
pnpm start
```

## Environment Variables

These are read at startup and do not support hot reload.

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Port the service listens on | `3000` |
| `DATA_DIR` | Configuration and session data directory | `./data` |
| `PUBLIC_DIR` | Static assets directory | `./public` |
| `LOG_LEVEL` | Log level: `debug` / `info` / `warn` / `error` | `info` |
| `LOG_ACCESS_HOST` | Whether access logs include domains: `host=` is the request host (`Host`, falling back to `X-Forwarded-Host` when missing), and `from=` is the requesting website domain (`Origin`, falling back to `Referer`, or `-` when neither is present). Access logs are disabled when both `LOG_ACCESS_HOST` and `LOG_ACCESS_IP` are off. | Off |
| `LOG_ACCESS_IP` | Whether access logs include the client IP (affected by `TRUST_PROXY` / `TRUST_CLOUDFLARE`). Access logs are disabled when both `LOG_ACCESS_HOST` and `LOG_ACCESS_IP` are off. | Off |
| `ALLOW_ORIGIN` | Origins allowed to access public APIs via CORS, comma-separated. Empty or `*` allows all origins; if configured but all entries are invalid, all origins are denied. Public APIs do not use cookies. | Empty |
| `MUSIC` | Set to `open` to enable the Music API | Off |
| `AVATAR` | Set to `open` to enable the Avatar API | Off |
| `EMOJI` | Set to `open` to enable the Emoji API | Off |
| `EXTENSIONS` | Set to `open` to enable external API extensions (scan the extensions directory, load modules, and watch for hot reload) | Off |
| `EXTENSIONS_DIR` | External API extensions directory; defaults to `extensions` inside the data directory | `<DATA_DIR>/extensions` |
| `TRUST_PROXY` | Whether to trust client IP headers from a reverse proxy (`X-Forwarded-For` / `X-Real-IP`). Off by default; do not enable when the service is directly exposed. | Off |
| `TRUSTED_PROXIES` | Trusted proxy addresses, comma-separated (e.g. `127.0.0.1`). When configured, only connections from these proxies are accepted. | Empty |
| `TRUST_CLOUDFLARE` | Whether to trust `CF-Connecting-IP` (enable only when using Cloudflare) | Off |
| `PUBLIC_ORIGIN` | Public-facing origin (e.g. `https://api.example.com`), used to generate absolute URLs and for same-origin checks in the admin panel. Recommended when a reverse proxy rewrites the Host header. | Empty |
| `ADMIN_PASSWORD` | Admin panel password in plain text; takes highest priority | Not set |
| `ADMIN_PASSWORD_HASH` | scrypt hash of the admin password, format `scrypt$salt$hash` | Not set |
| `ADMIN_SESSION_SECRET` | Signing secret for admin sessions. If unset, one is generated automatically and saved to `data/config/admin.json`. | Auto-generated |
| `ADMIN_SESSION_TTL` | Admin session lifetime in minutes (max 10080) | `120` |
| `ADMIN_SETUP_REMOTE` | Set to `true` to allow first-time password setup from the public internet | Off |
| `ADMIN_SETUP_TOKEN` | First-time setup token; if unset, generated randomly and printed to the server log | Auto-generated |

> When deployed behind a reverse proxy such as Nginx, Caddy, or Cloudflare, you must set `TRUST_PROXY=true`; otherwise all requests share the rate-limit quota of the proxy's socket IP. Also set `TRUSTED_PROXIES` (e.g. `127.0.0.1`) and `PUBLIC_ORIGIN`. When directly exposed to the internet, keep `TRUST_PROXY` off so that no client can bypass rate limits or login lockouts by forging `X-Forwarded-For`.

> Access logs are off by default. After enabling `LOG_ACCESS_HOST` and/or `LOG_ACCESS_IP`, public APIs output one line per request, for example `[Access] GET /emoji/owo.json 200 3ms host=api.example.com from=blog.example.com ip=1.2.3.4`, containing only the enabled fields. `from=` comes from the browser's `Origin` / `Referer` headers; if the client strips them (for example `Referrer-Policy: no-referrer` or a server-side request), it shows `-`. Access logs do not include `/admin`, static assets, or health checks.

## Admin Dashboard

The health check endpoint is `GET /healthz` (no authentication and not counted). The Docker image is configured with a `HEALTHCHECK`.

The "Network & Proxy" panel in the admin dashboard shows the effective values and sources of `TRUST_PROXY`, `TRUSTED_PROXIES`, `TRUST_CLOUDFLARE`, and `PUBLIC_ORIGIN` in read-only mode and warns about risky configurations. These trust boundaries can still only be changed through environment variables / docker-compose, and the service must be restarted after changes.

On a first deployment without `ADMIN_PASSWORD` / `ADMIN_PASSWORD_HASH`, opening `/admin` shows a setup page. Enter the `Admin setup token` from the server log (or set `ADMIN_SETUP_TOKEN` in advance). The setup page closes automatically once initialization is complete. Logging out rotates the session secret and invalidates sessions on other devices (if a fixed `ADMIN_SESSION_SECRET` is used, only the current browser's session is cleared).

Open `/admin` to modify configuration in real time; changes take effect immediately without restarting the service:

- `data/config/site.json`: site name, homepage typewriter descriptions, footer text, and the public base URL for the Emoji API
- `data/config/services.json`: add, edit, and remove entries in the homepage service directory
- `data/config/meting.json`: NetEase Cloud Music cookie (saving automatically clears music-related caches)
- `data/config/emoji.json`: OwO emoji data (saving automatically clears the Emoji API cache; built-in groups added in newer versions are merged into this file automatically; see the [Emoji documentation](doc/emoji/README.md))

The admin dashboard also provides an "API Extensions" panel (read-only status display and manual reload) and a "Call Analytics" panel: today / total request counts, requests per second over the last minute, daily trends over the last 7 / 30 / 90 days, and endpoint distribution. Charts are inline SVG with no extra dependencies.

Analytics cover the music, avatar, and emoji APIs as well as enabled external API extensions (excluding admin pages and static assets), with data stored in `data/stats/`. Endpoint distribution has been accumulated since this feature was introduced and is retained for up to 90 days. External extension enablement, mount paths, rate limits, and caching can be overridden in `data/config/extensions.json` and take effect via hot reload after editing; this file currently cannot be edited from the admin dashboard.

## Internationalization (i18n)

The homepage, documentation pages, and admin dashboard support Simplified Chinese (`zh-CN`) and English (`en`).

- Language detection order: `?lang=` query parameter > `lang` cookie > `Accept-Language` > default `zh-CN`. An explicit `?lang=` is remembered in the `lang` cookie for one year.
- Every page has a language switcher that keeps the current path and query parameters.
- Documentation is loaded from `doc/<name>/README.<locale>.md` when present, falling back to `doc/<name>/README.md`; language links inside the documents are rewritten to stay on this site.
- Translations live in `src/i18n/locales/`. The component is dependency-free and can be reused through `createI18n()`. To add a language, create a dictionary file (a partial dictionary is fine; missing keys fall back to `zh-CN`), register it in `src/i18n/locales/index.ts`, and optionally add `README.<code>.md` files under `doc/`. Browser-side scripts use the same message tree via `window.__i18n.t(key, params)`.

## Configuration Files

Stored in `/data/config/`. Configuration files support hot reload: edits take effect immediately without restarting the service.

To add external links, edit `/data/config/services.json`:

```json
[
    {
        "name": "GitHub",
        "url": "https://github.com/Motues",
        "status": "open" // open | close
    },
    { ... }
]
```

To configure site information, edit `/data/config/site.json`:

```json
{
  "siteName": "Public API",
  "description": [
    "A public API service for everyone.",
    "Welcome to use!"
  ],
  "footer": "System is running smoothly. Welcome!",
  "emojiBaseUrl": "https://api.example.com"
}
```

`emojiBaseUrl` is the public base URL for the Emoji API. Leave it empty to derive it automatically from the request host. When set, it must be an `http(s)` site root (no path). It can also be edited in `/admin`.

To manage emoji data, edit `/data/config/emoji.json` (or use the "Emoji Data" panel under `/admin`):

```json
{
  "Emoji": {
    "type": "emoji",
    "container": [
      { "icon": "😀", "text": "happy" }
    ]
  },
  "Bilibili": {
    "type": "image",
    "container": [
      { "icon": "<img src=\"/static/emoji/bilibili/6ea59c827c414b4a2955fe79e0f6fd3dcd515e24.png\">", "text": "doge" }
    ]
  }
}
```

Image emoji files are placed under `public/emoji/<lowercase-group-name>/` and served through `/static/emoji/...`; the API expands them to absolute URLs based on the request host. See the [Emoji documentation](doc/emoji/README.md) for details.

See the [API Extensions documentation](doc/extensions/README.md) for external API extensions and runtime configuration. The extension entry point is `data/extensions/<id>/index.mjs` (or `index.js`); the default directory is inside the data volume, and adding or modifying files triggers a hot reload.

> Made with ❤️ by [Motues](https://www.motues.top)
> If you run into any issues, feel free to [email me](mailto:me@motues.top).
