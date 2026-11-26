// One list row (design V2 5.13 part 1, checkpoint 4 slice 1): the badges and the first action of every state the
// spec's table names, plus the three states outside it (R7). `rowView` is pure: the status comes in, words come out,
// so the list, Today and Changes (slices 4 to 6) read the same answer. Messages come from the real catalogs.
import { createFormatters, createTranslator } from '@lupinum/ginko-i18n/core'
import { compileCatalogs } from '@lupinum/ginko-i18n/compile'
import type { EntryStatus } from '@lupinum/ginko/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import de from '../i18n/de.json'
import en from '../i18n/en.json'
import { rowView, type RowAction, type RowViewer } from '../app/utils/rowView'

const catalogs = compileCatalogs({ de: { ...de }, en: { ...en } })
const words = (language: 'de' | 'en') => ({
  t: createTranslator({ messages: catalogs[language], fallback: catalogs.de, language, timeZone: 'Europe/Vienna' }).t,
  format: createFormatters(language === 'de' ? 'de-AT' : 'en-GB', { timeZone: 'Europe/Vienna' }),
}) as Parameters<typeof rowView>[2]

const AT = Date.parse('2026-11-26T08:00:00Z')
const online = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'online', waiting })
const draft = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'draft', waiting })
const ended = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'ended', waiting })
const owner: RowViewer = { approver: true, timeZone: 'Europe/Vienna', endField: true }
const staff: RowViewer = { approver: false, timeZone: 'Europe/Vienna', endField: true }
const link = (to: 'publish' | 'day' | 'end' | 'fix', label: string, needed = false): RowAction => ({ kind: 'open', do: to, label, needed })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse('2026-11-26T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('rowView', () => {
  // Wrong behaviour caught: a state shows the wrong words, a second thing that waits is hidden, the first action is not
  // the one of R5 (a stop before a request, a request before a plan, an end before unpublished changes), or another
  // staff member is offered someone else's request.
  it.each<[string, EntryStatus, RowViewer, string[], RowAction | undefined]>([
    ['1 online, nothing waits', online(), owner, ['Online'], undefined],
    ['2 online, changes not published', online({ kind: 'unpublished', since: AT }), owner, ['Online', 'Änderungen nicht veröffentlicht'], link('publish', 'Änderungen veröffentlichen')],
    ['3 online, a change for a later day', online({ kind: 'change', from: '2026-12-01', fields: ['price'] }), owner, ['Online', 'Änderungen ab Di., 1. Dez.'], link('day', 'Tag ändern')],
    ['3b online, a change with an end', online({ kind: 'change', from: '2026-12-01', until: '2026-12-05', fields: ['price'] }), owner, ['Online', 'Änderungen 1. Dez. bis 5. Dez.'], link('day', 'Tag ändern')],
    ['4 online, a save request, seen by an approver', online({ kind: 'request', id: 'p1', op: 'save', by: 'u2', at: AT }), owner, ['Online', 'Änderungen warten auf ein Ja'], { kind: 'review', label: 'Ansehen', needed: true }],
    ['5 online until a day', online({ kind: 'ends', on: '2026-11-27' }), owner, ['Online', 'Bis 27. Nov.'], link('end', 'Enddatum ändern')],
    ['6 a draft, nothing waits', draft(), owner, ['Entwurf'], undefined],
    ['7 a planned draft', draft({ kind: 'planned', at: AT }), owner, ['Geplant für 26. Nov., 09:00'], link('day', 'Tag ändern')],
    ['8 a draft with the asker\'s publish request', draft({ kind: 'request', id: 'p2', op: 'publish', by: 'u2', at: AT, mine: true }), staff, ['Wartet auf ein Ja'], { kind: 'withdraw', request: 'p2', label: 'Anfrage zurücknehmen' }],
    ['8b the same request, seen by another staff member', draft({ kind: 'request', id: 'p2', op: 'publish' }), staff, ['Wartet auf ein Ja'], undefined],
    ['9 a stopped plan', draft({ kind: 'stopped', at: AT, reason: { code: 'link', href: '/x' } }), owner, ['Nicht veröffentlicht'], link('fix', 'Beheben', true)],
    ['10 ended', ended(), { ...owner, endedOn: '2026-11-25' }, ['Beendet am 25. Nov.'], link('end', 'Enddatum ändern')],
    // A week's entry ends with its week: there is no end field, so no button that would focus nothing.
    ['a period entry ends with its week: no end button', online({ kind: 'ends', on: '2026-11-29' }), { ...owner, endField: false }, ['Online', 'Bis 29. Nov.'], undefined],
    ['R7 online with a change that did not take effect', online({ kind: 'stopped', at: AT, reason: { code: 'failed' }, change: { from: '2026-11-25', fields: ['price'] } }), owner, ['Online', 'Änderung nicht übernommen'], link('fix', 'Beheben', true)],
    ['R7 ended with changes not published: the end comes first', ended({ kind: 'unpublished', since: AT }), { ...owner, endedOn: '2026-11-25' }, ['Beendet am 25. Nov.', 'Änderungen nicht veröffentlicht'], link('end', 'Enddatum ändern')],
    ['R7 ended with a change, a period that is over', ended({ kind: 'change', from: '2026-12-01', fields: ['price'] }), owner, ['vorbei', 'Änderungen ab Di., 1. Dez.'], link('end', 'Enddatum ändern')],
  ])('%s', (_, status, viewer, badges, action) => {
    const view = rowView(status, viewer, words('de'))
    expect(view.badges.map((b) => b.text)).toEqual(badges)
    expect(view.action).toEqual(action)
  })

  // Wrong behaviour caught: the other requests read like changes ("Changes wait for a yes" for taking offline), or a
  // yes for later (a release member, R4) reads like a request.
  it.each<[EntryStatus, string[]]>([
    [online({ kind: 'request', id: 'p', op: 'unpublish' }), ['Online', 'Taking offline waits for a yes']],
    [online({ kind: 'request', id: 'p', op: 'remove' }), ['Online', 'Removal waits for a yes']],
    [online({ kind: 'request', id: 'p', op: 'publish' }), ['Online', 'Changes wait for a yes']],
    [draft({ kind: 'planned', at: AT, request: 'p' }), ['Planned for 26 Nov, 09:00']],
  ])('in English: %j', (status, badges) => {
    expect(rowView(status, owner, words('en')).badges.map((b) => b.text)).toEqual(badges)
  })
})
