// <GinkoIcon>: the icon a `format: 'icon'` text names, drawn from the bundle's map.
import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { describe, expect, test } from 'vitest'
import { GINKO_ICONS_KEY } from '@lupinum/ginko/internal'
import GinkoIcon from '../src/runtime/components/GinkoIcon.vue'

const icons: Record<string, { body: string; viewBox: string }> = { leaf: { body: '<path d="M2 22"/>', viewBox: '0 0 24 24' } }
const render = (name: string | undefined) => {
  const app = createSSRApp({ render: () => h(GinkoIcon, { name }) })
  app.provide(GINKO_ICONS_KEY, (n: string) => (Object.hasOwn(icons, n) ? icons[n] : undefined))
  return renderToString(app)
}

describe('GinkoIcon', () => {
  // Wrong behaviour caught: the icon is read out by screen readers, keeps a fixed colour, or `lucide:leaf` draws nothing.
  // (Vue's server renderer writes `viewbox`; the HTML parser reads it as the SVG attribute `viewBox`.)
  test.each(['leaf', 'lucide:leaf'])('draws %s inline, in the text colour, hidden from screen readers', async (name) => {
    expect(await render(name)).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewbox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" class="ginko-icon"><path d="M2 22"/></svg>')
  })

  // Wrong behaviour caught: an unknown or empty name renders an empty box or an error on the page, or an icon the site
  // draws itself (`docs:leaf`) is drawn as the Lucide icon of the same name.
  test.each(['sprout', '', undefined, 'Leaf', 'constructor', 'docs:leaf'])('draws nothing for %s', async (name) => {
    expect(await render(name)).toBe('<!---->')
  })
})
