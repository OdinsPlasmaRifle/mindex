// Language for a window. Imported first by `main.tsx`. Components read words
// with the `useTranslation` hook; anything else imports `t` from here.
import { initReactI18next } from 'react-i18next'
import { i18n, initI18n } from '../../shared/i18n'

initI18n(navigator.language, initReactI18next)
document.documentElement.lang = i18n.resolvedLanguage ?? i18n.language
document.title = i18n.t('app.name')

export { t } from '../../shared/i18n'
