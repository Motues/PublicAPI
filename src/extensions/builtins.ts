import { config } from '../utils/config.js';
import musicRoutes from '../routes/api/music.js';
import avatarRouter from '../routes/api/avatar.js';
import emojiRouter from '../routes/api/emoji.js';
import type { ExtensionModule } from './types.js';

export interface BuiltinExtensionDefinition {
  id: string;
  enabled: boolean;
  module: ExtensionModule;
}

/**
 * 把内置的 music / avatar / emoji 接口适配成标准扩展模块。
 *
 * 开关仍由环境变量 MUSIC / AVATAR / EMOJI 决定，路径、响应格式、缓存 TTL、
 * 跳过缓存条件等行为与迁移前完全一致，只是统一走扩展运行时中间件链。
 */
export const getBuiltinExtensions = (): BuiltinExtensionDefinition[] => [
  {
    id: 'music',
    enabled: config.musicOpen,
    module: {
      apiVersion: 1,
      name: 'Music API',
      description: '音乐接口（Meting），支持网易云、QQ 音乐等平台',
      defaults: {
        basePath: '/music',
        rateLimit: { maxRequests: 600, windowMs: 60 * 1000 },
        cache: {
          ttlSeconds: 60 * 30,
          max: 300,
          // 上游超时/风控会返回空数组或不含歌名的空详情，这类失败结果不缓存
          skipWhen: (data: any) => {
            if (Array.isArray(data)) return data.length === 0;
            if (data && typeof data === 'object' && 'name' in data && !data.name) return true;
            return false;
          },
        },
      },
      create: () => ({
        fetch: (request) => musicRoutes.fetch(request),
      }),
    },
  },
  {
    id: 'avatar',
    enabled: config.avatarOpen,
    module: {
      apiVersion: 1,
      name: 'Avatar API',
      description: '头像生成接口（Boring Avatar），集成 WeAvatar / Cravatar 镜像源',
      defaults: {
        basePath: '/avatar',
        rateLimit: { maxRequests: 600, windowMs: 60 * 1000 },
        cache: { ttlSeconds: 60 * 10, max: 200 },
      },
      create: () => ({
        fetch: (request) => avatarRouter.fetch(request),
      }),
    },
  },
  {
    id: 'emoji',
    enabled: config.emojiOpen,
    module: {
      apiVersion: 1,
      name: 'Emoji API',
      description: 'OwO 格式表情数据接口，兼容 Twikoo / Artalk / Waline',
      defaults: {
        basePath: '/emoji',
        rateLimit: { maxRequests: 600, windowMs: 60 * 1000 },
        // 表情数据按请求域名生成图片绝对地址，缓存键需要带上 host，避免多域名串数据
        cache: {
          ttlSeconds: 60 * 30,
          max: 300,
          varyHeaders: ['host', 'x-forwarded-host', 'x-forwarded-proto'],
        },
      },
      create: () => ({
        fetch: (request) => emojiRouter.fetch(request),
      }),
    },
  },
];
