/**
 * 轻量 i18n 类型定义。
 *
 * 词典使用嵌套对象组织，查询时通过点号路径访问（例如 home.systemInfo），
 * 便于按页面拆分文案，也方便新增语言时只翻译需要的子集。
 */

export type Messages = {
  [key: string]: string | Messages;
};

export type TranslateParams = Record<string, string | number>;

export type Translator = (key: string, params?: TranslateParams) => string;

export type LocaleDirection = 'ltr' | 'rtl';

export interface LocaleDefinition {
  /** BCP 47 语言代码，例如 zh-CN、en */
  code: string;
  /** 语言的原生名称，用于语言切换器 */
  name: string;
  /** <html lang> 与 Content-Language 使用的值，缺省等于 code */
  htmlLang?: string;
  /** 书写方向，默认 ltr */
  dir?: LocaleDirection;
}

export interface LocaleBundle extends LocaleDefinition {
  messages: Messages;
}

/** 允许新增语言只提供部分翻译，缺失的键会回退到默认语言 */
export type DeepPartialMessages<T> = {
  [K in keyof T]?: T[K] extends string ? string : T[K] extends object ? DeepPartialMessages<T[K]> : never;
};
