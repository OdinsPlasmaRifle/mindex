// Every word the app shows comes from a language file in `locales/`, looked
// up by key through i18next. This module is the one place that knows which
// languages exist; the main process and the windows each load it and keep
// their own instance.
//
// To add a language: copy `locales/en.json` to `locales/<code>.json`,
// translate the values (never the keys), and list it in `resources` below.
// English is the reference: its keys are what the type-checker knows, and
// what is shown wherever another language has no entry.
import i18next, { type i18n as I18n, type Module, type TFunction } from 'i18next'
import en from './locales/en.json'

export const FALLBACK_LANGUAGE = 'en'

export const resources = {
  en: { translation: en }
} as const

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: (typeof resources)['en']
  }
}

export const i18n: I18n = i18next.createInstance()

/**
 * Loads the language files and picks the one for `locale` ("en-GB" falls back
 * to "en", anything unknown to English). The files are bundled in, so this
 * finishes at once: `t` works on the next line.
 */
export function initI18n(locale: string, ...plugins: Module[]): void {
  for (const plugin of plugins) i18n.use(plugin)
  void i18n.init({
    resources,
    lng: locale || FALLBACK_LANGUAGE,
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: Object.keys(resources),
    nonExplicitSupportedLngs: true,
    initAsync: false,
    // React escapes what it renders, and nothing here is put into HTML by hand.
    interpolation: { escapeValue: false },
    returnNull: false
  })
}

/** Looks up a key. For code that is not a React component; those use `useTranslation`. */
export const t: TFunction = i18n.t.bind(i18n)
