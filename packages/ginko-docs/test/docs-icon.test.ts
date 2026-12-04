// @vitest-environment happy-dom
// DocsIcon: the build-time map first, then the drawings the bundle carries.
import { createApp, h } from 'vue'
import { describe, expect, test, vi } from 'vitest'
import { bundleIcon, GINKO_ICONS_KEY } from '@lupinum/ginko/internal'
import DocsIcon from '../app/components/DocsIcon.vue'

vi.mock('#docs-icons', () => ({ default: { 'lucide:search': ['<path d="build"></path>', '0 0 24 24'] } }))

const render = (name: string) => {
  const app = createApp({ render: () => h(DocsIcon, { name }) })
  const icons = Object.fromEntries(['sprout', 'search'].map((n) => [n, { body: `<path d="bundle-${n}"></path>`, viewBox: '0 0 24 24' }]))
  app.provide(GINKO_ICONS_KEY, (value: string) => bundleIcon([{ icons }], value))
  const root = document.createElement('div')
  app.mount(root)
  const html = root.innerHTML
  app.unmount()
  return html
}

describe('DocsIcon', () => {
  // Wrong behaviour caught: a navigation icon picked in the Studio after the build draws nothing until the next build,
  // or the bundle's drawing replaces the build's.
  test.each([
    ['lucide:sprout', 'bundle-sprout'],
    ['sprout', 'bundle-sprout'],
    ['search', 'build'],
  ])('%s draws %s', (name, d) => {
    expect(render(name)).toContain(`<path d="${d}"></path>`)
  })

  test('draws nothing for a name neither has', () => {
    expect(render('docs:github')).toBe('<!--v-if-->')
  })
})
