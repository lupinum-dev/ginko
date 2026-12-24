// The Studio catalogs: every language has the same keys and the same ICU parameters.
import { compileTree } from '@lupinum/ginko-i18n/compile'
import { describe, expect, it } from 'vitest'
import de from '../i18n/de.json'
import en from '../i18n/en.json'
import es from '../i18n/es.json'
import fr from '../i18n/fr.json'

describe('catalogs', () => {
  // Wrong behaviour caught: a key or parameter exists in one language only, so a person sees an empty gap or a missing text.
  it.each([['en', en], ['es', es], ['fr', fr]])('%s has the keys and ICU parameters of German', (_locale, raw) => {
    const base = compileTree(de).params
    expect(Object.keys(base).length).toBeGreaterThan(300)
    const params = compileTree(raw).params
    expect(Object.keys(params).sort()).toEqual(Object.keys(base).sort())
    for (const [key, names] of Object.entries(base)) expect([...(params[key] ?? [])].sort(), key).toEqual([...names].sort())
  })

  // Wrong behaviour caught: the button says "Take back" but its questions and the stopped-yearly text say "cancel" (or
  // "Anular", "Annuler"), so one action has two names.
  it.each([['de', de, /aufheb|hebe\b.*\bauf\b/], ['en', en, /take (it )?back/], ['es', es, /ret[ií]r/], ['fr', fr, /retir/]] as const)('%s: a change is taken away with one verb', (_locale, raw, verb) => {
    expect(raw.dated.cancel.toLowerCase()).toMatch(verb)
    for (const key of ['cancelQuestion', 'cancelYearlyQuestion', 'stoppedYearly'] as const) expect(raw.dated[key].toLowerCase(), key).toMatch(verb)
  })
})
