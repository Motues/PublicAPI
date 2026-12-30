# AGENTS.md

Guide for AI coding agents working in this repository. Keep changes focused, verify them, and follow the conventions below.

## Project Overview

PublicAPI is a self-hosted collection of public API endpoints (Meting music, Boring Avatar, OwO Emoji) plus hot-reloadable ESM API extensions, built with Hono on Node.js >= 20 and TypeScript (ESM, strict mode). It also serves a bilingual homepage, documentation, and an admin dashboard.

## Commands

- Install dependencies: `pnpm install` (pnpm is pinned via `packageManager`).
- Dev server (watch): `pnpm dev`.
- Type-check: `pnpm check`.
- Build to `dist/`: `pnpm build`.
- Run tests: `pnpm test` (Node test runner via tsx).
- Start production build: `pnpm start`.
- Sync emoji assets: `pnpm emoji:sync` / `pnpm emoji:record`.

Run `pnpm check` and `pnpm test` after changes; run `pnpm build` when touching the server entry or anything affecting emitted output.

## Repository Layout

- `src/index.ts`: server bootstrap, startup/shutdown, signals.
- `src/app.ts`: Hono app assembly, static files, health check, route mounting.
- `src/extensions/`: extension contract, validation, manager, runtime, built-in extension adapters. Built-in music/avatar/emoji APIs run through the same extension dispatch chain as external extensions (CORS, rate limit, access log, analytics, LRU cache).
- `src/routes/api/`: music, avatar, emoji, and admin JSON APIs.
- `src/routes/page/`: homepage, docs, and admin HTML pages.
- `src/controllers/`, `src/thirdparty/meting/`: API logic and Meting providers.
- `src/utils/`: config, logging, paths, data loaders, atomic file writes, middleware, auth, network helpers.
- `src/i18n/`: dependency-free i18n core, client helper, locale dictionaries (`locales/zh-CN.ts`, `locales/en.ts`).
- `tests/`: security, extensions, i18n, meting tests using `node:test`.
- `scripts/`: emoji asset synchronization.
- `doc/<name>/`: per-API docs (`README.md` English, `README.zh-CN.md` Chinese).
- `public/`: static assets (emoji images, etc.). `data/` (runtime config, stats, extensions) is not committed.

## Coding Conventions

- Use ESM and TypeScript; import local modules with the `.js` extension (required for Node ESM output).
- Keep functions small and typed; avoid `any` where practical (strict mode is on, `noImplicitAny` is off).
- Match the existing style: 2-space indentation, single quotes, semicolons omitted only where already absent in the surrounding file.
- Frontend HTML/JS is rendered server-side without a build step for pages; charts use inline SVG; avoid adding frontend dependencies.
- Static file paths are served under `/static/*` from `PUBLIC_DIR`.
- Configuration is read from environment variables at startup (`src/utils/config.ts`); runtime files in `data/config/` hot-reload without restart.
- Treat `data/config/*.json` as user data: preserve unknown fields, validate before writing, and use atomic writes.
- Security-sensitive areas (auth, sessions, CORS, IP trust, rate limits, setup tokens) require careful review. Never trust forwarded IP headers unless explicitly configured; escape values injected into HTML/JS.
- Write concise comments only where intent is non-obvious; user-facing text must be localized.

## Internationalization

- Supported locales: `zh-CN` (default/fallback) and `en`. Detection order: `?lang=` > `lang` cookie > `Accept-Language` > default.
- Add new UI strings to both `src/i18n/locales/zh-CN.ts` and `src/i18n/locales/en.ts`; missing keys fall back to `zh-CN`.
- User-facing errors from public/admin APIs should respect the request locale.
- New locale: add a dictionary under `src/i18n/locales/`, register it in `locales/index.ts`, and optionally add `doc/<name>/README.<code>.md`.
- API docs are loaded from `README.<locale>.md` with fallback to `README.md`.

## API Extensions

- External extensions are pure ESM modules at `<EXTENSIONS_DIR>/<id>/index.mjs` (or `.js`), default-exporting an object with `apiVersion: 1` and `create(ctx)` returning `{ fetch }`.
- Reserved IDs: `music`, `avatar`, `emoji`. Reserved base paths: `/`, `/admin`, `/static`, `/docs`, `/healthz`, `/music`, `/avatar`, `/emoji`.
- Extension code runs in the main process with full privileges; changes hot-reload and failed reloads keep the previous version.
- Runtime overrides live in `data/config/extensions.json`; see `doc/extensions/README.md` and `src/extensions/types.ts` for the full contract.

## Tests

- Tests use `node:test` and `node:assert/strict`, imported with the `tsx` loader.
- Tests set required environment variables before dynamically importing modules (see `tests/security.test.ts`); keep tests isolated with temporary `DATA_DIR` directories.
- When adding a test file, add it to the `test` script in `package.json`.

## Changelog (CHANGELOG.md)

- Every user-facing change must first add an entry under `## Unreleased Change` in `CHANGELOG.md`. On release, move the entries into a new `## [version] - YYYY-MM-DD` section; the version must match `package.json` `version` (no `v` prefix), and dates use `YYYY-MM-DD`.
- Versions are ordered newest first. Each version has Chinese sections first, then a blank line and `### English` followed by the English sections.
- Chinese sections: `### 新增功能` / `### 体验优化` / `### 问题修复` / `### 其他变更`. English sections: `#### Added` / `#### Improved` / `#### Fixed` / `#### Other changes` (one-to-one with the Chinese). Omit any section with no entries; do not leave empty headings.
- Entry format: `- One sentence describing what was done. @GitHub username (optional note)`. Author and parenthetical note are optional; when taking over someone else's change, add `@username`.
- Describe what the user experiences, not which file changed. Documentation, build, and dependency changes go under `其他变更` / `Other changes`.
- If anything is uncertain (category, version, date, whether it is a breaking change), ask the user instead of guessing.
- Before writing, you may check Git tag annotations, commit history, and the `package.json` version.

## Pull Requests / Commits

- Keep commits scoped and use conventional prefixes such as `feat:`, `fix:`, `docs:` where consistent with history.
- Do not commit `data/` runtime state, `.env`, `node_modules/`, or `dist/` build output.
- Update relevant docs in `doc/` and `README.md` / `README.en.md` when behavior or configuration changes.
