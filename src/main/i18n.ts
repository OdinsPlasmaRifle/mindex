// Language for the main process: menus, dialogs, errors sent to a window.
// Imported first by `index.ts`, so every other module can call `t` freely,
// though never at module level: the system's language is only known once the
// app is ready, when `useSystemLanguage` switches to it.
import { app } from 'electron'
import { FALLBACK_LANGUAGE, i18n, initI18n } from '../shared/i18n'

initI18n(FALLBACK_LANGUAGE)

export function useSystemLanguage(): void {
  void i18n.changeLanguage(app.getLocale())
}

export { t } from '../shared/i18n'
