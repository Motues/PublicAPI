# API Extensions (Hot Reload)

> **English** | [简体中文](https://github.com/Motues/PublicAPI/blob/main/doc/extensions/README.zh-CN.md)

PublicAPI can mount third-party API services as "extensions" inside the main service. Put an extension module in the configured directory and set `EXTENSIONS=open` to load it automatically. Adding, modifying, or deleting extension files or editing extension configuration takes effect without restarting the process.

> **Security note**: Extension code runs in the same Node.js process as the main service and has the same privileges (it can read and write the data directory, read environment variables, make network requests, and so on). Only install code you trust, and do not allow untrusted users to write files to the extensions directory. Multi-tenant sandbox isolation is not supported at this time.

## Quick Start

1. Enable extensions through environment variables (disabled by default):

```bash
EXTENSIONS=open
# Optional: extensions directory; defaults to <DATA_DIR>/extensions (/app/data/extensions in the container)
# EXTENSIONS_DIR=./data/extensions
```

2. Create an extension directory, for example `data/extensions/hello/`, and add the entry file `index.mjs` (or `index.js`):

```js
export default {
  apiVersion: 1,
  name: 'Hello API',
  description: 'Example extension',
  version: '1.0.0',
  defaults: {
    basePath: '/hello',
    rateLimit: { maxRequests: 120, windowMs: 60 * 1000 },
    cache: { ttlSeconds: 60, max: 100 },
  },
  create(ctx) {
    return {
      async fetch(request, requestContext) {
        const url = new URL(request.url); // the basePath has already been stripped
        if (url.pathname === '/ping') {
          return Response.json({ ok: true, name: url.searchParams.get('name') || 'world' });
        }
        return new Response('Not Found', { status: 404 });
      },
    };
  },
  dispose() {
    // Clean up timers, connections, and other resources
  },
};
```

3. Request `GET /hello/ping?name=test`; the response is `{"ok":true,"name":"test"}`.

A complete example is available at `doc/extensions/example/index.mjs` in the repository (`/app/doc/extensions/example/index.mjs` inside the Docker image).

## Entry Files and Module Format

- One directory per extension: `<EXTENSIONS_DIR>/<id>/`, where `id` is the extension identifier.
- Entry file names can be `index.mjs` or `index.js`; if both exist, `index.mjs` takes precedence.
- `index.mjs` is recommended: Node.js recognizes it as a native ES module regardless of whether the extension directory is inside the project package.
- `index.js` relies on `"type": "module"` in the nearest `package.json`. The default directory `<DATA_DIR>/extensions` is inside the project package (the repository root `package.json` declares `type: module`), so `index.js` works directly. If you put extensions outside the project package via `EXTENSIONS_DIR`, use `index.mjs` or place a `package.json` declaring `type: module` in the extension directory.
- Extensions are plain JavaScript at runtime and do not support loading TypeScript source directly. For type checking, bundle your code into a single JS file with TypeScript, esbuild, or similar tools.
- An extension must `export default` an object conforming to the contract below. Entry modules may use Node.js built-in modules and standard Web APIs (`fetch`, `Request`, `Response`, `URL`, etc.). If you need third-party npm packages, install them in the extension directory's own `node_modules` or bundle them into a single file beforehand.

## Module Contract

```ts
export default {
  apiVersion: 1,                 // Required; currently only 1 is supported
  name?: string,                 // Display name; defaults to the directory id
  description?: string,          // Display description
  version?: string,              // Extension version (display only)
  defaults?: {                   // Optional defaults for mounting, rate limiting, and caching
    basePath?: string,           // Default mount path; defaults to /<id>
    rateLimit?: { maxRequests?: number; windowMs?: number } | null,
    cache?: { ttlSeconds?: number; max?: number; varyHeaders?: string[]; skipWhen?: (data: any) => boolean } | null,
  },
  create(ctx): {                 // Required; may return a Promise
    fetch(request: Request, requestContext): Response | Promise<Response>;
  },
  dispose?(): void | Promise<void>; // Optional; called on hot-reload replacement, disable, delete, or process exit
};
```

### ctx (Module Initialization Context)

| Field | Description |
| --- | --- |
| `apiVersion` | Host extension contract version (currently `1`) |
| `extensionId` | Extension id (directory name) |
| `dataDir` | Absolute path to the data directory (`DATA_DIR`) |
| `logger` | Logging interface tagged with `Ext:<id>`: `debug/info/warn/error` |
| `config` | Read-only copy of the effective configuration at load time: `basePath`, `rateLimit`, `cache` |

`create(ctx)` is called once per version of an extension. A configuration change triggers a reload that recreates the module and handler, so `ctx.config` always reflects the current effective configuration.

### fetch(request, requestContext)

- `request` is a standard Web `Request` with the extension's `basePath` already stripped. For example, with `basePath=/hello`, a request to `/hello/ping?x=1` receives the path `/ping`, with query parameters unchanged.
- The method, request headers, request body, and query parameters are preserved; non-GET requests such as POST and PUT are supported.
- `requestContext`: `{ extensionId, basePath, clientIP, logger }`. `clientIP` follows the `TRUST_PROXY` / `TRUSTED_PROXIES` / `TRUST_CLOUDFLARE` configuration.
- It must return a `Response` (or a Promise resolving to one). Thrown exceptions are caught by the host and logged, and a uniform 500 JSON response `{"message":"Internal Server Error"}` is returned to the client without affecting other extensions.
- Extensions do not need to depend on Hono. If you need a routing framework, bundle it yourself (avoid depending on host internal modules).

## Mount Paths and Conflict Rules

- `basePath` must start with `/` and cannot be the root path `/`. Trailing `/` characters are stripped. Only letters, digits, `-`, `_`, `.`, `~`, and `/` are allowed.
- The default path is `/<id>`.
- Reserved host paths cannot be used (nor can paths beneath them): `/`, `/admin`, `/static`, `/docs`, `/healthz`, `/music`, `/avatar`, `/emoji`.
- Extension `id` values may contain only lowercase letters, digits, and hyphens, must start with a letter or digit, and are at most 32 characters long. The built-in ids `music`, `avatar`, and `emoji` are reserved.
- Different extensions' `basePath` values cannot be identical or nested (for example, `/a` and `/a/b` conflict). On conflict, the new extension fails to load and the previous version is kept or nothing is loaded.

## Runtime Configuration

An extension's enablement, mount path, rate limit, and cache can be overridden by extension id in `data/config/extensions.json` (the file is created automatically as `{}` on first startup if missing):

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

Field descriptions (all optional; when omitted, the module's `defaults` apply):

- `enabled`: whether the extension is enabled, default `true`. When set to `false`, the extension is not loaded or is unloaded, and its module code is not executed.
- `basePath`: overrides the default mount path.
- `rateLimit`: overrides rate limiting; set to `null` to disable explicitly; default is 600 requests / 60 seconds.
- `cache`: overrides response caching; set to `null` to disable. When enabled, `ttlSeconds` must be a positive integer, `max` defaults to 200, and `varyHeaders` defaults to `[]`. `skipWhen` can only be a function from the module's `defaults` and cannot be written in JSON.

Configuration precedence: **`extensions.json` overrides > module `defaults` > host defaults**. Editing `extensions.json` automatically hot-reloads the affected extensions and clears their response caches. If JSON parsing fails or an individual field is invalid, the last valid configuration/defaults are retained and a warning is logged. Configuration changes only reload external extensions; they do not affect the environment-variable switches for built-in APIs.

> The extensions directory and configuration file paths are determined by the `EXTENSIONS_DIR` and `DATA_DIR` environment variables. Environment variables themselves still require a service restart to take effect; extension code and `extensions.json` support hot reload.

## Unified Middleware and Behavior

Every extension automatically gets the same capabilities as the built-in public APIs, in this order:

1. Global security headers and compression (root app)
2. Access logging (when `LOG_ACCESS_HOST` or `LOG_ACCESS_IP` is enabled; uses the original full path)
3. CORS (follows global `ALLOW_ORIGIN`, no cookies/credentials, allows GET/OPTIONS)
4. Rate limiting (scope is the extension id, default 600 requests/minute, responses include `X-RateLimit-*` and 429 JSON)
5. Call analytics (endpoint name = extension id; visible under "Call Analytics" in the admin dashboard; statistics directory `data/stats/`)
6. LRU response cache (only when enabled by configuration; namespace is the extension id; caches GET 200/302 responses, hits include `X-Cache: HIT`, and cacheable response headers such as `Cache-Control` are preserved)
7. Extension `fetch` handler

Notes:

- The cache key includes the full URL (including basePath and query parameters) plus any request headers listed in `varyHeaders`. Response headers such as `Cache-Control` are set by the extension handler itself.
- Extension reload, configuration change, disabling, or deletion clears that extension's cache so new code never serves stale cached responses.
- Extension requests count toward total requests and endpoint distribution. "Clear API cache" in the admin dashboard also clears extension caches.

## Hot Reload

### Triggers

- Adding or deleting an extension directory;
- Modifying the entry file (`index.mjs` / `index.js`);
- Modifying `data/config/extensions.json` (for example, enablement, `basePath`, rate limiting, or caching);
- Manual reload via the admin API `POST /admin/api/extensions/reload`;
- When file watching is unavailable (some containers or network volumes), use the "Reload all extensions" button in the admin dashboard or the API endpoint as a fallback.

### Behavior

- Directory and file watching uses Node.js native `fs.watch` (no extra dependency); changes are debounced by about 250 ms and then synced.
- Each reload first imports the module in full, validates the contract and path conflicts, and calls `create(ctx)` to build the new extension sub-app. The current version is replaced atomically only after all of these succeed.
- **Failure rollback**: if a new version fails to load, validate, or initialize, the error is logged and shown in the admin dashboard status, while the previous version continues serving requests (status remains `loaded` with an `error`). If the initial load fails, status becomes `failed`, without affecting other extensions or built-in APIs.
- Deleting the directory or setting `enabled: false` unloads the extension (requests return 404 unless another route matches). In-flight requests using the old version finish normally, and `dispose()` is called after the reference count reaches zero.
- On graceful shutdown, watchers are closed and extension resources are allowed to clean up.
- Modifying the entry file clears that extension's response cache; reloads do not interrupt other extensions or host routes.

### Limitations

- Node.js caches ES modules by URL: **only the entry file is re-executed**. Helper files imported relatively by the entry and updates to npm dependencies themselves are not automatically reloaded on hot reload. Extensions are expected to be self-contained at this stage (a single file, or pre-bundled into one file with a bundler). Restart the service after updating the host or the extension's own npm dependencies.
- Global side effects of old modules (timers, listeners, unclosed connections, file writes, etc.) are not reclaimed automatically and must be cleaned up in `dispose()`.
- Extensions have the same privileges as the main process; hot reload is not a security boundary.

## Admin Dashboard and API

The "[EXT] API Extensions" panel under `/admin` shows read-only information:

- Whether the external extension mechanism is enabled, plus the extensions directory and configuration file paths;
- Enablement and load status of built-in APIs and external extensions (`loaded` / `failed` / `disabled`), `basePath`, version, load/reload time, and error messages;
- "Refresh Status" and "Reload All Extensions" buttons.

API endpoints (all require an administrator session; write operations require same-origin validation and the `X-Admin-Request: 1` header):

- `GET /admin/api/extensions`: returns a snapshot of extension status.
- `POST /admin/api/extensions/reload`: manually reloads external extensions. The request body can be an empty object (reload all external extensions) or `{ "id": "hello" }` to reload one external extension. Returns `{ "ok": true, "reloaded": [...], "failed": [{ "id": "...", "error": "..." }] }`. Built-in extensions do not support hot reload (returns 400).

## Deployment

### Docker Compose

The default extensions directory is under the data volume: host `./data/extensions/` (container `/app/data/extensions/`). Place extensions on the host, then set `EXTENSIONS=open` in `docker-compose.yml` and restart the container:

```yaml
environment:
  - EXTENSIONS=open
  # Optional; defaults to /app/data/extensions
  # - EXTENSIONS_DIR=/app/data/extensions
volumes:
  - ./data:/app/data
```

- When started as root, the image entrypoint script corrects ownership of `/app/data` and then drops privileges to run as the `node` user. Extension files must be readable by the container's `node` user (normal file permissions are recommended).
- If you use an additional mount or a custom `EXTENSIONS_DIR`, make sure the directory is readable by the container user. Extensions can still load if the directory is not writable; only automatic creation of the default `extensions.json` or hot-reload temporary files is unavailable (this implementation does not write into the extensions directory).
- Because the extensions directory lives inside the data volume, it persists with the data directory. `data/` is listed in `.gitignore` and is not committed to the repository.

### Node.js

```bash
EXTENSIONS=open pnpm start
# Or development mode
EXTENSIONS=open pnpm dev
```

Place extension files directly under `./data/extensions/<id>/` (the default), or set `EXTENSIONS_DIR` to another directory. With `pnpm dev` (tsx watch), the default extensions directory is inside the project package, so both `index.js` and `index.mjs` hot-reload normally; if the extensions directory is outside the project package, use `index.mjs`.

## Troubleshooting

- Check server logs for the `[Extensions]` / `[Ext:<id>]` tags, or check the error message in the "API Extensions" panel of the admin dashboard.
- Status `failed`: common causes are a missing `index.mjs` / `index.js`, the entry not being a regular file (symlinks are not supported), a module syntax error, no default-exported object, `apiVersion` other than `1`, a missing `create(ctx)`, a returned handler without `fetch`, `basePath` using a reserved path or conflicting with another extension, or invalid default configuration.
- Status `loaded` but with an error: reloading the new version failed and the service is still using the previous version. It retries automatically after you fix the file/configuration.
- Changes to `extensions.json` not taking effect: verify the JSON is valid and the extension id matches the directory name; check the logs for configuration parsing warnings.
- Changes to the entry file do not change behavior: check whether you are relying on helper files imported relatively by the entry (hot reload only re-executes the entry file). Restart the service or bundle into a single file when necessary.
- `index.js` reports a syntax error when a custom `EXTENSIONS_DIR` is outside the project package: switch to `index.mjs` or add a `package.json` containing `{"type":"module"}` in the extension directory.
