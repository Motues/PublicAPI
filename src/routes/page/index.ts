import { getStats } from '../../utils/middleware/counter.js';
import { config } from '../../utils/config.js';
import { loadServices, loadSiteConfig } from '../../utils/dataLoader.js';
import { getAppVersion, getSystemInfo } from '../../utils/systemInfo.js';
import { escapeHtml, jsonForScript } from '../../utils/html.js';
import {
  htmlLangAttributes,
  renderLanguageSwitcher,
  resolveRequestLocale,
} from '../../i18n/http.js';

const osName = getSystemInfo().osName || 'Unknown OS';
const RELEASES_URL = 'https://github.com/Motues/PublicAPI/releases';
/** 当前版本对应的 GitHub Release 地址；取不到版本时回退到 latest */
const getReleaseUrl = (version: string): string =>
  version === '0.0.0' ? `${RELEASES_URL}/latest` : `${RELEASES_URL}/tag/v${version}`;

export const indexPage = async (c) => {
  const currentLocale = resolveRequestLocale(c);
  const tr = currentLocale.t;
  const stats = await getStats();
  const appVersion = getAppVersion();
  const releaseUrl = getReleaseUrl(appVersion);
  const versionLabel = appVersion === '0.0.0' ? tr('home.versionUnknown') : `v${appVersion}`;
  const currentTime = new Intl.DateTimeFormat(currentLocale.htmlLang, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Shanghai',
  }).format(new Date());
  const currentYear = new Date().getFullYear();
  const services = loadServices(), siteConfig = loadSiteConfig();

  const siteName = escapeHtml(siteConfig.siteName || 'Public API Server');
  const siteDescriptions = siteConfig.description.length > 0 ? siteConfig.description : ['Welcome to Public API Server'];
  const siteFooter = escapeHtml(siteConfig.footer || tr('home.defaultFooter'));

  const serviceCards = services.map(service => {
    const isOnline = service.status === 'open';
    return `
      <a class="api-item" href="${escapeHtml(service.url)}" target="_blank" rel="noopener noreferrer">
        <span>${escapeHtml(service.name)}</span>
        <span class="status-dot ${isOnline ? 'on' : 'off'}"></span>
      </a>`;
  }).join('\n');

  return c.html(`
    <!DOCTYPE html>
    <html ${htmlLangAttributes(currentLocale)}>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d1117">
      <title>${siteName}</title>
      <link rel="stylesheet" href="https://fonts.font.im/css2?family=Noto+Serif+SC:wght@400;700&display=swap">
      <style>
        :root {
          color-scheme: light dark;
          --border-color: #333333;
          --bg-color: #ffffff;
          --text-color: #24292e;
          --muted-color: #666666;
          --subtle-color: #888888;
          --line-color: #dddddd;
          --accent-color: #067ece;
          --soft-bg: #fafafa;
          --badge-bg: #f0f0f0;
          --badge-text: #000000;
          --success-color: #28a745;
          --danger-color: #dd4c4c;
          --hover-bg: #333333;
          --hover-text: #ffffff;
        }

        @media (prefers-color-scheme: dark) {
          :root {
            --border-color: #30363d;
            --bg-color: #0d1117;
            --text-color: #c9d1d9;
            --muted-color: #8b949e;
            --subtle-color: #8b949e;
            --line-color: #30363d;
            --accent-color: #58a6ff;
            --soft-bg: #161b22;
            --badge-bg: #21262d;
            --badge-text: #e6edf3;
            --success-color: #3fb950;
            --danger-color: #f85149;
            --hover-bg: #ffffff;
            --hover-text: #000000;
          }
        }

        body { max-width: 600px; margin: 40px auto; padding: 20px; font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace, 'Noto Serif SC', -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif; background-color: var(--bg-color);color: var(--text-color);line-height: 1.5; }
        .box { border: 1px solid var(--border-color); padding: 20px; margin-bottom: 25px; position: relative; }
        .box-title { position: absolute; top: -12px; left: 20px; background: var(--bg-color); padding: 0 10px; font-size: 14px; font-weight: bold; }
        .sys-header { text-align: center; margin-bottom: 20px; }
        .sys-title { font-size: 24px; margin: 10px 0; border-bottom: 2px solid var(--accent-color); display: inline-block; }
        .sys-desc { font-size: 14px; color: var(--muted-color); min-height: 20px; margin-top: 8px; }
        .typewriter-text { border-right: 2px solid var(--accent-color); animation: blink 0.7s step-end infinite; }
        @keyframes blink { 50% { border-color: transparent; } }
        .api-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-top: 15px; }
        .api-item { border: 1px solid var(--line-color); padding: 10px 15px; display: flex; justify-content: space-between; align-items: center; text-decoration: none; color: inherit; transition: all 0.2s ease; cursor: pointer; }
        .api-item:hover { border-color: var(--border-color); background: var(--soft-bg); }
        .status-dot { height: 8px; width: 8px; border-radius: 50%; display: inline-block; margin-right: 5px; }
        .on { background-color: var(--success-color); }
        .off { background-color: var(--danger-color); }
        .stats-info { margin-top: 15px; padding-top: 15px; border-top: 1px dashed var(--line-color); }
        .stats-info .stats-row {display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 14px; }
        .stats-label::before { content: "> "; color: var(--accent-color); font-weight: bold; }
        .stats-value b { color: var(--badge-text); background: var(--badge-bg); padding: 0 6px; border-radius: 2px; }
        .version-link { color: var(--accent-color); text-decoration: none; border-bottom: 1px dashed var(--accent-color); }
        .version-link:hover { border-bottom-style: solid; }
        .footer { margin-top: 25px; padding: 15px; border: 1px solid var(--border-color); text-align: center; font-size: 12px; color: var(--muted-color); }
        .footer a { color: var(--text-color); text-decoration: none; font-weight: bold; border-bottom: 1px solid var(--line-color); padding: 0 2px; transition: 0.2s; }
        .footer a:hover { color: var(--hover-text); background-color: var(--hover-bg); border-bottom-color: var(--hover-bg); }
        hr { border: 0; border-top: 1px dashed var(--line-color); margin: 20px 0; }
        .cmd { color: var(--accent-color); }
        #intro-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: var(--bg-color); display: flex; justify-content: center; align-items: center; z-index: 9999; transition: opacity 0.8s ease-out, visibility 0.8s ease-out; }
        #intro-overlay.fade-out { opacity: 0; visibility: hidden; }
        #intro-text { font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace, 'Noto Serif SC', -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 20px; color: var(--text-color); padding-right: 5px; text-align: center; display: inline-block; }
        #intro-text::after { content: '|'; animation: blink 0.7s step-end infinite; color: var(--accent-color); margin-left: 2px; }
        #main-content {  opacity: 0; transition: opacity 0.6s ease-in; }
        #main-content.visible { opacity: 1; }
        .footer-lang { margin-top: 8px; }
        .lang-switch { display: inline-flex; align-items: center; gap: 6px; }
        .lang-switch .lang-link { color: inherit; text-decoration: none; opacity: 0.75; font-weight: normal; border: 0; padding: 0; background: none; }
        .lang-switch .lang-link:hover { color: inherit; background: none; border: 0; opacity: 1; text-decoration: underline; }
        .lang-switch .lang-link.active { opacity: 1; font-weight: bold; }
        .lang-switch .lang-sep { opacity: 0.4; }
      </style>
    </head>
    <body>

      <div id="intro-overlay">
        <div id="intro-text"></div>
      </div>

      <div class="main-content" id="main-content">
        <div class="box">
          <div class="box-title">${escapeHtml(tr('home.systemInfo'))}</div>
          <div class="sys-header">
              <div class="sys-title">${siteName}</div>
              <div class="sys-desc"><span id="typewriter" class="typewriter-text"></span></div>
          </div>
          <div>${escapeHtml(tr('home.os'))}: <span style="float:right">${escapeHtml(osName)}</span></div>
          <div>${escapeHtml(tr('home.framework'))}: <span style="float:right">Node.js / Hono</span></div>
          <div>${escapeHtml(tr('home.version'))}: <span style="float:right"><a class="version-link" href="${escapeHtml(releaseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(versionLabel)}</a></span></div>
          <div>${escapeHtml(tr('home.systemTime'))}: <span id="system-time" style="float:right">${escapeHtml(currentTime)}</span></div>
          <div>${escapeHtml(tr('home.status'))}: <span style="float:right; color: var(--success-color);">${escapeHtml(tr('home.statusOk'))}</span></div>
          <div class="stats-info">
            <div class="stats-row">
              <span class="stats-label">${escapeHtml(tr('home.totalRequests'))}</span>
              <span class="stats-value"><b>${stats.total}</b>${escapeHtml(tr('home.requestCountSuffix'))}</span>
            </div>
            <div class="stats-row">
              <span class="stats-label">${escapeHtml(tr('home.todayRequests'))}</span>
              <span class="stats-value"><b>${stats.today}</b>${escapeHtml(tr('home.requestCountSuffix'))}</span>
            </div>
          </div>
        </div>

        <div class="box">
          <div class="box-title">${escapeHtml(tr('home.serviceDirectory'))}</div>
          <div class="api-grid">
            <a class="api-item" href="/docs/meting">
              <span>${escapeHtml(tr('home.musicService'))}</span>
              <span class="status-dot ${config.musicOpen ? 'on' : 'off'}"></span>
            </a>
            <a class="api-item" href="/docs/boring-avatar">
              <span>${escapeHtml(tr('home.avatarService'))}</span>
              <span class="status-dot ${config.avatarOpen ? 'on' : 'off'}"></span>
            </a>
            <a class="api-item" href="/docs/emoji">
              <span>${escapeHtml(tr('home.emojiService'))}</span>
              <span class="status-dot ${config.emojiOpen ? 'on' : 'off'}"></span>
            </a>
            ${serviceCards}
          </div>
          <div style="margin-top: 15px; font-size: 13px; color: var(--subtle-color);">
              ${escapeHtml(tr('home.clickCardHint'))}
          </div>
        </div>

        <div class="footer">
          © ${currentYear} <a href="https://github.com/Motues/PublicAPI" target="_blank" rel="noopener noreferrer">Public API</a>
          <br>
          <span style="opacity: 0.8; margin-top: 8px; display: inline-block;">
            ${siteFooter}
          </span>
          <div class="footer-lang">${renderLanguageSwitcher(c, currentLocale)}</div>
        </div>
      </div>

      <script>
        const descriptions = ${jsonForScript(siteDescriptions)};

        (function() {
          const timeElement = document.getElementById('system-time');
          if (!timeElement) return;

          // 以服务端时间为基准，用客户端流逝时间推算，避免依赖访客本机时钟是否准确
          const serverTimestamp = ${Date.now()};
          const clientTimestamp = Date.now();
          const formatter = new Intl.DateTimeFormat(${jsonForScript(currentLocale.htmlLang)}, {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
            timeZone: 'Asia/Shanghai'
          });

          function tickClock() {
            const elapsed = Date.now() - clientTimestamp;
            timeElement.textContent = formatter.format(new Date(serverTimestamp + elapsed));
          }

          tickClock();
          setInterval(tickClock, 1000);
        })();

        (function() {
          const element = document.getElementById('typewriter');
          let textIndex = Math.floor(Math.random() * descriptions.length);
          let charIndex = 0;
          let isDeleting = false;
          let typeSpeed = 100;

          function typeWriter() {
            const currentText = descriptions[textIndex];

            if (isDeleting) {
              element.textContent = currentText.substring(0, charIndex - 1);
              charIndex--;
              typeSpeed = 50;
            } else {
              element.textContent = currentText.substring(0, charIndex + 1);
              charIndex++;
              typeSpeed = 100;
            }

            if (!isDeleting && charIndex === currentText.length) {
              typeSpeed = 2000;
              isDeleting = true;
            } else if (isDeleting && charIndex === 0) {
              isDeleting = false;
              textIndex = (Math.floor(Math.random() * descriptions.length)) % descriptions.length;
              typeSpeed = 500;
            }

            setTimeout(typeWriter, typeSpeed);
          }

          typeWriter();
        })();

        (function() {
          const introOverlay = document.getElementById('intro-overlay');
          const introText = document.getElementById('intro-text');
          const mainContent = document.getElementById('main-content');

          let descIndex = Math.floor(Math.random() * descriptions.length);
          let charIndex = 0;
          let typeSpeed = 80;

          function introTypeWriter() {
            const currentDesc = descriptions[descIndex];

            if (charIndex < currentDesc.length) {
              introText.textContent = currentDesc.substring(0, charIndex + 1);
              charIndex++;
              setTimeout(introTypeWriter, typeSpeed);
            } else {
              setTimeout(() => {
                introOverlay.classList.add('fade-out');
                setTimeout(() => {
                  mainContent.classList.add('visible');
                }, 300);
              }, 1000);
            }
          }

          setTimeout(introTypeWriter, 300);
        })();
      </script>

    </body>
    </html>
  `);
}
