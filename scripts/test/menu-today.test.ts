import { describe, expect, it } from 'vitest'
import { dishesOn } from '../../templates/_features/menu/app/utils/menu.ts'

// The menu of the gastro templates (templates/_features/menu) reads a dish's values of the day, not the bundle's.
// Round Q-2. Wrong behaviour caught: a page whose bundle was made before today (a cached page over midnight, a file site
// built last week) shows yesterday's "heute aus" today, or misses a dish that is out today.
describe('dishesOn', () => {
  const soup = (extra: object) => ({ data: { name: 'Suppe', onMenu: true, soldOut: false }, ...extra })
  it.each([
    ['a bundle of yesterday, the dish out yesterday only: today it is offered as normal', soup({ data: { name: 'Suppe', onMenu: true, soldOut: true }, holding: [{ from: '2026-10-07', until: '2026-10-07', data: { soldOut: true }, normal: { soldOut: false } }] }), '2026-10-08', false],
    ['a bundle of before the day, the dish out on that day: out', soup({ upcoming: [{ from: '2026-10-08', until: '2026-10-08', data: { soldOut: true } }] }), '2026-10-08', true],
  ])('%s', (_, dish, today, out) => {
    expect(dishesOn([dish], today).map(({ data }) => data.soldOut)).toEqual([out])
  })
})
