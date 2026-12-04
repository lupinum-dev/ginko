// @vitest-environment happy-dom
// The name of a period entry (`repeats`) wherever the Studio shows an entry's title.
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h } from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import { serializeSchema } from '@lupinum/ginko/internal'
import restaurant from '../../../sites/restaurant/ginko.config'
import { useI18n } from '#imports'
import { titleOf } from '../app/utils/content'
import { STUDIO_SITE } from '../app/utils/labels'

vi.stubGlobal('useI18n', useI18n)
afterEach(() => vi.useRealTimers())
const schema = serializeSchema(restaurant)
const site = { main: () => 'de', currency: () => 'EUR', timeZone: () => 'Europe/Vienna' }

// Wrong behaviour caught: a lunch week is named "Woche ab 07.12.2026" in a heading, a toast or a row, while its sheet
// says "Woche vom 7.–13. Dez." (core `entryTitle` reads a date field as its label and the day).
test('a period entry reads as its sheet does; an entry of another area keeps its title', () => {
  vi.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z'), toFake: ['Date'] })
  const lunch = schema.bricks.lunch!
  const menu = schema.bricks.menu!
  const text = mount(defineComponent({ setup: () => () => h('p', [titleOf(lunch, { weekOf: '2026-12-07' }, 'de'), titleOf(menu, { name: { de: 'Suppe' } }, 'de')].join('|')) }), { global: { provide: { [STUDIO_SITE as symbol]: site, 'ginko:week': computed(() => schema.week) } } }).text()
  expect(text).toBe('Woche vom 7.–13. Dez.|Suppe')
})
