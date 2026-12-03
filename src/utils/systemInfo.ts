import os from 'os';
import fs from 'fs';
import { fileURLToPath } from 'node:url';

/** package.json 读取失败时使用的兜底版本号 */
const FALLBACK_VERSION = '0.0.0';

let cachedVersion: string | undefined;

/**
 * 读取 package.json 里的版本号。
 *
 * 源码（src/utils）与构建产物（dist/utils）都位于项目根目录下两层，
 * `../../package.json` 在开发与生产环境都能解析到；读取失败时回退到 0.0.0。
 */
export function getAppVersion(): string {
  if (cachedVersion !== undefined) {
    return cachedVersion;
  }

  try {
    const pkgPath = fileURLToPath(new URL('../../package.json', import.meta.url));
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: unknown };
    const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
    cachedVersion = version || FALLBACK_VERSION;
  } catch {
    cachedVersion = FALLBACK_VERSION;
  }

  return cachedVersion;
}

export function getSimpleOSName(): string {
  const platform = os.platform();
  const release = os.release();
  
  if (platform === 'win32') {
    const versionMap: Record<string, string> = {
      '11.0': 'Windows 11',
      '10.0': 'Windows 10',
      '6.3': 'Windows 8.1',
      '6.2': 'Windows 8',
      '6.1': 'Windows 7',
      '6.0': 'Windows Vista',
      '5.1': 'Windows XP'
    };
    
    for (const [key, value] of Object.entries(versionMap)) {
      if (release.startsWith(key)) {
        return value;
      }
    }
    return `Windows ${release}`;
  }
  
  if (platform === 'darwin') {
    const darwinVersion = parseInt(release.split('.')[0]);
    const macosMap: Record<number, string> = {
      23: 'macOS 14 Sonoma',
      22: 'macOS 13 Ventura',
      21: 'macOS 12 Monterey',
      20: 'macOS 11 Big Sur',
      19: 'macOS 10.15 Catalina',
      18: 'macOS 10.14 Mojave',
      17: 'macOS 10.13 High Sierra',
      16: 'macOS 10.12 Sierra'
    };
    return macosMap[darwinVersion] || `macOS ${release}`;
  }
  
  if (platform === 'linux') {
    const isDocker = checkIfRunningInDocker();
    
    if (isDocker) {
      const shortVersion = release.split('.').slice(0, 2).join('.');
      return `Linux ${shortVersion}`;
    }
    
    try {
      if (fs.existsSync('/etc/os-release')) {
        const content = fs.readFileSync('/etc/os-release', 'utf-8');
        const nameMatch = content.match(/^NAME=["']?([^"'\n]+)["']?$/m);
        const versionMatch = content.match(/^VERSION_ID=["']?([^"'\n]+)["']?$/m);
        const prettyNameMatch = content.match(/^PRETTY_NAME=["']?([^"'\n]+)["']?$/m);
        
        if (prettyNameMatch) {
          return prettyNameMatch[1].replace(/ LTS$/, '');
        }
        
        if (nameMatch && versionMatch) {
          const name = nameMatch[1].replace(/ LTS$/, '');
          const version = versionMatch[1];
          return `${name} ${version}`;
        }
      }
    } catch (e) {
    }
    
    const shortVersion = release.split('.').slice(0, 2).join('.');
    return `Linux ${shortVersion}`;
  }
  
  return `${platform} ${release}`;
}


function checkIfRunningInDocker(): boolean {
  try {
    return fs.existsSync('/.dockerenv') || 
           fs.existsSync('/run/.containerenv') ||
           (fs.existsSync('/proc/1/cgroup') && 
            fs.readFileSync('/proc/1/cgroup', 'utf-8').includes('docker'));
  } catch (e) {
    return false;
  }
}

export function getSystemInfo() {
  const isDocker = checkIfRunningInDocker();
  
  return {
    osName: getSimpleOSName(),
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    uptime: os.uptime(),
    cpus: os.cpus().length,
    totalMemory: os.totalmem(),
    freeMemory: os.freemem(),
    isDocker: isDocker,
    nodeVersion: process.version,
    containerId: os.hostname()
  };
}