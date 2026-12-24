import { renderToString } from 'vue/server-renderer'
import { createSSRApp, h } from 'vue'
import { expect, test } from 'vitest'
import GinkoCard from '../src/nuxt/runtime/og/GinkoCard.vue'

// Wrong behaviour caught: the photo and its fade had a fixed height (630px) taller than the 1200×600 card, so the
// renderer cut off their lower edge; every box of the card must follow the card's own height.
test('the photo and its fade are as tall as the card, with no fixed height of their own', async () => {
  const html = await renderToString(createSSRApp({ render: () => h(GinkoCard, { title: 'Gasthaus', image: '/media/a.jpg', color: '#c2410c' }) }))
  const boxes = [...html.matchAll(/<(img|div)[^>]*style="([^"]*right:0px;top:0px[^"]*)"/g)].map((m) => m[2])
  expect(boxes).toHaveLength(2)
  for (const style of boxes) expect(style).toMatch(/(^|;)height:100%;/)
})
