import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

// 动态全量加载词表：locales/<lang>/<ns>.json 自动注册，新增命名空间文件无需改这里
// （i18n codemod 会按命名空间产出词表，见 scripts/i18n-codemod.mjs）。
const modules = import.meta.glob('../locales/*/*.json', { eager: true }) as Record<string, { default?: object }>;

const resources: Record<string, Record<string, object>> = {};
for (const [p, mod] of Object.entries(modules)) {
  const m = p.match(/locales\/([^/]+)\/([^/]+)\.json$/);
  if (!m) continue;
  const [, lang, ns] = m;
  (resources[lang] ??= {})[ns] = mod.default ?? mod;
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: 'zh-CN',
    defaultNS: 'common',
    ns: Object.keys(resources['zh-CN'] ?? {}),
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'webcraft-locale',
    },
  });

export default i18n;
