// statusOf (design V2 5.13 part 1): one answer to "what do visitors see now, and what waits", for every reader.
import { describe, expect, it } from 'vitest'
import restaurant from '../../../../sites/restaurant/ginko.config.ts'
import { serializeSchema, statusOf, type StatusInput } from '../../src/internal.ts'

const schema = serializeSchema(restaurant)
const events = schema.bricks.events!
const menu = schema.bricks.menu!
const TODAY = '2026-10-08'
const AT = Date.parse('2026-10-09T08:00:00Z')
const event = (to?: string) => (to ? { when: { from: '2026-10-01', to } } : {})

describe('statusOf', () => {
  // Wrong behaviour caught: a reader calls an ended entry a draft (or online), shows a plan and a stop at once, lists
  // "ends" for an entry without an end or that is not online, or loses who planned it.
  it.each<[string, typeof events, StatusInput, ReturnType<typeof statusOf>]>([
    ['online without an end rule', menu, { data: {}, state: 'live' }, { now: 'online', waiting: [] }],
    ['online with an empty end field', events, { data: event(), state: 'live' }, { now: 'online', waiting: [] }],
    ['online until today', events, { data: event('2026-10-08'), state: 'live' }, { now: 'online', waiting: [{ kind: 'ends', on: '2026-10-08' }] }],
    ['ended yesterday', events, { data: event('2026-10-07'), state: 'live' }, { now: 'ended', waiting: [] }],
    ['online with unpublished changes and an end', events, { data: event('2026-10-20'), state: 'live', unpublished: { by: 'u1', since: AT } },
      { now: 'online', waiting: [{ kind: 'unpublished', by: 'u1', since: AT }, { kind: 'ends', on: '2026-10-20' }] }],
    // `now` and `waiting` are independent (spec 5.13.1): the saved changes still wait, the end does not.
    ['ended with unpublished changes', events, { data: event('2026-10-01'), state: 'live', unpublished: { since: AT } }, { now: 'ended', waiting: [{ kind: 'unpublished', since: AT }] }],
    ['a draft', events, { data: event('2026-10-01'), state: 'draft' }, { now: 'draft', waiting: [] }],
    ['a planned draft', events, { data: event('2026-10-20'), state: 'draft', publishAt: AT, publishBy: 'u1' }, { now: 'draft', waiting: [{ kind: 'planned', at: AT, by: 'u1' }] }],
    ['a planned draft from an import has no person', events, { data: {}, state: 'draft', publishAt: AT }, { now: 'draft', waiting: [{ kind: 'planned', at: AT }] }],
    ['a stopped draft', events, { data: {}, state: 'draft', stopped: { at: AT, by: 'u1', reason: { code: 'link', href: '/x' } } },
      { now: 'draft', waiting: [{ kind: 'stopped', at: AT, by: 'u1', reason: { code: 'link', href: '/x' } }] }],
    // Wrong behaviour caught (D124): a dated change is hidden on a draft or an ended entry, out of the order of its days,
    // or a change that stopped on its day reads like a waiting one.
    ['online with dated changes, a stopped one among them, in the order of their days', events,
      { data: event('2026-12-31'), state: 'live', unpublished: { since: AT }, changes: [{ from: '2026-12-01', fields: ['price'], by: 'u1' }, { from: '2026-11-01', fields: ['name'], stopped: { at: AT, reason: { code: 'invalid', fields: ['name'] } } }] },
      { now: 'online', waiting: [{ kind: 'unpublished', since: AT }, { kind: 'stopped', at: AT, reason: { code: 'invalid', fields: ['name'] }, change: { from: '2026-11-01', fields: ['name'] } }, { kind: 'change', from: '2026-12-01', fields: ['price'], by: 'u1' }, { kind: 'ends', on: '2026-12-31' }] }],
    // S3: the badge names a change by its name, so the name comes along.
    ['a named change keeps its name', menu, { data: {}, state: 'live', changes: [{ from: '2026-11-01', until: '2026-11-30', name: 'Martini', fields: ['price'] }] },
      { now: 'online', waiting: [{ kind: 'change', from: '2026-11-01', until: '2026-11-30', name: 'Martini', fields: ['price'] }] }],
    ['an ended entry lists its dated change', events, { data: event('2026-10-01'), state: 'live', changes: [{ from: '2026-11-01', fields: ['price'] }] },
      { now: 'ended', waiting: [{ kind: 'change', from: '2026-11-01', fields: ['price'] }] }],
    ['a planned draft lists its dated change after its plan', events, { data: {}, state: 'draft', publishAt: AT, changes: [{ from: '2026-11-01', fields: ['price'], by: 'u2' }] },
      { now: 'draft', waiting: [{ kind: 'planned', at: AT }, { kind: 'change', from: '2026-11-01', fields: ['price'], by: 'u2' }] }],
    // Wrong behaviour caught (checkpoint 4 slice 1): an open request is not shown, a request someone said yes to for a
    // later time reads as still waiting for a yes (R4), or a request comes before the saved changes it is about.
    ['online with saved changes and an open save request', menu, { data: {}, state: 'live', unpublished: { since: AT }, requests: [{ id: 'p1', op: 'save', by: 'u2', at: AT, mine: true }] },
      { now: 'online', waiting: [{ kind: 'unpublished', since: AT }, { kind: 'request', id: 'p1', op: 'save', by: 'u2', at: AT, mine: true }] }],
    ['a draft with an open publish request of someone else, without name', events, { data: {}, state: 'draft', requests: [{ id: 'p2', op: 'publish' }] },
      { now: 'draft', waiting: [{ kind: 'request', id: 'p2', op: 'publish' }] }],
    // F2: only a draft's publish request with a yes becomes `planned`, and without the asker; a yes on another request
    // keeps it a request that says its time.
    ['a draft whose publish request has a yes for a later time is planned, without a person', events, { data: {}, state: 'draft', requests: [{ id: 'p3', op: 'publish', by: 'u2', at: AT, yesAt: AT + 1 }] },
      { now: 'draft', waiting: [{ kind: 'planned', at: AT + 1, request: true }] }],
    ['a yes for a later time to take an online entry offline stays a request', menu, { data: {}, state: 'live', requests: [{ op: 'unpublish', yesAt: AT + 1 }] },
      { now: 'online', waiting: [{ kind: 'request', op: 'unpublish', yesAt: AT + 1 }] }],
  ])('%s', (_, brick, entry, expected) => {
    expect(statusOf(brick, entry, TODAY, { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] })).toEqual(expected)
  })

  // Round O3. Wrong behaviour caught: the editor's pill names a yearly change by its first year's start (with that
  // year's weekday), calls a change that holds today a coming one, or the order follows the stored days, not the next.
  it('a yearly change waits for its next time; a change that holds today is left out; the order is by the next day', () => {
    const changes = [
      { from: '2025-12-01', until: '2026-01-06', yearly: true as const, fields: ['price'] },
      { from: '2025-10-01', until: '2025-10-31', yearly: true as const, fields: ['onMenu'] },
      { from: '2026-10-01', until: '2026-10-20', fields: ['price'] },
      { from: '2026-11-20', fields: ['price'], by: 'u1' },
      { from: '2026-11-10', until: '2026-11-12', fields: ['price'] },
    ]
    expect(statusOf(menu, { data: {}, state: 'live', changes }, TODAY, { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }).waiting).toEqual([
      { kind: 'change', from: '2026-11-10', until: '2026-11-12', fields: ['price'] },
      { kind: 'change', from: '2026-11-20', fields: ['price'], by: 'u1' },
      { kind: 'change', from: '2026-12-01', until: '2027-01-06', yearly: true, fields: ['price'] },
    ])
  })
})
