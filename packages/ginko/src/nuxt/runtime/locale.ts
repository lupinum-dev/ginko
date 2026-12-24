// The language of a site path as ginko-i18n resolves it, for code that runs outside a component or before the router
// (no `useI18n()` there): the bundle plugin and the preview listener.
import { localeFromPath } from '@lupinum/ginko-i18n/core'
import { config as i18nConfig } from '#ginko-i18n/config.mjs'
import type { Locale } from '../../internal.ts'

export const localeOfPath = (path: string) => (localeFromPath(path, i18nConfig) ?? i18nConfig.defaultLocale) as Locale
