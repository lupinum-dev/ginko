// How the Studio writes a value into a notice: money, number and day in the Studio's language, text in the site's.
import { describe, expect, test } from 'vitest'
import { createFormatters, createTranslator } from '@lupinum/ginko-i18n/core'
import { compileCatalogs } from '@lupinum/ginko-i18n/compile'
import { f } from '@lupinum/ginko/internal'
import en from '../i18n/en.json'
import de from '../i18n/de.json'
import { changesText } from '../app/utils/content'

const words = (language: 'en' | 'de') => {
  const messages = compileCatalogs({ de, en })[language]
  return { t: createTranslator({ messages, language }).t, format: createFormatters(language), currency: 'EUR' as const }
}
const fields = { name: f.text('Name'), price: f.money('Preis'), seats: f.number('Plätze', { min: 0, max: 99, step: 0.5 }), day: f.date('Tag') }
const values = { name: { de: 'Suppe' }, price: { amount: 1290 }, seats: 12.5, day: '2026-12-07' }

describe('changesText', () => {
  // Wrong behaviour caught: an English Studio of a German site reads "Preis 12,90 €" (money in the site's language)
  // beside "Tag 12/7/2026" (day in the Studio's): two languages in one line.
  test.each([
    ['en', 'Preis €12.90, Plätze 12.5, Tag 12/7/2026'],
    ['de', 'Preis 12,90 €, Plätze 12,5, Tag 7.12.2026'],
  ] as const)('the Studio in %s, the site in de', (language, expected) => {
    expect(changesText(fields, ['price', 'seats', 'day'], values, 'de', words(language)).replace(/ /g, ' ')).toBe(expected)
  })
})
