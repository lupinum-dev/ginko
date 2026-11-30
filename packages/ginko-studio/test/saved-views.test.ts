// @vitest-environment happy-dom
// The sort choices of a list: the words say what the order means for the type of the field.
import { mount } from '@vue/test-utils'
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import { collection, defineSite, f, serializeSchema } from '@lupinum/ginko/internal'
import { useI18n } from '#imports'
import SavedViews from '../app/components/SavedViews.vue'

const { computed, defineComponent, h, ref } = vue
Object.entries({ computed, ref, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useConvexQuery', () => ({ data: ref([]), error: ref(undefined) }))
vi.stubGlobal('useConvexMutation', () => ({ mutate: async () => {}, pending: ref(false) }))

const tag = (name: string, el: string) => defineComponent({ name, setup: (_, { slots }) => () => h(el, slots.default?.()) })
const components = { NativeSelect: tag('NativeSelect', 'select'), NativeSelectOption: tag('NativeSelectOption', 'option'), Input: tag('Input', 'input'), Button: tag('Button', 'button') }

const schema = serializeSchema(defineSite({
  site: 'cafe', name: 'Café', url: 'https://cafe.test', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: { home: { de: '/' } },
  bricks: { items: collection({ label: 'Karte', max: 50, order: 'manual', listing: { title: 'name' }, fields: { name: f.text('Name', { translate: false }), price: f.money('Preis'), seats: f.number('Plätze', { min: 0, max: 99, step: 0.5 }), day: f.date('Tag'), season: f.daterange('Saison') } }) },
}))

// Wrong behaviour caught: "Preis, A bis Z" for a money or date field (the words of a text sort on every field).
test('a sort choice names its direction by the type of the field', () => {
  const wrapper = mount(SavedViews, { props: { slug: 'cafe', brickKey: 'items', brick: schema.bricks.items! }, global: { components } })
  expect(wrapper.findAll('option').map((o) => o.text())).toEqual([
    'Standardreihenfolge',
    'Name, A bis Z', 'Name, Z bis A',
    'Preis, niedrigste zuerst', 'Preis, höchste zuerst',
    'Plätze, niedrigste zuerst', 'Plätze, höchste zuerst',
    'Tag, früheste zuerst', 'Tag, späteste zuerst',
    'Saison, früheste zuerst', 'Saison, späteste zuerst',
  ])
})
