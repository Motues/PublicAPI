import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import { logger } from '../../utils/logger.js';
import { escapeHtml } from '../../utils/html.js';
import { i18n } from '../../i18n/index.js';
import {
  htmlLangAttributes,
  renderLanguageSwitcher,
  resolveRequestLocale,
} from '../../i18n/http.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** folder -> (localeCode -> rendered HTML) */
const docCache = new Map<string, Map<string, string>>();
const docFolders = new Set<string>();

const DOCS_DIR = path.join(__dirname, '../../../doc');

/** 按语言查找文档：README.<code>.md -> README.md -> 默认语言文件 */
const findDocFile = (folderDir: string, localeCode: string): string | null => {
  const candidates = [
    `README.${localeCode}.md`,
    'README.md',
    ...(localeCode === i18n.defaultLocale ? [] : [`README.${i18n.defaultLocale}.md`]),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const filePath = path.join(folderDir, candidate);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
};

/**
 * 将文档内的语言切换链接（GitHub 上的 README.zh-CN.md、./README.md 等）
 * 改写为站内文档地址，避免在站内阅读时被带到 GitHub。
 */
const rewriteDocLinks = (html: string, currentFolder: string): string =>
  html.replace(/href="([^"]*)"/g, (match, rawHref: string) => {
    const href = rawHref.replace(/&amp;/g, '&');
    const relativeMatch = /^(?:\.\/)?README(?:\.[A-Za-z0-9-]+)?\.md(?:#.*)?$/.exec(href);
    const repoMatch = /^https:\/\/github\.com\/Motues\/PublicAPI\/(?:blob|tree)\/main\/doc\/([^/]+)\/README(?:\.[A-Za-z0-9-]+)?\.md(?:#.*)?$/.exec(href);

    let folder: string;
    let fileName: string;
    if (relativeMatch) {
      folder = currentFolder;
      fileName = href.split('#')[0]!.replace(/^\.\//, '');
    } else if (repoMatch) {
      folder = repoMatch[1]!;
      fileName = href.split('#')[0]!.split('/').pop() ?? '';
    } else {
      return match;
    }

    if (!docFolders.has(folder)) {
      return match;
    }

    const suffixMatch = /^README(?:\.([A-Za-z0-9-]+))?\.md$/i.exec(fileName);
    if (!suffixMatch) {
      return match;
    }

    const targetLocale = suffixMatch[1]
      ? i18n.matchLocale(suffixMatch[1])?.code
      : (i18n.matchLocale('en')?.code ?? i18n.defaultLocale);
    if (!targetLocale) {
      return match;
    }

    return `href="/docs/${encodeURIComponent(folder)}?lang=${encodeURIComponent(targetLocale)}"`;
  });

// --- 预加载逻辑 ---
const preloadDocs = async () => {
  try {
    if (!fs.existsSync(DOCS_DIR)) return;

    const folders = fs.readdirSync(DOCS_DIR);
    const validFolders: string[] = [];

    for (const folder of folders) {
      const folderDir = path.join(DOCS_DIR, folder);
      if (!fs.statSync(folderDir).isDirectory()) continue;
      if (i18n.locales.some((locale) => findDocFile(folderDir, locale.code))) {
        validFolders.push(folder);
        docFolders.add(folder);
      }
    }

    for (const folder of validFolders) {
      const folderDir = path.join(DOCS_DIR, folder);
      const renderedByFile = new Map<string, string>();
      const localizedDocs = new Map<string, string>();

      for (const locale of i18n.locales) {
        const filePath = findDocFile(folderDir, locale.code);
        if (!filePath) continue;

        let html = renderedByFile.get(filePath);
        if (html === undefined) {
          const rawContent = fs.readFileSync(filePath, 'utf-8');
          // 预先将 Markdown 转换为 HTML，并改写语言切换链接
          html = rewriteDocLinks(await marked(rawContent), folder);
          renderedByFile.set(filePath, html);
          logger.info(`Loaded: ${folder}/${path.basename(filePath)}`, 'Doc');
        }
        localizedDocs.set(locale.code, html);
      }

      docCache.set(folder, localizedDocs);
    }
  } catch (err) {
    logger.error('Error during preloading:', err, 'Doc');
  }
};

// 首次访问 /docs 时再加载，避免阻塞服务启动；用 Promise 复用并发请求
let docsPromise: Promise<void> | null = null;
const ensureDocsLoaded = (): Promise<void> => {
  if (!docsPromise) {
    docsPromise = preloadDocs();
  }
  return docsPromise;
};

// --- 路由处理函数 ---
export const docPage = async (c) => {
  await ensureDocsLoaded();
  const currentLocale = resolveRequestLocale(c);
  const tr = currentLocale.t;

  const subPath = c.req.param('path'); // 获取匹配路径
  const localizedDocs = docCache.get(subPath);
  const htmlContent = localizedDocs?.get(currentLocale.code) ?? localizedDocs?.get(i18n.defaultLocale);

  // 匹配失败返回错误页面
  if (!htmlContent) {
    return c.html(`
      <!DOCTYPE html>
      <html ${htmlLangAttributes(currentLocale)}>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta name="color-scheme" content="light dark">
        <title>${escapeHtml(tr('docs.notFoundTitle'))}</title>
        <style>
          :root { color-scheme: light dark; --bg-color: #ffffff; --text-color: #24292e; --danger-color: #d73a49; --link-color: #0366d6; --muted-color: #666666; }
          @media (prefers-color-scheme: dark) {
            :root { --bg-color: #0d1117; --text-color: #c9d1d9; --danger-color: #ff7b72; --link-color: #58a6ff; --muted-color: #8b949e; }
          }
          body { background: var(--bg-color); color: var(--text-color); }
          h1 { color: var(--danger-color); }
          a { color: var(--link-color); }
          .not-found-footer { margin-top: 40px; text-align: center; font-size: 12px; color: var(--muted-color); }
          .lang-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }
          .lang-switch .lang-link { color: var(--muted-color); text-decoration: none; opacity: 0.8; }
          .lang-switch .lang-link:hover { color: var(--text-color); text-decoration: underline; }
          .lang-switch .lang-link.active { color: var(--text-color); opacity: 1; font-weight: bold; }
          .lang-switch .lang-sep { opacity: 0.4; }
        </style>
      </head>
      <body>
        <div style="text-align:center; margin-top:100px; font-family:monospace;">
          <h1>${escapeHtml(tr('docs.notFoundHeading'))}</h1>
          <p>${escapeHtml(tr('docs.notFoundMessage', { path: subPath }))}</p>
          <a href="/">${escapeHtml(tr('docs.notFoundBackHome'))}</a>
        </div>
        <div class="not-found-footer">${renderLanguageSwitcher(c, currentLocale)}</div>
      </body>
      </html>
    `, 404);
  }

  // 返回页面
  return c.html(`
    <!DOCTYPE html>
    <html ${htmlLangAttributes(currentLocale)}>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d1117">
      <title>${escapeHtml(tr('docs.pageTitle', { name: subPath.toUpperCase() }))}</title>
      <style>
        :root {
          color-scheme: light dark;
          --bg-color: #ffffff;
          --text-color: #24292e;
          --muted-color: #6a737d;
          --subtle-color: #666666;
          --border-color: #333333;
          --line-color: #eeeeee;
          --accent-color: #d73a49;
          --link-color: #0366d6;
          --code-bg: #f6f8fa;
          --inline-code-bg: rgba(27,31,35,0.05);
          --scrollbar-thumb: #dddddd;
          --scrollbar-thumb-hover: #bbbbbb;
        }

        @media (prefers-color-scheme: dark) {
          :root {
            --bg-color: #0d1117;
            --text-color: #c9d1d9;
            --muted-color: #8b949e;
            --subtle-color: #8b949e;
            --border-color: #30363d;
            --line-color: #30363d;
            --accent-color: #ff7b72;
            --link-color: #58a6ff;
            --code-bg: #161b22;
            --inline-code-bg: rgba(110,118,129,0.4);
            --scrollbar-thumb: #30363d;
            --scrollbar-thumb-hover: #3f4650;
          }
        }

        body { max-width: 780px; margin: 0 auto; padding: 40px 20px; font-family: -apple-system, "SFMono-Regular", Consolas, sans-serif; line-height: 1.6; color: var(--text-color); background: var(--bg-color); }
        .doc-container { border: 1px solid var(--border-color); padding: 30px; position: relative; }
        .doc-header { position: absolute; top: -12px; left: 20px; background: var(--bg-color); padding: 0 10px; font-size: 14px; font-weight: bold; }
        h1, h2, h3 { border-bottom: 1px solid var(--line-color); padding-bottom: 0.3em; }
        pre { background: var(--code-bg); padding: 16px; border: 1px solid var(--line-color); overflow-x: auto; margin: 1em 0; }
        pre code { background: transparent !important; padding: 0 !important; border-radius: 0;color: inherit; }
        code { background: var(--inline-code-bg); padding: 0.2em 0.4em; border-radius: 3px; }
        pre::-webkit-scrollbar { height: 6px; width: 6px; }
        pre::-webkit-scrollbar-track { background: var(--code-bg); }
        pre::-webkit-scrollbar-thumb {background-color: var(--scrollbar-thumb); border-radius: 10px; }
        pre::-webkit-scrollbar-thumb:hover { background-color: var(--scrollbar-thumb-hover);}
        blockquote { border-left: 4px solid var(--accent-color); padding-left: 16px; color: var(--muted-color); margin: 0; }
        a { color: var(--link-color); text-decoration: none; word-break: break-all; overflow-wrap: break-word; }
        .back-link { margin-bottom: 20px; display: block; font-size: 14px; color: var(--subtle-color); text-decoration: none; }
        .back-link:hover { text-decoration: underline; }
        .doc-footer { margin-top: 24px; text-align: center; font-size: 12px; color: var(--muted-color); }
        .lang-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }
        .lang-switch .lang-link { color: var(--muted-color); text-decoration: none; opacity: 0.8; }
        .lang-switch .lang-link:hover { color: var(--text-color); text-decoration: underline; }
        .lang-switch .lang-link.active { color: var(--text-color); opacity: 1; font-weight: bold; }
        .lang-switch .lang-sep { opacity: 0.4; }
      </style>
    </head>
    <body>
      <a href="/" class="back-link">${escapeHtml(tr('docs.backToTerminal'))}</a>
      <div class="doc-container">
        <div class="doc-header">${escapeHtml(tr('docs.documentationLabel', { path: subPath }))}</div>
        <article class="markdown-body">
          ${htmlContent}
        </article>
      </div>
      <div class="doc-footer">${renderLanguageSwitcher(c, currentLocale)}</div>
    </body>
    </html>
  `);
};
