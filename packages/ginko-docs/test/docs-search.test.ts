// @vitest-environment happy-dom
import * as vue from 'vue'
import { expect, test, vi } from 'vitest'
import DocsSearch from '../app/components/DocsSearch.vue'
import { searchAreaOf } from '../app/lib/docsSearch'

const { createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } = vue
Object.entries({ onBeforeUnmount, onMounted, ref, useTemplateRef, useI18n: () => ({ t: (key: string) => key }) }).forEach(([name, fn]) => vi.stubGlobal(name, fn))

// Wrong behaviour caught (R5): the search dialog, its results and keyboard code shipped with every docs page although
// most visitors never search; or a second open mounted a second dialog instead of opening the one there.
test('the search mounts its dialog on the first open and reuses it after', async () => {
  const opened = vi.fn()
  const Dialog = defineComponent({ setup(_, { expose }) { expose({ open: opened }); return () => h('dialog', { 'data-search': '' }) } })
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(DocsSearch)
  app.component('LazyDocsSearchDialog', Dialog).component('DocsIcon', { render: () => null })
  app.mount(root)
  expect(root.querySelectorAll('[data-search]')).toHaveLength(0)

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
  await nextTick()
  expect(root.querySelectorAll('[data-search]')).toHaveLength(1)
  expect(opened).not.toHaveBeenCalled()

  root.querySelector('button')!.click()
  await nextTick()
  expect(root.querySelectorAll('[data-search]')).toHaveLength(1)
  expect(opened).toHaveBeenCalledTimes(1)
  app.unmount()
})

// Wrong behaviour caught: the hits of a second documentation (or of docs at `/help`) fall into no area, or into the
// first documentation's area, so the reader cannot tell which documentation a hit is from.
test.each([
  ['/docs/setup#install', 'Docs'],
  ['/de/handbuch/kosten', 'Handbuch'],
  ['/de/blog/post', 'Blog'],
  ['/de/docsx/y', undefined],
  ['/pricing', undefined],
])('search area of %s', (url, label) => {
  const areas = [{ base: '/docs', label: 'Docs' }, { base: '/handbuch', label: 'Handbuch' }, { base: '/blog', label: 'Blog' }]
  expect(searchAreaOf(url, 'de', areas)?.label).toBe(label)
})
