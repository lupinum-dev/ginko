// @vitest-environment happy-dom
// The mark `v-ginko` (slice 6, section 1; "Judged by" 5). Wrong behaviour caught: the directive writes the wrong id, or
// an attribute for a missing entry, or writes it on the public website (outside the Studio's frame, or in the server's
// HTML); a single has no id to mark it with.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, nextTick, ref, withDirectives, type Ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { expect, test } from 'vitest'
import type { Locale } from '../src/index.ts'
import type { Bundle } from '../src/internal.ts'
import { ginkoMark } from '../src/nuxt/runtime/mark.ts'
import { BUNDLE_STATE, TODAY_STATE, useGinko } from '../src/nuxt/runtime/composables.ts'
import { i18nLocale, useState } from './shims/imports.ts'

type Value = { id: string } | string | null | undefined

/** A list item marked with `value`, inside the frame or not. */
function marked(value: Ref<Value>, inFrame: () => boolean) {
  const directive = ginkoMark(inFrame)
  return mount(defineComponent({ setup: () => () => withDirectives(h('li', 'Schnitzel'), [[directive, value.value]]) }))
}

test.each<[string, Value, string | null]>([
  ['an entry', { id: 'menu-schnitzel' }, 'menu-schnitzel'],
  ['a single (its brick key)', { id: 'hours' }, 'hours'],
  ['a plain id', 'menu-frittaten', 'menu-frittaten'],
  ['a missing entry (null)', null, null],
  ['a missing entry (undefined)', undefined, null],
])('in the frame, the mark of %s', (_name, value, attribute) => {
  expect(marked(ref(value), () => true).get('li').attributes('data-ginko') ?? null).toBe(attribute)
})

test('outside the frame the mark writes nothing', () => {
  expect(marked(ref<Value>({ id: 'menu-schnitzel' }), () => false).get('li').attributes('data-ginko')).toBeUndefined()
})

test('the mark follows its value: another entry, then none', async () => {
  const value = ref<Value>({ id: 'menu-schnitzel' })
  const wrapper = marked(value, () => true)
  value.value = 'menu-frittaten'
  await nextTick()
  expect(wrapper.get('li').attributes('data-ginko')).toBe('menu-frittaten')
  value.value = null
  await nextTick()
  expect(wrapper.get('li').attributes('data-ginko')).toBeUndefined()
})

test('the server\'s HTML holds no mark, even with the frame\'s state set', async () => {
  const app = createSSRApp({ render: () => h('ul', [withDirectives(h('li', 'Schnitzel'), [[ginkoMark(() => true), { id: 'menu-schnitzel' }]])]) })
  expect(await renderToString(app)).toBe('<ul><li>Schnitzel</li></ul>')
})

// The tests run from the repository root (vitest.config.ts); happy-dom's import.meta.url is not a file URL.
test('useGinko gives a single its brick key as id', async () => {
  const bundle = JSON.parse(readFileSync(join(process.cwd(), 'contracts/restaurant/bundle.format4.de.json'), 'utf8')) as Bundle
  useState<Partial<Record<Locale, Bundle>>>(BUNDLE_STATE).value = { de: bundle }
  useState<string>(TODAY_STATE).value = '2026-10-08'
  i18nLocale.value = 'de'
  expect((await useGinko('hours' as never)).value).toMatchObject({ id: 'hours' })
})
