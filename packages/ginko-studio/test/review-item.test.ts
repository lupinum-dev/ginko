// @vitest-environment happy-dom
// The yes of the inbox (ReviewItem): it carries the token of the detail the person looked at (slice 4, A1).
import { flushPromises, mount } from '@vue/test-utils'
import { useI18n } from '#imports'
import { expect, test, vi } from 'vitest'
import { computed, ref } from 'vue'
import ReviewItem from '../app/components/ReviewItem.vue'
import ReviewPane from '../app/components/ReviewPane.vue'
import ReviewRow from '../app/components/ReviewRow.vue'
import type { Id } from '../../ginko-server/convex/_generated/dataModel'
import type { ProposalRow } from '../app/utils/review'

Object.entries({ computed, ref, useI18n }).forEach(([name, fn]) => vi.stubGlobal(name, fn))
const detail = ref({ diff: [{ field: 'state', label: 'Status', kind: 'state', before: 'Entwurf', after: 'Online' }], seen: 'what-the-owner-saw', conflict: null })
vi.stubGlobal('useConvexQuery', () => ({ data: detail, error: ref(undefined) }))
const sent: unknown[] = []
vi.stubGlobal('useConvexMutation', () => ({ mutate: async (args: unknown) => { sent.push(args); return { status: 'applied', change: null } } }))
vi.stubGlobal('useToast', () => ({ show: () => {} }))
vi.stubGlobal('useOps', () => ({ liveText: () => '', undoChange: async () => {} }))

const proposal: ProposalRow = {
  proposal: 'p1' as Id<'proposals'>, op: 'publish', brick: 'menu', entry: null, task: null, sentence: '„Neu“ veröffentlichen', msg: null, status: 'open', author: { email: 'a@b.at' }, mine: false, via: 'ui', agent: null,
  createdAt: Date.UTC(2026, 10, 29, 10), at: null, release: null, decidedBy: null, decidedAt: null, reason: null, reasonMsg: null, change: null,
  canDecide: true, conflict: null, conflictMsg: null,
}

// Wrong behaviour caught: the Studio says yes without the token, so the server refuses every yes to a draft; or it sends
// a token other than the one of the detail on the screen.
test('Ja sagen sends the token of the detail on the screen', async () => {
  const wrapper = mount(ReviewItem, { props: { site: 'restaurant', schema: { bricks: {}, timeZone: 'Europe/Vienna', locales: ['de'] } as never, proposal, open: true }, global: { components: { ReviewPane, ReviewRow } } })
  await wrapper.findAll('button').find((b) => b.text() === 'Ja sagen')!.trigger('click')
  await flushPromises()
  expect(sent).toEqual([{ proposal: 'p1', seen: 'what-the-owner-saw' }])
})
