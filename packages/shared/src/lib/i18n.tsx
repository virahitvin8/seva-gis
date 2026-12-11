import type { Lang, Catalog } from './i18nCatalog'
import { CATALOGS, type Lang as LangType, isLang, STORE_KEY } from './i18nCatalog'

export type { Lang, Catalog }

export const useI18n = (lang?: LangType) => {
  // In the shared package, we'll use the lang from context or default to 'en'
  const resolvedLang: LangType = lang || 'en'
  const catalog: Catalog = CATALOGS[resolvedLang]

  const t = (key: string): string => {
    const value = catalog[key]
    return value !== undefined ? value : key
  }

  return { lang: resolvedLang, t }
}

export { CATALOGS, isLang, STORE_KEY }