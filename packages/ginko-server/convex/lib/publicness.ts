// "Why is this not public?" (SPEC 4.2 entries.whyNotPublic): every reason, in plain words, that an
// entry is missing on the website in one language. The rules are the ones the bundle applies
// (`statusOf`, `untranslatedMode`, `urlsFor`); this only names them.
import type { Brick, CollectionBrick, Locale } from '@lupinum/ginko'
import { todayIn, urlsFor, type Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import type { Data } from './content'
import { historyText, msg, type HistoryMsg } from './history'
import { languageLabel } from './i18n'
import { DELETED_KEPT } from './lifecycle'
import { statusOfRow } from './list'
import { leafStatus } from './translation'

/** What the person can do about it; the Studio turns the id into a button. */
export type ReasonAction = 'restore' | 'publish' | 'edit' | 'translate' | 'release'

export interface Reason {
  code: 'deleted' | 'draft' | 'scheduled' | 'no_route' | 'not_visible' | 'translation_hidden' | 'translation_fallback' | 'not_released'
  /** The reason as catalog key plus params; the reader's language and the site's zone are applied where it is shown. */
  msg: HistoryMsg
  /** German rendering of `msg`, for agents and clients that do not translate. */
  sentence: string
  /** False: the entry still shows (e.g. in the main language instead of a missing translation). */
  blocking: boolean
  action?: ReasonAction
}

export interface Publicness {
  /** True when no reason blocks. Reasons that do not block are hints only. */
  public: boolean
  reasons: Reason[]
  /** Only for a public entry whose brick has a route in this language: the page, relative and absolute. */
  path?: string
  url?: string
}

export function publicness(site: Doc<'sites'>, key: string, row: Doc<'entries'>, locale: Locale): Publicness {
  const schema = site.schema as Schema
  const brick = schema.bricks[key]!
  const zone = schema.timeZone
  const reasons: Reason[] = []
  const done = (): Publicness => ({ public: reasons.every((r) => !r.blocking), reasons })
  const reason = (code: Reason['code'], blocking: boolean, message: HistoryMsg, action?: ReasonAction): Reason =>
    ({ code, blocking, ...(action ? { action } : {}), msg: message, sentence: historyText(message, 'de', schema) })

  if (row.deletedAt) {
    reasons.push(reason('deleted', true, msg('publicness.deleted', { until: row.deletedAt + DELETED_KEPT }), 'restore'))
    return done()
  }
  // One status for the entry (D113): a draft names its plan; an entry that ended is not visible.
  const status = statusOfRow(brick, row, undefined, todayIn(zone), schema.week)
  const planned = status.waiting.find((w) => w.kind === 'planned')
  if (status.now === 'draft') {
    reasons.push(planned
      ? reason('scheduled', true, msg('publicness.scheduled', { at: planned.at, zone }), 'publish')
      : reason('draft', true, msg('publicness.draft'), 'publish'))
  }
  const route = brick.kind === 'collection' ? brick.route?.[locale] : undefined
  if (!route) {
    reasons.push(reason('no_route', false, msg(brick.kind === 'collection' && brick.route ? 'publicness.noRouteLocale' : 'publicness.noRoute', { brick: brick.label })))
  }
  if (status.now === 'ended') {
    reasons.push(reason('not_visible', true, msg('publicness.notVisible'), 'edit'))
  }
  if (locale !== schema.locales[0]) {
    const status = leafStatus(schema, key, row, locale)
    if (status.missing.length || status.outdated.length) {
      const what = status.missing.length && status.outdated.length ? 'both' : status.missing.length ? 'missing' : 'outdated'
      // Languages by name in the reader's language, never as codes.
      const lang = languageLabel(locale)
      const main = languageLabel(schema.locales[0]!)
      // Opt-in `untranslated: 'fallback'` on a routed collection: listed in this language, linked to its main-language page.
      const fallback = status.page === 'mainPage' ? 'publicness.translationFallbackMainPage' : 'publicness.translationFallback'
      // Only a missing text hides an entry; an outdated one never does (D5).
      reasons.push(status.page === 'hidden'
        ? reason('translation_hidden', true, msg('publicness.translationHidden', { locale: lang, brick: brick.label }), 'translate')
        : reason('translation_fallback', false, msg(fallback, { locale: lang, what, main }), 'translate'))
    }
  }
  if (site.release === null) {
    reasons.push(reason('not_released', true, msg('publicness.notReleased'), 'release'))
  }

  const out = done()
  if (out.public && route) {
    const entry = { id: row._id, order: row.order, data: row.data as Data, prints: row.prints }
    const path = urlsFor(schema, key, brick as CollectionBrick, entry)[locale]
    if (path) return { ...out, path, url: `${schema.url.replace(/\/+$/, '')}${path}` }
  }
  return out
}
