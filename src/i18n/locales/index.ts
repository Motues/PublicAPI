import type { LocaleBundle } from '../types.js';
import { zhCN } from './zh-CN.js';
import { en } from './en.js';

/**
 * 已注册语言列表。
 *
 * 新增语言：在 locales/ 下新增词典文件，然后在这里 import 并追加到数组；
 * 可选在 doc/<name>/ 下补充 README.<code>.md 文档翻译。
 */
export const localeBundles: LocaleBundle[] = [zhCN, en];

export { zhCN, en };
